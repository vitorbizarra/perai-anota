//! Conversion between Markdown and BlockNote documents (JSON block arrays),
//! used by the MCP server so assistants can read and write pages as Markdown.
//! Both directions are lossy for features one side cannot express (colors,
//! alignment, underline...), which is acceptable for notes.

use pulldown_cmark::{CodeBlockKind, Event, HeadingLevel, LinkType, Options, Parser, Tag, TagEnd};
use std::ops::Range;

use serde_json::{Map, Value, json};

use crate::db::vault::is_sealed_text;
use crate::media;

/// Links to other pages are `pageLink` inline content in BlockNote and
/// `[title](perai-anota://page/<id>)` in Markdown. Mirrors `src/editor/pageLinks.tsx`.
const PAGE_LINK_PREFIX: &str = "perai-anota://page/";

/// The id of the page a Markdown link target points to, if it is a page link.
fn page_link_id(href: &str) -> Option<i64> {
    href.strip_prefix(PAGE_LINK_PREFIX)?.parse().ok()
}

/// Marks a `[[Title]]` link while it is parsed: it becomes a page link known
/// only by its title (page id 0), which `db::links` resolves when the page is
/// saved, or the app when it is clicked. Written back as `[[Title]]`.
const WIKI_LINK_MARK: &str = "\u{0}wiki:";

fn page_link(id: i64, title: String) -> Value {
    json!({ "type": "pageLink", "props": { "pageId": id, "title": title } })
}

/// A link or image met while parsing, as `markdown_to_blocks_with` shows it
/// to the caller.
pub struct LinkRef<'a> {
    /// The target as written (for `[[Note|alias]]`, `Note`).
    pub url: &'a str,
    /// `![...](...)` or `![[...]]` rather than a link.
    pub image: bool,
    /// Written as `[[...]]` or `![[...]]`.
    pub wiki: bool,
}

/// Where a caller sends a link or image (importers use it to point links at
/// imported pages and copied attachments).
pub enum LinkTarget {
    /// As written.
    Keep,
    /// Another URL, e.g. a stored file's `perai-media://` URL.
    Url(String),
    /// A link to a page with this id and title. Importers pass placeholder
    /// ids for pages not stored yet.
    Page { id: i64, title: String },
    /// No link: only its text (or an image's alt text) stays.
    Plain,
}

/// Link targets that `LinkTarget` sends through the parser, behind marks no
/// Markdown target can start with.
const RESOLVED_PAGE_MARK: &str = "\u{0}page:";
const PLAIN_MARK: &str = "\u{0}plain";

fn mark_target(target: LinkTarget, url: &str) -> String {
    match target {
        LinkTarget::Keep => url.to_string(),
        LinkTarget::Url(url) => url,
        LinkTarget::Page { id, title } => format!("{RESOLVED_PAGE_MARK}{id}\u{0}{title}"),
        LinkTarget::Plain => PLAIN_MARK.to_string(),
    }
}

/// The page a marked target points to, as `(id, title)`.
fn marked_page(target: &str) -> Option<(i64, String)> {
    let (id, title) = target
        .strip_prefix(RESOLVED_PAGE_MARK)?
        .split_once('\u{0}')?;
    Some((id.parse().ok()?, title.to_string()))
}

// --- Markdown -> BlockNote ---------------------------------------------------

/// The languages of BlockNote's code block, as `(id, other aliases)`: a block
/// whose language is not one of the ids cannot be opened. Mirrors
/// `codeBlockOptions.supportedLanguages` of `@blocknote/code-block`;
/// `src/editor/normalizeContent.ts` fixes pages saved before this existed.
const CODE_LANGUAGES: &[(&str, &[&str])] = &[
    ("text", &["txt", "plain"]),
    ("c", &[]),
    ("cpp", &["c++"]),
    ("css", &[]),
    ("glsl", &[]),
    ("graphql", &["gql"]),
    ("haml", &[]),
    ("html", &[]),
    ("java", &[]),
    ("javascript", &["js"]),
    ("json", &[]),
    ("jsonc", &[]),
    ("jsonl", &[]),
    ("jsx", &[]),
    ("julia", &["jl"]),
    ("less", &[]),
    ("markdown", &["md"]),
    ("mdx", &[]),
    ("php", &[]),
    ("postcss", &[]),
    ("pug", &["jade"]),
    ("python", &["py"]),
    ("r", &[]),
    ("regexp", &["regex"]),
    ("sass", &[]),
    ("scss", &[]),
    ("shellscript", &["bash", "sh", "shell", "zsh"]),
    ("sql", &[]),
    ("svelte", &[]),
    ("typescript", &["ts"]),
    ("vue", &[]),
    ("vue-html", &[]),
    ("wasm", &[]),
    ("wgsl", &[]),
    ("xml", &[]),
    ("yaml", &["yml"]),
    ("tsx", &["typescriptreact"]),
    ("haskell", &["hs"]),
    ("csharp", &["c#", "cs"]),
    ("latex", &[]),
    ("lua", &[]),
    ("mermaid", &["mmd"]),
    ("ruby", &["rb"]),
    ("rust", &["rs"]),
    ("scala", &[]),
    ("swift", &[]),
    ("kotlin", &["kt", "kts"]),
    ("objective-c", &["objc"]),
];

/// The BlockNote id for a fenced code block's language (`bash` is
/// `shellscript`); plain text for none, or for one BlockNote does not have.
fn code_block_language(language: &str) -> String {
    let language = language.trim().to_lowercase();
    CODE_LANGUAGES
        .iter()
        .find(|(id, aliases)| *id == language || aliases.contains(&language.as_str()))
        .map_or("text", |(id, _)| id)
        .to_string()
}

#[derive(Default, Clone, Copy)]
struct Styles {
    bold: u32,
    italic: u32,
    strike: u32,
}

/// Inline content being collected for a paragraph, heading, list item or cell.
#[derive(Default)]
struct Inline {
    items: Vec<Value>,
    styles: Styles,
    /// Open link: target and the text collected so far.
    link: Option<(String, Vec<Value>)>,
    /// Open image: target and alt text collected so far.
    image: Option<(String, String)>,
}

impl Inline {
    fn push_text(&mut self, text: &str, code: bool) {
        if text.is_empty() {
            return;
        }
        if let Some((_, alt)) = &mut self.image {
            alt.push_str(text);
            return;
        }
        let mut styles = Map::new();
        // BlockNote's code mark excludes every other style: a page with bold or
        // italic code cannot be opened, so code keeps only its own.
        if code {
            styles.insert("code".into(), Value::Bool(true));
        } else {
            if self.styles.bold > 0 {
                styles.insert("bold".into(), Value::Bool(true));
            }
            if self.styles.italic > 0 {
                styles.insert("italic".into(), Value::Bool(true));
            }
            if self.styles.strike > 0 {
                styles.insert("strike".into(), Value::Bool(true));
            }
        }
        let node = json!({ "type": "text", "text": text, "styles": styles });
        self.push_node(node);
    }

    fn push_node(&mut self, node: Value) {
        match &mut self.link {
            Some((_, content)) => content.push(node),
            None => self.items.push(node),
        }
    }

    /// A formula: `$...$` inline, `$$...$$` display. A paragraph holding only
    /// display formulas becomes formula blocks (see `display_formulas`);
    /// anywhere else a formula stays in the text.
    fn push_math(&mut self, latex: &str, display: bool) {
        if let Some((_, alt)) = &mut self.image {
            alt.push_str(latex);
            return;
        }
        let latex = latex.trim().to_string();
        let node = if display {
            json!({ "__display_math": latex })
        } else {
            math_inline(latex)
        };
        self.push_node(node);
    }

    /// When the content is only display formulas (and spaces between them),
    /// their LaTeX.
    fn display_formulas(&self) -> Option<Vec<String>> {
        let mut formulas = Vec::new();
        for item in &self.items {
            if let Some(latex) = item.get("__display_math").and_then(Value::as_str) {
                formulas.push(latex.to_string());
            } else if !item["text"]
                .as_str()
                .is_some_and(|text| text.trim().is_empty())
            {
                return None;
            }
        }
        (!formulas.is_empty()).then_some(formulas)
    }

    /// The collected content; images become `[alt](url)` links, and display
    /// formulas inline ones.
    fn into_content(self) -> Vec<Value> {
        self.items
            .into_iter()
            .map(unmark_display_math)
            .map(|item| match image_marker(&item) {
                Some((url, alt)) => json!({
                    "type": "link",
                    "href": url,
                    "content": [{ "type": "text", "text": if alt.is_empty() { url } else { alt }, "styles": {} }],
                }),
                None => item,
            })
            .collect()
    }

    /// When the content is exactly one image, its URL and alt text.
    fn single_image(&self) -> Option<(String, String)> {
        match self.items.as_slice() {
            [only] => image_marker(only),
            _ => None,
        }
    }

    /// When the content is exactly one link to a stored video, audio or other
    /// file (how `block_to_markdown` writes those blocks), that block.
    fn single_media_link(&self) -> Option<Value> {
        let [only] = self.items.as_slice() else {
            return None;
        };
        let url = only.get("href")?.as_str()?;
        let kind = media::kind(media::name_from_url(url)?);
        if kind == media::Kind::Image {
            return None; // Images are written as `![caption](url)`.
        }
        let name = inline_plain_text(&only["content"]);
        let name = if name == url { String::new() } else { name };
        Some(json!({
            "type": kind.block_type(),
            "props": { "url": url, "name": name },
        }))
    }
}

fn math_inline(latex: String) -> Value {
    json!({ "type": "inlineMath", "props": { "latex": latex } })
}

/// A display formula left inside text, as an inline formula.
fn unmark_display_math(item: Value) -> Value {
    match item.get("__display_math").and_then(Value::as_str) {
        Some(latex) => math_inline(latex.to_string()),
        None => item,
    }
}

fn image_marker(value: &Value) -> Option<(String, String)> {
    let url = value.get("__image")?.as_str()?.to_string();
    let alt = value
        .get("alt")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    Some((url, alt))
}

enum Frame {
    Root(Vec<Value>),
    Paragraph(Inline),
    Heading(u8, Inline),
    Quote(Vec<Value>),
    List {
        ordered: bool,
        items: Vec<Value>,
    },
    Item {
        checked: Option<bool>,
        /// Content of the item's first paragraph, in loose lists.
        content: Option<Vec<Value>>,
        /// Inline content written directly in the item, in tight lists.
        inline: Inline,
        children: Vec<Value>,
    },
    CodeBlock {
        language: String,
        text: String,
    },
    Table {
        rows: Vec<Vec<Vec<Value>>>,
        row: Vec<Vec<Value>>,
        header_rows: usize,
    },
    Cell(Inline),
}

type Resolver<'r> = &'r mut dyn FnMut(&LinkRef) -> LinkTarget;

struct Builder<'r> {
    stack: Vec<Frame>,
    resolve: Option<Resolver<'r>>,
}

impl Builder<'_> {
    /// The inline collector that receives text at this point, if any.
    fn inline(&mut self) -> Option<&mut Inline> {
        match self.stack.last_mut()? {
            Frame::Paragraph(inline) | Frame::Heading(_, inline) | Frame::Cell(inline) => {
                Some(inline)
            }
            Frame::Item { inline, .. } => Some(inline),
            _ => None,
        }
    }

    fn text(&mut self, text: &str, code: bool) {
        if let Some(Frame::CodeBlock {
            text: code_text, ..
        }) = self.stack.last_mut()
        {
            code_text.push_str(text);
            return;
        }
        match self.inline() {
            Some(inline) => inline.push_text(text, code),
            // Stray text (e.g. raw HTML between blocks) becomes a paragraph.
            None => {
                let mut inline = Inline::default();
                inline.push_text(text.trim_end_matches('\n'), code);
                if !inline.items.is_empty() {
                    self.push_block(paragraph(inline.into_content()));
                }
            }
        }
    }

    fn math(&mut self, latex: &str, display: bool) {
        match self.inline() {
            Some(inline) => inline.push_math(latex, display),
            // Outside any paragraph (cannot happen with pulldown-cmark): a block.
            None => self.push_block(json!({ "type": "math", "props": { "latex": latex.trim() } })),
        }
    }

    /// Adds a finished block to the innermost container.
    fn push_block(&mut self, block: Value) {
        match self.stack.last_mut() {
            Some(Frame::Root(blocks)) | Some(Frame::Quote(blocks)) => blocks.push(block),
            Some(Frame::Item {
                content, children, ..
            }) => {
                // The first paragraph of a loose list item is its own content.
                if content.is_none() && children.is_empty() && block["type"] == "paragraph" {
                    *content = Some(block["content"].as_array().cloned().unwrap_or_default());
                } else {
                    children.push(block);
                }
            }
            _ => {}
        }
    }

    fn start(&mut self, tag: Tag<'_>) {
        let frame = match tag {
            Tag::Paragraph => Frame::Paragraph(Inline::default()),
            Tag::Heading { level, .. } => Frame::Heading(heading_level(level), Inline::default()),
            Tag::BlockQuote(_) => Frame::Quote(Vec::new()),
            Tag::CodeBlock(kind) => Frame::CodeBlock {
                language: match kind {
                    CodeBlockKind::Fenced(lang) => {
                        lang.split_whitespace().next().unwrap_or("").to_string()
                    }
                    CodeBlockKind::Indented => String::new(),
                },
                text: String::new(),
            },
            Tag::List(start) => Frame::List {
                ordered: start.is_some(),
                items: Vec::new(),
            },
            Tag::Item => Frame::Item {
                checked: None,
                content: None,
                inline: Inline::default(),
                children: Vec::new(),
            },
            Tag::Table(_) => Frame::Table {
                rows: Vec::new(),
                row: Vec::new(),
                header_rows: 0,
            },
            Tag::TableCell => Frame::Cell(Inline::default()),
            Tag::Emphasis
            | Tag::Strong
            | Tag::Strikethrough
            | Tag::Link { .. }
            | Tag::Image { .. } => {
                // The caller's say on where the link or image goes, if it has one.
                let resolved = match (&tag, self.resolve.as_mut()) {
                    (
                        Tag::Link {
                            link_type,
                            dest_url,
                            ..
                        }
                        | Tag::Image {
                            link_type,
                            dest_url,
                            ..
                        },
                        Some(resolve),
                    ) => {
                        let link = LinkRef {
                            url: dest_url,
                            image: matches!(tag, Tag::Image { .. }),
                            wiki: matches!(link_type, LinkType::WikiLink { .. }),
                        };
                        match resolve(&link) {
                            LinkTarget::Keep => None,
                            target => Some(mark_target(target, dest_url)),
                        }
                    }
                    _ => None,
                };
                if let Some(inline) = self.inline() {
                    match tag {
                        Tag::Emphasis => inline.styles.italic += 1,
                        Tag::Strong => inline.styles.bold += 1,
                        Tag::Strikethrough => inline.styles.strike += 1,
                        Tag::Link { .. } if resolved.is_some() => {
                            inline.link = Some((resolved.unwrap_or_default(), Vec::new()))
                        }
                        Tag::Link {
                            link_type: LinkType::WikiLink { .. },
                            dest_url,
                            ..
                        } => {
                            inline.link = Some((format!("{WIKI_LINK_MARK}{dest_url}"), Vec::new()))
                        }
                        Tag::Link { dest_url, .. } => {
                            inline.link = Some((dest_url.to_string(), Vec::new()))
                        }
                        Tag::Image { dest_url, .. } => {
                            let url = resolved.unwrap_or_else(|| dest_url.to_string());
                            inline.image = Some((url, String::new()))
                        }
                        _ => {}
                    }
                }
                return;
            }
            // Table head/rows only delimit cells; other tags carry no structure we keep.
            _ => return,
        };
        self.stack.push(frame);
    }

    fn end(&mut self, tag: TagEnd) {
        match tag {
            TagEnd::Emphasis
            | TagEnd::Strong
            | TagEnd::Strikethrough
            | TagEnd::Link
            | TagEnd::Image => {
                if let Some(inline) = self.inline() {
                    match tag {
                        TagEnd::Emphasis => {
                            inline.styles.italic = inline.styles.italic.saturating_sub(1)
                        }
                        TagEnd::Strong => inline.styles.bold = inline.styles.bold.saturating_sub(1),
                        TagEnd::Strikethrough => {
                            inline.styles.strike = inline.styles.strike.saturating_sub(1)
                        }
                        TagEnd::Link => {
                            if let Some((href, content)) = inline.link.take() {
                                let content: Vec<Value> =
                                    content.into_iter().map(unmark_display_math).collect();
                                if href == PLAIN_MARK {
                                    inline.items.extend(content);
                                    return;
                                }
                                if let Some((id, title)) = marked_page(&href) {
                                    inline.items.push(page_link(id, title));
                                    return;
                                }
                                inline.items.push(match page_link_id(&href) {
                                    _ if href.starts_with(WIKI_LINK_MARK) => page_link(
                                        0,
                                        href[WIKI_LINK_MARK.len()..].trim().to_string(),
                                    ),
                                    Some(id) => {
                                        page_link(id, inline_plain_text(&Value::Array(content)))
                                    }
                                    None => {
                                        json!({ "type": "link", "href": href, "content": content })
                                    }
                                });
                            }
                        }
                        TagEnd::Image => {
                            if let Some((url, alt)) = inline.image.take() {
                                if url == PLAIN_MARK {
                                    inline.push_text(&alt, false);
                                } else if let Some((id, title)) = marked_page(&url) {
                                    // An embedded note (`![[Note]]`) links to its page.
                                    inline.push_node(page_link(id, title));
                                } else {
                                    inline.items.push(json!({ "__image": url, "alt": alt }));
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            TagEnd::TableHead | TagEnd::TableRow => {
                if let Some(Frame::Table {
                    rows,
                    row,
                    header_rows,
                }) = self.stack.last_mut()
                {
                    rows.push(std::mem::take(row));
                    if tag == TagEnd::TableHead {
                        *header_rows = 1;
                    }
                }
            }
            TagEnd::TableCell => {
                if let Some(Frame::Cell(inline)) = self.stack.pop()
                    && let Some(Frame::Table { row, .. }) = self.stack.last_mut()
                {
                    row.push(inline.into_content());
                }
            }
            TagEnd::Paragraph
            | TagEnd::Heading(_)
            | TagEnd::BlockQuote(_)
            | TagEnd::CodeBlock
            | TagEnd::List(_)
            | TagEnd::Item
            | TagEnd::Table => self.close_block(),
            _ => {}
        }
    }

    fn close_block(&mut self) {
        let Some(frame) = self.stack.pop() else {
            return;
        };
        match frame {
            Frame::Paragraph(inline) => match (inline.single_image(), inline.single_media_link()) {
                _ if inline.display_formulas().is_some() => {
                    for latex in inline.display_formulas().unwrap_or_default() {
                        self.push_block(json!({ "type": "math", "props": { "latex": latex } }));
                    }
                }
                (Some((url, alt)), _) => {
                    // `![[notes.pdf]]` embeds a stored file that is no image.
                    let kind = media::name_from_url(&url).map(media::kind);
                    self.push_block(match kind {
                        Some(kind) if kind != media::Kind::Image => json!({
                            "type": kind.block_type(),
                            "props": { "url": url, "name": alt },
                        }),
                        _ => json!({
                            "type": "image",
                            "props": { "url": url, "caption": alt },
                        }),
                    })
                }
                (None, Some(block)) => self.push_block(block),
                (None, None) => self.push_block(paragraph(inline.into_content())),
            },
            Frame::Heading(level, inline) => self.push_block(json!({
                "type": "heading",
                "props": { "level": level },
                "content": inline.into_content(),
            })),
            Frame::Quote(blocks) => {
                for block in blocks {
                    let quoted = if block["type"] == "paragraph" {
                        json!({ "type": "quote", "content": block["content"] })
                    } else {
                        block
                    };
                    self.push_block(quoted);
                }
            }
            Frame::CodeBlock { language, text } => {
                let text = text.strip_suffix('\n').unwrap_or(&text).to_string();
                if language.eq_ignore_ascii_case(QUIZ_LANGUAGE) {
                    self.push_block(quiz_from_markdown(&text));
                    return;
                }
                if language.eq_ignore_ascii_case(SECRET_LANGUAGE)
                    && let Some(secret) = secret_from_markdown(&text)
                {
                    self.push_block(secret);
                    return;
                }
                let language = code_block_language(&language);
                self.push_block(json!({
                    "type": "codeBlock",
                    "props": { "language": language },
                    "content": [{ "type": "text", "text": text, "styles": {} }],
                }));
            }
            Frame::Item {
                checked,
                content,
                inline,
                children,
            } => {
                let content = content.unwrap_or_else(|| inline.into_content());
                if let Some(Frame::List { ordered, items }) = self.stack.last_mut() {
                    let mut block = Map::new();
                    let block_type = match (checked, *ordered) {
                        (Some(_), _) => "checkListItem",
                        (None, true) => "numberedListItem",
                        (None, false) => "bulletListItem",
                    };
                    block.insert("type".into(), block_type.into());
                    if let Some(checked) = checked {
                        block.insert("props".into(), json!({ "checked": checked }));
                    }
                    block.insert("content".into(), Value::Array(content));
                    if !children.is_empty() {
                        block.insert("children".into(), Value::Array(children));
                    }
                    items.push(Value::Object(block));
                }
            }
            Frame::List { items, .. } => {
                for item in items {
                    self.push_block(item);
                }
            }
            Frame::Table {
                rows, header_rows, ..
            } => {
                let width = rows.iter().map(Vec::len).max().unwrap_or(0);
                let rows: Vec<Value> = rows
                    .into_iter()
                    .map(|mut cells| {
                        cells.resize(width, Vec::new());
                        json!({ "cells": cells })
                    })
                    .collect();
                let mut content = json!({
                    "type": "tableContent",
                    "columnWidths": vec![Value::Null; width],
                    "rows": rows,
                });
                if header_rows > 0 {
                    content["headerRows"] = json!(header_rows);
                }
                self.push_block(json!({ "type": "table", "content": content }));
            }
            Frame::Root(_) | Frame::Cell(_) => {}
        }
    }
}

fn paragraph(content: Vec<Value>) -> Value {
    json!({ "type": "paragraph", "content": content })
}

fn heading_level(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

/// Parses Markdown into BlockNote blocks (partial blocks: BlockNote fills in
/// ids and default props when the page is opened).
pub fn markdown_to_blocks(markdown: &str) -> Vec<Value> {
    parse_blocks(markdown, None)
}

/// Like `markdown_to_blocks`, asking `resolve` where each link and image goes.
pub fn markdown_to_blocks_with(
    markdown: &str,
    resolve: &mut dyn FnMut(&LinkRef) -> LinkTarget,
) -> Vec<Value> {
    parse_blocks(markdown, Some(resolve))
}

fn parse_blocks(markdown: &str, resolve: Option<Resolver<'_>>) -> Vec<Value> {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_WIKILINKS
        | Options::ENABLE_MATH;
    let mut builder = Builder {
        stack: vec![Frame::Root(Vec::new())],
        resolve,
    };
    for event in Parser::new_ext(markdown, options) {
        match event {
            Event::Start(tag) => builder.start(tag),
            Event::End(tag) => builder.end(tag),
            Event::Text(text) | Event::Html(text) | Event::InlineHtml(text) => {
                builder.text(&text, false)
            }
            Event::Code(code) => builder.text(&code, true),
            Event::InlineMath(latex) => builder.math(&latex, false),
            Event::DisplayMath(latex) => builder.math(&latex, true),
            Event::SoftBreak => builder.text(" ", false),
            Event::HardBreak => builder.text("\n", false),
            Event::Rule => builder.push_block(json!({ "type": "divider" })),
            Event::TaskListMarker(checked) => {
                if let Some(Frame::Item {
                    checked: item_checked,
                    ..
                }) = builder.stack.last_mut()
                {
                    *item_checked = Some(checked);
                }
            }
            _ => {}
        }
    }
    // Unbalanced input cannot happen with pulldown-cmark, but close defensively.
    while builder.stack.len() > 1 {
        builder.close_block();
    }
    match builder.stack.pop() {
        Some(Frame::Root(blocks)) => blocks,
        _ => Vec::new(),
    }
}

// --- BlockNote -> Markdown ---------------------------------------------------

fn inline_to_markdown(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(items) => items.iter().map(inline_item_to_markdown).collect(),
        _ => String::new(),
    }
}

fn inline_item_to_markdown(item: &Value) -> String {
    if item["type"] == "link" {
        let href = item["href"].as_str().unwrap_or("");
        return format!("[{}]({href})", inline_to_markdown(&item["content"]));
    }
    if item["type"] == "inlineMath" {
        let latex = item["props"]["latex"].as_str().unwrap_or("").trim();
        return format!("${latex}$");
    }
    if item["type"] == "pageLink" {
        let title = item["props"]["title"].as_str().unwrap_or("");
        let title = if title.is_empty() { "Untitled" } else { title };
        let id = item["props"]["pageId"].as_i64().unwrap_or(0);
        // A link to a page that does not exist yet keeps only its title.
        if id <= 0 {
            return format!("[[{title}]]");
        }
        return format!("[{title}]({PAGE_LINK_PREFIX}{id})");
    }
    let Some(text) = item["text"].as_str() else {
        // Custom inline content: keep whatever text it has.
        return inline_to_markdown(&item["content"]);
    };
    let styles = &item["styles"];
    if styles["code"] == true {
        return inline_code(text);
    }
    // Markdown markers cannot wrap leading or trailing spaces.
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return text.to_string();
    }
    let mut wrapped = trimmed.to_string();
    if styles["strike"] == true {
        wrapped = format!("~~{wrapped}~~");
    }
    if styles["italic"] == true {
        wrapped = format!("*{wrapped}*");
    }
    if styles["bold"] == true {
        wrapped = format!("**{wrapped}**");
    }
    let leading = &text[..text.len() - text.trim_start().len()];
    let trailing = &text[text.trim_end().len()..];
    format!("{leading}{wrapped}{trailing}")
}

/// The longest run of backticks in `text`.
fn longest_backtick_run(text: &str) -> usize {
    text.split(|c| c != '`').map(str::len).max().unwrap_or(0)
}

/// Inline code, between more backticks than it holds, so code with backticks
/// in it (`` ```quiz ``) is not cut short. A space pads code that starts or
/// ends with a backtick, or with spaces on both sides: Markdown takes one off
/// each side.
fn inline_code(text: &str) -> String {
    let ticks = "`".repeat(longest_backtick_run(text) + 1);
    let padded = text.starts_with('`')
        || text.ends_with('`')
        || (text.starts_with(' ') && text.ends_with(' ') && !text.trim().is_empty());
    if padded {
        format!("{ticks} {text} {ticks}")
    } else {
        format!("{ticks}{text}{ticks}")
    }
}

/// The fence of a code block: three backticks, or more than the code holds,
/// so a fence inside the code (Markdown about Markdown) does not close it.
fn code_fence(code: &str) -> String {
    "`".repeat((longest_backtick_run(code) + 1).max(3))
}

/// How many columns and rows a table cell spans (merged cells), at least 1.
fn cell_span(cell: &Value, key: &str) -> usize {
    cell["props"][key].as_u64().map_or(1, |n| n.max(1) as usize)
}

fn table_to_markdown(content: &Value) -> String {
    // Merged cells are stored once, with the cells they cover left out. Lay
    // them on a grid so every column stays aligned: a merged cell's text goes
    // in its first slot and the slots it covers stay empty.
    let mut rows: Vec<Vec<Option<String>>> = Vec::new();
    for (row_index, row) in content["rows"].as_array().into_iter().flatten().enumerate() {
        if rows.len() <= row_index {
            rows.resize(row_index + 1, Vec::new());
        }
        let mut column = 0;
        for cell in row["cells"].as_array().into_iter().flatten() {
            // Skip slots already covered by a cell merged from a row above.
            while rows[row_index].get(column).is_some_and(Option::is_some) {
                column += 1;
            }
            let (colspan, rowspan) = (cell_span(cell, "colspan"), cell_span(cell, "rowspan"));
            for r in row_index..row_index + rowspan {
                if rows.len() <= r {
                    rows.resize(r + 1, Vec::new());
                }
                for c in column..column + colspan {
                    if rows[r].len() <= c {
                        rows[r].resize(c + 1, None);
                    }
                    let text = if (r, c) == (row_index, column) {
                        cell_to_markdown(cell)
                    } else {
                        String::new()
                    };
                    rows[r][c] = Some(text);
                }
            }
            column += colspan;
        }
    }
    let rows: Vec<Vec<String>> = rows
        .into_iter()
        .map(|row| row.into_iter().map(Option::unwrap_or_default).collect())
        .collect();
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    if width == 0 {
        return String::new();
    }
    let line = |cells: &[String]| {
        let mut padded: Vec<String> = cells.to_vec();
        padded.resize(width, String::new());
        format!("| {} |", padded.join(" | "))
    };
    let mut lines = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        lines.push(line(row));
        if index == 0 {
            lines.push(format!("|{}", " --- |".repeat(width)));
        }
    }
    lines.join("\n")
}

fn cell_to_markdown(cell: &Value) -> String {
    let text = match cell {
        Value::Object(_) => inline_to_markdown(&cell["content"]),
        other => inline_to_markdown(other),
    };
    text.replace('|', "\\|").replace('\n', " ")
}

/// Markdown for one block and its children, each line prefixed by `indent`.
fn block_to_markdown(block: &Value, indent: &str, number: usize) -> String {
    // Markdown has no columns: their blocks follow one another, column by column.
    if matches!(block["type"].as_str(), Some("columnList" | "column")) {
        let children = block["children"].as_array().map_or(&[][..], Vec::as_slice);
        return blocks_to_markdown_indented(children, indent);
    }
    let text = inline_to_markdown(&block["content"]);
    let props = &block["props"];
    let (body, is_list) = match block["type"].as_str().unwrap_or("") {
        "heading" => {
            let level = props["level"].as_u64().unwrap_or(1).clamp(1, 6) as usize;
            (format!("{} {text}", "#".repeat(level)), false)
        }
        "bulletListItem" | "toggleListItem" => (format!("- {text}"), true),
        "numberedListItem" => (format!("{number}. {text}"), true),
        "checkListItem" => {
            let mark = if props["checked"] == true { "x" } else { " " };
            (format!("- [{mark}] {text}"), true)
        }
        "quote" => (format!("> {text}"), false),
        "codeBlock" => {
            let language = props["language"]
                .as_str()
                .filter(|l| *l != "text")
                .unwrap_or("");
            let fence = code_fence(&text);
            (format!("{fence}{language}\n{text}\n{fence}"), false)
        }
        "divider" => ("---".to_string(), false),
        "quiz" => (quiz_to_markdown(props), false),
        "secret" => (secret_to_markdown(props), false),
        "math" => {
            let latex = props["latex"].as_str().unwrap_or("").trim();
            (format!("$$\n{latex}\n$$"), false)
        }
        // Markdown has no cards: a link card is a plain link.
        "linkCard" => {
            let url = block["props"]["href"].as_str().unwrap_or("");
            let title = block["props"]["title"]
                .as_str()
                .filter(|t| !t.is_empty())
                .unwrap_or(url);
            (format!("[{title}]({url})"), false)
        }
        "table" => (table_to_markdown(&block["content"]), false),
        "image" => {
            let url = props["url"].as_str().unwrap_or("");
            let caption = props["caption"].as_str().unwrap_or("");
            (format!("![{caption}]({url})"), false)
        }
        "file" | "video" | "audio" => {
            let url = props["url"].as_str().unwrap_or("");
            let name = props["name"]
                .as_str()
                .filter(|n| !n.is_empty())
                .unwrap_or(url);
            (format!("[{name}]({url})"), false)
        }
        _ => (text, false),
    };
    let mut out: String = body
        .lines()
        .map(|line| format!("{indent}{line}"))
        .collect::<Vec<_>>()
        .join("\n");
    if body.is_empty() {
        out = indent.trim_end().to_string();
    }
    if let Some(children) = block["children"].as_array().filter(|c| !c.is_empty()) {
        // List children are nested under the item; other children follow it.
        let child_indent = if is_list {
            format!("{indent}  ")
        } else {
            indent.to_string()
        };
        out.push_str(if is_list { "\n" } else { "\n\n" });
        out.push_str(&blocks_to_markdown_indented(children, &child_indent));
    }
    out
}

fn is_list_block(block: &Value) -> bool {
    matches!(
        block["type"].as_str(),
        Some("bulletListItem" | "numberedListItem" | "checkListItem" | "toggleListItem")
    )
}

fn blocks_to_markdown_indented(blocks: &[Value], indent: &str) -> String {
    write_blocks(blocks, indent, None)
}

/// Markdown for `blocks`; `spans`, when given, receives where each block's
/// Markdown starts and ends in it.
fn write_blocks(
    blocks: &[Value],
    indent: &str,
    mut spans: Option<&mut Vec<Range<usize>>>,
) -> String {
    let mut out = String::new();
    let mut number = 0;
    let mut previous: Option<&Value> = None;
    for block in blocks {
        number = if block["type"] == "numberedListItem" {
            number + 1
        } else {
            0
        };
        if let Some(previous) = previous {
            // Consecutive list items stay in one list; other blocks get a blank line.
            let same_list = is_list_block(previous) && is_list_block(block);
            out.push_str(if same_list { "\n" } else { "\n\n" });
        }
        let start = out.len();
        out.push_str(&block_to_markdown(block, indent, number.max(1)));
        if let Some(spans) = spans.as_deref_mut() {
            spans.push(start..out.len());
        }
        previous = Some(block);
    }
    out
}

/// The blocks for `new_markdown`, an edit of `blocks_to_markdown(blocks)`:
/// only the blocks whose Markdown the edit changed are parsed again; the
/// others are kept as they are, with what Markdown cannot hold (colors,
/// alignment, columns). Edits that only touch the text of a block keep every
/// other block of the page intact.
pub fn splice_markdown_edit(blocks: &[Value], new_markdown: &str) -> Vec<Value> {
    let mut spans = Vec::new();
    let old_markdown = write_blocks(blocks, "", Some(&mut spans));
    if old_markdown == new_markdown {
        return blocks.to_vec();
    }
    if blocks.is_empty() {
        return markdown_to_blocks(new_markdown);
    }
    // The text both have at the start and at the end, in whole characters.
    let prefix: usize = old_markdown
        .chars()
        .zip(new_markdown.chars())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum();
    let max_suffix = old_markdown.len().min(new_markdown.len()) - prefix;
    let suffix: usize = old_markdown
        .chars()
        .rev()
        .zip(new_markdown.chars().rev())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .scan(0, |total, len| {
            *total += len;
            (*total <= max_suffix).then_some(len)
        })
        .sum();
    let changed_end = old_markdown.len() - suffix;
    // The blocks the change reaches: a change at a block's edge (text added at
    // its end) belongs to that block.
    let first = spans
        .iter()
        .position(|span| span.end >= prefix)
        .unwrap_or(spans.len() - 1);
    let last = spans
        .iter()
        .rposition(|span| span.start <= changed_end)
        .unwrap_or(0);
    // A change only between two blocks (the blank line) reparses both.
    let (first, last) = (first.min(last), first.max(last));
    let start = spans[first].start;
    let end = new_markdown.len() - (old_markdown.len() - spans[last].end);
    let mut out = blocks[..first].to_vec();
    out.extend(markdown_to_blocks(&new_markdown[start..end]));
    out.extend_from_slice(&blocks[last + 1..]);
    out
}

/// Replaces the title copied into each page link with the page's current one,
/// as `title_of` reports it; links to pages it does not know keep their copy.
pub fn refresh_page_link_titles(blocks: &mut [Value], title_of: &impl Fn(i64) -> Option<String>) {
    fn refresh_inline(content: &mut Value, title_of: &impl Fn(i64) -> Option<String>) {
        match content {
            Value::Array(items) => {
                for item in items {
                    if item["type"] == "pageLink" {
                        if let Some(title) = item["props"]["pageId"].as_i64().and_then(title_of) {
                            item["props"]["title"] = Value::String(title);
                        }
                    } else {
                        refresh_inline(&mut item["content"], title_of);
                    }
                }
            }
            Value::Object(table) if table.get("type") == Some(&json!("tableContent")) => {
                for row in table
                    .get_mut("rows")
                    .and_then(Value::as_array_mut)
                    .into_iter()
                    .flatten()
                {
                    for cell in row["cells"].as_array_mut().into_iter().flatten() {
                        match cell {
                            Value::Object(_) => refresh_inline(&mut cell["content"], title_of),
                            other => refresh_inline(other, title_of),
                        }
                    }
                }
            }
            _ => {}
        }
    }
    for block in blocks {
        refresh_inline(&mut block["content"], title_of);
        if let Some(children) = block["children"].as_array_mut() {
            refresh_page_link_titles(children, title_of);
        }
    }
}

// --- Quizzes -------------------------------------------------------------------

/// A quiz is a `quiz` block in BlockNote (`src/editor/Quiz.tsx`) and a fenced
/// block in Markdown, so assistants can write one:
///
/// ````markdown
/// ```quiz
/// What is the capital of France?
/// - [ ] Lyon
/// - [x] Paris
/// > Paris has been the capital since 987.
/// ```
/// ````
///
/// The lines before the first alternative are the question; `- [x]` marks the
/// right alternative; `>` lines are the explanation. The question and the
/// explanation may hold tables, code fences and `$$` formulas, kept as written
/// (`src/editor/quizMarkup.ts` draws them); inside code and formulas no line is
/// an alternative or an explanation. Mirrors `src/editor/quizFormat.ts`.
const QUIZ_LANGUAGE: &str = "quiz";

struct Quiz {
    question: String,
    options: Vec<String>,
    /// Index of the right alternative in `options`; -1 while none is marked.
    correct: i64,
    explanation: String,
}

impl Quiz {
    fn from_props(props: &Value) -> Self {
        let text = |key: &str| props[key].as_str().unwrap_or("").to_string();
        // The alternatives are kept as a JSON array in a string prop:
        // BlockNote props hold only strings, numbers and booleans.
        let options = props["options"]
            .as_str()
            .and_then(|json| serde_json::from_str::<Vec<String>>(json).ok())
            .unwrap_or_default();
        Quiz {
            question: text("question"),
            options,
            correct: props["correct"].as_i64().unwrap_or(-1),
            explanation: text("explanation"),
        }
    }

    fn into_block(self) -> Value {
        json!({
            "type": "quiz",
            "props": {
                "question": self.question,
                "options": Value::String(json!(self.options).to_string()),
                "correct": self.correct,
                "explanation": self.explanation,
            },
        })
    }
}

/// An alternative line, as `(right, text)`: `- [ ] text` or `- [x] text`
/// (also with `*` or `+`).
fn quiz_option(line: &str) -> Option<(bool, &str)> {
    let rest = line
        .trim_start()
        .strip_prefix(['-', '*', '+'])?
        .trim_start();
    let rest = rest.strip_prefix('[')?;
    let (mark, text) = rest.split_once(']')?;
    let right = match mark.trim() {
        "" => false,
        "x" | "X" => true,
        _ => return None,
    };
    Some((right, text.trim()))
}

/// The line that closes the code fence or `$$` formula opened at `lines[open]`,
/// or `None` when that line opens none, or nothing closes it.
fn quiz_verbatim_end(lines: &[&str], open: usize) -> Option<usize> {
    let line = lines[open].trim();
    let closes: Box<dyn Fn(&str) -> bool> = if line == "$$" {
        Box::new(|line| line == "$$")
    } else {
        let mark = line.chars().next().filter(|c| matches!(c, '`' | '~'))?;
        let length = line.chars().take_while(|c| *c == mark).count();
        // Backticks later in the line make it text with inline code.
        if length < 3 || line[length..].contains('`') {
            return None;
        }
        Box::new(move |line| line.len() >= length && line.chars().all(|c| c == mark))
    };
    (open + 1..lines.len()).find(|&index| closes(lines[index].trim()))
}

fn quiz_from_markdown(text: &str) -> Value {
    let mut question: Vec<&str> = Vec::new();
    let mut options = Vec::new();
    let mut correct = -1;
    let mut explanation: Vec<&str> = Vec::new();
    let lines: Vec<&str> = text.lines().collect();
    let mut verbatim_end = None;
    for (index, &line) in lines.iter().enumerate() {
        if verbatim_end.is_none() {
            verbatim_end = quiz_verbatim_end(&lines, index);
        }
        if let Some(end) = verbatim_end {
            let part = if options.is_empty() {
                &mut question
            } else {
                &mut explanation
            };
            part.push(line.trim_end());
            if index == end {
                verbatim_end = None;
            }
        } else if let Some((right, option)) = quiz_option(line) {
            if right && correct < 0 {
                correct = options.len() as i64;
            }
            options.push(option.to_string());
        } else if let Some(rest) = line.trim_start().strip_prefix('>') {
            explanation.push(rest.strip_prefix(' ').unwrap_or(rest).trim_end());
        } else if options.is_empty() {
            question.push(line.trim());
        } else if !line.trim().is_empty() {
            // Text after the alternatives that is not marked with `>`.
            explanation.push(line.trim());
        }
    }
    Quiz {
        question: question.join("\n").trim().to_string(),
        options,
        correct,
        explanation: explanation.join("\n").trim().to_string(),
    }
    .into_block()
}

fn quiz_to_markdown(props: &Value) -> String {
    let quiz = Quiz::from_props(props);
    let mut lines: Vec<String> = quiz
        .question
        .trim()
        .lines()
        .map(|line| line.trim_end().to_string())
        .collect();
    for (index, option) in quiz.options.iter().enumerate() {
        let mark = if index as i64 == quiz.correct {
            "x"
        } else {
            " "
        };
        lines.push(format!("- [{mark}] {}", option.replace('\n', " ")));
    }
    lines.extend(quiz.explanation.trim().lines().map(|line| {
        let line = line.trim_end();
        if line.is_empty() {
            ">".to_string()
        } else {
            format!("> {line}")
        }
    }));
    let body = lines.join("\n");
    let fence = code_fence(&body);
    format!("{fence}{QUIZ_LANGUAGE}\n{body}\n{fence}")
}

/// The words of a quiz's question or explanation, for the search: without code
/// fences, `$$` marks and the bars and dashes of tables.
fn quiz_plain_text(text: &str) -> String {
    let words: Vec<String> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.starts_with("```") && !line.starts_with("~~~") && *line != "$$")
        .filter(|line| !(line.contains("--") && line.chars().all(|c| "|:- ".contains(c))))
        .map(|line| match line.strip_prefix('|') {
            Some(row) => row
                .split('|')
                .map(str::trim)
                .filter(|cell| !cell.is_empty())
                .collect::<Vec<_>>()
                .join(" "),
            None => line.to_string(),
        })
        .filter(|line| !line.is_empty())
        .collect();
    words.join("\n")
}

// --- Secret fields -------------------------------------------------------------

/// A secret field is a `secret` block in BlockNote (`src/editor/SecretField.tsx`)
/// and a fenced block in Markdown: its label, then its value, encrypted (see
/// `db::vault`). Without the value it is an empty field, for the user to fill in.
///
/// ````markdown
/// ```secret
/// OpenAI API key
/// perai1:…
/// ```
/// ````
const SECRET_LANGUAGE: &str = "secret";

/// `None` when the text is not a field, such as with a value in the open:
/// it stays a code block, so nothing the user wrote is lost.
fn secret_from_markdown(text: &str) -> Option<Value> {
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    let (label, value) = match lines[..] {
        [] => ("", ""),
        [value] if is_sealed_text(value) => ("", value),
        [label] => (label, ""),
        [label, value] if is_sealed_text(value) => (label, value),
        _ => return None,
    };
    Some(json!({ "type": "secret", "props": { "label": label, "value": value } }))
}

fn secret_to_markdown(props: &Value) -> String {
    let label = props["label"].as_str().unwrap_or("").replace('\n', " ");
    let lines: Vec<&str> = [label.trim(), props["value"].as_str().unwrap_or("")]
        .into_iter()
        .filter(|line| !line.is_empty())
        .collect();
    let body = lines.join("\n");
    let fence = code_fence(&body);
    format!("{fence}{SECRET_LANGUAGE}\n{body}\n{fence}")
}

/// Renders BlockNote blocks as Markdown.
pub fn blocks_to_markdown(blocks: &[Value]) -> String {
    blocks_to_markdown_indented(blocks, "")
}

// --- Plain text ----------------------------------------------------------------

pub(crate) fn inline_plain_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| match item["text"].as_str() {
                Some(text) => text.to_string(),
                // Links to other pages are searchable by the title they show.
                None if item["type"] == "pageLink" => {
                    item["props"]["title"].as_str().unwrap_or("").to_string()
                }
                // A formula is found by its LaTeX.
                None if item["type"] == "inlineMath" => {
                    item["props"]["latex"].as_str().unwrap_or("").to_string()
                }
                None => inline_plain_text(&item["content"]),
            })
            .collect(),
        _ => String::new(),
    }
}

fn collect_plain_text(blocks: &[Value], lines: &mut Vec<String>) {
    for block in blocks {
        let content = &block["content"];
        if block["type"] == "math" {
            let latex = block["props"]["latex"].as_str().unwrap_or("").trim();
            if !latex.is_empty() {
                lines.push(latex.to_string());
            }
        } else if block["type"] == "quiz" {
            // A quiz is found by its question, alternatives and explanation.
            let quiz = Quiz::from_props(&block["props"]);
            let text: Vec<String> = std::iter::once(quiz_plain_text(&quiz.question))
                .chain(quiz.options)
                .chain(std::iter::once(quiz_plain_text(&quiz.explanation)))
                .map(|part| part.trim().to_string())
                .filter(|part| !part.is_empty())
                .collect();
            if !text.is_empty() {
                lines.push(text.join(" "));
            }
        } else if block["type"] == "secret" {
            // A secret field is found by its label, never by its value.
            let label = block["props"]["label"].as_str().unwrap_or("").trim();
            if !label.is_empty() {
                lines.push(label.to_string());
            }
        } else if block["type"] == "linkCard" {
            // A link card is found by what it shows.
            let props = &block["props"];
            let text: Vec<&str> = ["title", "description", "siteName"]
                .iter()
                .filter_map(|key| props[*key].as_str())
                .filter(|part| !part.is_empty())
                .collect();
            if !text.is_empty() {
                lines.push(text.join(" "));
            }
        } else if content["type"] == "tableContent" {
            for row in content["rows"].as_array().into_iter().flatten() {
                let text: Vec<String> = row["cells"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|cell| match cell {
                        Value::Object(_) => inline_plain_text(&cell["content"]),
                        other => inline_plain_text(other),
                    })
                    .filter(|t| !t.is_empty())
                    .collect();
                if !text.is_empty() {
                    lines.push(text.join(" "));
                }
            }
        } else {
            let text = inline_plain_text(content);
            if !text.is_empty() {
                lines.push(text);
            }
        }
        if let Some(children) = block["children"].as_array() {
            collect_plain_text(children, lines);
        }
    }
}

/// True for a document with no text: `[]` or only empty paragraphs.
pub fn is_blank(blocks: &[Value]) -> bool {
    blocks.iter().all(|b| {
        b["type"] == "paragraph"
            && b["content"].as_array().is_none_or(Vec::is_empty)
            && b["children"].as_array().is_none_or(Vec::is_empty)
    })
}

/// The text of all blocks, one line per block, for the search index. Mirrors
/// `extractPlainText` in the frontend.
pub fn plain_text(blocks: &[Value]) -> String {
    let mut lines = Vec::new();
    collect_plain_text(blocks, &mut lines);
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_fields_keep_their_encrypted_value() {
        let sealed = format!("perai1:{}", "QUJD".repeat(12));
        let markdown = format!("```secret\nOpenAI API key\n{sealed}\n```");
        let blocks = markdown_to_blocks(&markdown);
        assert_eq!(blocks[0]["type"], "secret");
        assert_eq!(blocks[0]["props"]["label"], "OpenAI API key");
        assert_eq!(blocks[0]["props"]["value"], sealed.as_str());
        assert_eq!(blocks_to_markdown(&blocks), markdown);
        assert_eq!(plain_text(&blocks), "OpenAI API key");

        // Only a label: an empty field. A readable value: nothing is hidden or lost.
        let empty = markdown_to_blocks("```secret\nToken\n```");
        assert_eq!(empty[0]["props"]["value"], "");
        let open = markdown_to_blocks("```secret\nToken\nsk-123\n```");
        assert_eq!(open[0]["type"], "codeBlock");
    }

    fn types(blocks: &[Value]) -> Vec<&str> {
        blocks.iter().map(|b| b["type"].as_str().unwrap()).collect()
    }

    #[test]
    fn parses_headings_paragraphs_and_inline_styles() {
        let blocks =
            markdown_to_blocks("# Livros\n\nLer **muito** e *bem*, com `código` e ~~pressa~~.");
        assert_eq!(types(&blocks), vec!["heading", "paragraph"]);
        assert_eq!(blocks[0]["props"]["level"], 1);
        let content = blocks[1]["content"].as_array().unwrap();
        assert_eq!(content[1]["text"], "muito");
        assert_eq!(content[1]["styles"]["bold"], true);
        assert_eq!(content[3]["styles"]["italic"], true);
        assert_eq!(content[5]["styles"]["code"], true);
        assert_eq!(content[7]["styles"]["strike"], true);
    }

    #[test]
    fn parses_nested_lists_and_tasks() {
        let blocks =
            markdown_to_blocks("- Ficção\n  - Duna\n- [x] Lido\n- [ ] Ler\n\n1. Um\n2. Dois\n");
        assert_eq!(
            types(&blocks),
            vec![
                "bulletListItem",
                "checkListItem",
                "checkListItem",
                "numberedListItem",
                "numberedListItem"
            ]
        );
        assert_eq!(blocks[0]["children"][0]["type"], "bulletListItem");
        assert_eq!(blocks[0]["children"][0]["content"][0]["text"], "Duna");
        assert_eq!(blocks[1]["props"]["checked"], true);
        assert_eq!(blocks[2]["props"]["checked"], false);
    }

    #[test]
    fn parses_loose_list_items_like_tight_ones() {
        let blocks = markdown_to_blocks("- Primeiro\n\n- Segundo\n");
        assert_eq!(types(&blocks), vec!["bulletListItem", "bulletListItem"]);
        assert_eq!(blocks[1]["content"][0]["text"], "Segundo");
    }

    #[test]
    fn code_blocks_get_a_language_blocknote_has() {
        let blocks = markdown_to_blocks(
            "```bash\nls\n```\n\n```TS\nlet a\n```\n\n```toml\na = 1\n```\n\n```\nplain\n```\n",
        );
        let languages: Vec<_> = blocks.iter().map(|b| &b["props"]["language"]).collect();
        assert_eq!(languages, ["shellscript", "typescript", "text", "text"]);
    }

    #[test]
    fn mermaid_code_blocks_keep_their_language() {
        let blocks =
            markdown_to_blocks("```mermaid\ngraph TD\n  A --> B\n```\n\n```mmd\npie\n```\n");
        let languages: Vec<_> = blocks.iter().map(|b| &b["props"]["language"]).collect();
        assert_eq!(languages, ["mermaid", "mermaid"]);
        assert_eq!(
            blocks_to_markdown(&blocks[..1]),
            "```mermaid\ngraph TD\n  A --> B\n```"
        );
    }

    #[test]
    fn parses_inline_and_block_formulas() {
        let blocks = markdown_to_blocks(
            "Euler: $e^{i\\pi} + 1 = 0$ e mais.\n\n$$\n\\int_0^1 x^2\\,dx\n$$\n\nNo meio $$a+b$$ do texto.",
        );
        assert_eq!(types(&blocks), vec!["paragraph", "math", "paragraph"]);
        let content = blocks[0]["content"].as_array().unwrap();
        assert_eq!(
            content[1],
            json!({ "type": "inlineMath", "props": { "latex": "e^{i\\pi} + 1 = 0" } })
        );
        assert_eq!(blocks[1]["props"]["latex"], "\\int_0^1 x^2\\,dx");
        // A display formula inside a sentence stays in the text.
        assert_eq!(blocks[2]["content"][1]["type"], "inlineMath");
        assert_eq!(blocks[2]["content"][1]["props"]["latex"], "a+b");
    }

    #[test]
    fn writes_formulas_back_as_dollars() {
        let markdown = "Euler: $e^{i\\pi} + 1 = 0$ e mais.\n\n$$\n\\int_0^1 x^2\\,dx\n$$";
        assert_eq!(blocks_to_markdown(&markdown_to_blocks(markdown)), markdown);
    }

    #[test]
    fn formulas_are_searchable_by_their_latex() {
        let blocks = markdown_to_blocks("Área $\\pi r^2$\n\n$$\nE = mc^2\n$$");
        assert_eq!(plain_text(&blocks), "Área \\pi r^2\nE = mc^2");
    }

    #[test]
    fn inline_code_keeps_only_the_code_style() {
        let blocks = markdown_to_blocks("**negrito `código` e *mais***");
        let content = blocks[0]["content"].as_array().unwrap();
        let code = content
            .iter()
            .find(|item| item["text"] == "código")
            .unwrap();
        assert_eq!(code["styles"], json!({ "code": true }));
        assert_eq!(content[0]["styles"]["bold"], true);
    }

    #[test]
    fn parses_quotes_code_divider_links_images_and_tables() {
        let markdown = "> Citação\n\n```rust\nfn main() {}\n```\n\n---\n\n[site](https://example.com)\n\n![capa](https://example.com/c.png)\n\n| Livro | Nota |\n| --- | --- |\n| Duna | 5 |\n";
        let blocks = markdown_to_blocks(markdown);
        assert_eq!(
            types(&blocks),
            vec![
                "quote",
                "codeBlock",
                "divider",
                "paragraph",
                "image",
                "table"
            ]
        );
        assert_eq!(blocks[1]["props"]["language"], "rust");
        assert_eq!(blocks[1]["content"][0]["text"], "fn main() {}");
        assert_eq!(blocks[3]["content"][0]["type"], "link");
        assert_eq!(blocks[3]["content"][0]["href"], "https://example.com");
        assert_eq!(blocks[4]["props"]["url"], "https://example.com/c.png");
        assert_eq!(blocks[4]["props"]["caption"], "capa");
        let table = &blocks[5]["content"];
        assert_eq!(table["headerRows"], 1);
        assert_eq!(table["rows"][1]["cells"][0][0]["text"], "Duna");
    }

    #[test]
    fn renders_blocks_as_markdown() {
        let blocks = markdown_to_blocks(
            "## Lista\n\n- Duna\n  - Frank Herbert\n- [x] **Lido**\n\n1. Um\n2. Dois\n\n> Bom\n\n```\nx = 1\n```\n\n---\n\n| A | B |\n| --- | --- |\n| 1 | 2 |",
        );
        assert_eq!(
            blocks_to_markdown(&blocks),
            "## Lista\n\n- Duna\n  - Frank Herbert\n- [x] **Lido**\n1. Um\n2. Dois\n\n> Bom\n\n```\nx = 1\n```\n\n---\n\n| A | B |\n| --- | --- |\n| 1 | 2 |"
        );
    }

    #[test]
    fn stored_media_survives_a_markdown_round_trip() {
        let markdown = "![capa](perai-media://a1-2.png)\n\n[trailer](perai-media://b3-4.mp4)\n\n[perai-media://c5-6.mp3](perai-media://c5-6.mp3)\n\n[ata](perai-media://d7-8.pdf)\n\n[site](https://example.com/v.mp4)";
        let blocks = markdown_to_blocks(markdown);
        assert_eq!(
            types(&blocks),
            vec!["image", "video", "audio", "file", "paragraph"]
        );
        assert_eq!(blocks[1]["props"]["name"], "trailer");
        assert_eq!(blocks[2]["props"]["name"], "");
        assert_eq!(blocks_to_markdown(&blocks), markdown);
    }

    #[test]
    fn markdown_round_trip_keeps_structure() {
        let markdown =
            "# Livros\n\n- [ ] Duna\n- [x] *Neuromancer*\n\nNotas com [link](https://a.b).";
        let blocks = markdown_to_blocks(markdown);
        let again = markdown_to_blocks(&blocks_to_markdown(&blocks));
        assert_eq!(blocks, again);
    }

    #[test]
    fn renders_blocks_saved_by_the_editor() {
        // Shape produced by BlockNote's editor.document, with ids and default props.
        let saved: Vec<Value> = serde_json::from_str(
            r#"[{"id":"a","type":"paragraph","props":{"textColor":"default","backgroundColor":"default","textAlignment":"left"},
                 "content":[{"type":"text","text":"Olá ","styles":{}},{"type":"text","text":"mundo","styles":{"bold":true,"textColor":"red"}}],"children":[]},
                {"id":"b","type":"table","props":{"textColor":"default"},"content":{"type":"tableContent","columnWidths":[null,null],
                 "rows":[{"cells":[{"type":"tableCell","content":[{"type":"text","text":"x","styles":{}}],"props":{}},{"type":"tableCell","content":[],"props":{}}]}]},"children":[]}]"#,
        )
        .unwrap();
        assert_eq!(
            blocks_to_markdown(&saved),
            "Olá **mundo**\n\n| x |  |\n| --- | --- |"
        );
        assert_eq!(plain_text(&saved), "Olá mundo\nx");
    }

    #[test]
    fn plain_text_includes_children_and_tables() {
        let blocks = markdown_to_blocks("- Pai\n  - Filho\n\n| a | b |\n| --- | --- |\n| c | d |");
        assert_eq!(plain_text(&blocks), "Pai\nFilho\na b\nc d");
    }

    #[test]
    fn merged_table_cells_keep_columns_aligned() {
        // "A" spans two columns; "C" spans two rows, so the second row only
        // stores the cells right of it.
        let blocks: Vec<Value> = serde_json::from_str(
            r#"[{"type":"table","content":{"type":"tableContent","rows":[
                 {"cells":[{"type":"tableCell","props":{"colspan":2},"content":[{"type":"text","text":"A","styles":{}}]},
                           {"type":"tableCell","props":{"rowspan":2},"content":[{"type":"text","text":"C","styles":{}}]}]},
                 {"cells":[{"type":"tableCell","props":{},"content":[{"type":"text","text":"x","styles":{}}]},
                           {"type":"tableCell","props":{},"content":[{"type":"text","text":"y","styles":{}}]}]}]},
                "children":[]}]"#,
        )
        .unwrap();
        assert_eq!(
            blocks_to_markdown(&blocks),
            "| A |  | C |
| --- | --- | --- |
| x | y |  |"
        );
    }

    #[test]
    fn columns_render_one_after_another() {
        let blocks: Vec<Value> = serde_json::from_str(
            r#"[{"type":"columnList","props":{},"content":[],"children":[
                 {"type":"column","props":{"width":1},"content":[],"children":[
                   {"type":"paragraph","content":[{"type":"text","text":"Esquerda","styles":{}}],"children":[]}]},
                 {"type":"column","props":{"width":1},"content":[],"children":[
                   {"type":"bulletListItem","content":[{"type":"text","text":"Direita","styles":{}}],"children":[]}]}]},
                {"type":"paragraph","content":[{"type":"text","text":"Depois","styles":{}}],"children":[]}]"#,
        )
        .unwrap();
        assert_eq!(
            blocks_to_markdown(&blocks),
            "Esquerda

- Direita

Depois"
        );
        assert_eq!(
            plain_text(&blocks),
            "Esquerda
Direita
Depois"
        );
    }

    #[test]
    fn page_links_round_trip_through_markdown() {
        let blocks =
            markdown_to_blocks("Veja [Livros](perai-anota://page/7) e [site](https://example.com)");
        let content = &blocks[0]["content"];
        assert_eq!(content[1]["type"], "pageLink");
        assert_eq!(content[1]["props"]["pageId"], 7);
        assert_eq!(content[1]["props"]["title"], "Livros");
        assert_eq!(content[3]["type"], "link");
        assert_eq!(
            blocks_to_markdown(&blocks),
            "Veja [Livros](perai-anota://page/7) e [site](https://example.com)"
        );
        assert_eq!(plain_text(&blocks), "Veja Livros e site");
    }

    #[test]
    fn refreshes_page_link_titles() {
        let mut blocks = markdown_to_blocks(
            "- [Antigo](perai-anota://page/7)
  - [Outra](perai-anota://page/8)",
        );
        refresh_page_link_titles(&mut blocks, &|id| (id == 7).then(|| "Novo".to_string()));
        assert_eq!(
            blocks_to_markdown(&blocks),
            "- [Novo](perai-anota://page/7)
  - [Outra](perai-anota://page/8)"
        );
    }

    #[test]
    fn empty_markdown_gives_no_blocks() {
        assert!(markdown_to_blocks("").is_empty());
        assert_eq!(blocks_to_markdown(&[]), "");
    }

    #[test]
    fn a_resolver_redirects_links_and_images() {
        let mut seen = Vec::new();
        let blocks = markdown_to_blocks_with(
            "Ver [aqui](Outra%20abc.md), [[Nota#Seção|n]] e [site](https://x.com) e [foi](gone.md)\n\n![foto](img/a.png)\n\n![[doc.pdf]]\n\n![[Nota]]",
            &mut |link| {
                seen.push((link.url.to_string(), link.image, link.wiki));
                match link.url {
                    "Outra%20abc.md" => LinkTarget::Page {
                        id: -1,
                        title: "Outra".into(),
                    },
                    "Nota#Seção" | "Nota" => LinkTarget::Page {
                        id: -2,
                        title: "Nota".into(),
                    },
                    "img/a.png" => LinkTarget::Url("perai-media://aa-1.png".into()),
                    "doc.pdf" => LinkTarget::Url("perai-media://bb-2.pdf".into()),
                    "gone.md" => LinkTarget::Plain,
                    _ => LinkTarget::Keep,
                }
            },
        );
        assert!(seen.contains(&("Nota#Seção".to_string(), false, true)));
        assert!(seen.contains(&("doc.pdf".to_string(), true, true)));
        let content = &blocks[0]["content"];
        assert_eq!(content[1]["props"]["pageId"], -1);
        assert_eq!(content[1]["props"]["title"], "Outra");
        assert_eq!(content[3]["props"]["title"], "Nota");
        assert_eq!(content[5]["href"], "https://x.com");
        assert_eq!(content[6]["text"], " e ");
        assert_eq!(content[7]["text"], "foi");
        assert_eq!(blocks[1]["type"], "image");
        assert_eq!(blocks[1]["props"]["url"], "perai-media://aa-1.png");
        assert_eq!(blocks[2]["type"], "file");
        assert_eq!(blocks[2]["props"]["url"], "perai-media://bb-2.pdf");
        assert_eq!(blocks[3]["content"][0]["type"], "pageLink");
        assert_eq!(blocks[3]["content"][0]["props"]["pageId"], -2);
    }

    #[test]
    fn wiki_links_become_page_links_by_title() {
        let blocks = markdown_to_blocks("Ver [[Receitas de bolo]] e [[Livros|meus livros]]");
        let content = &blocks[0]["content"];
        assert_eq!(content[1]["type"], "pageLink");
        assert_eq!(content[1]["props"]["pageId"], 0);
        assert_eq!(content[1]["props"]["title"], "Receitas de bolo");
        assert_eq!(content[3]["props"]["title"], "Livros");
        assert_eq!(
            blocks_to_markdown(&blocks),
            "Ver [[Receitas de bolo]] e [[Livros]]"
        );
    }

    #[test]
    fn link_cards_are_plain_links_in_markdown_and_searchable() {
        let card = json!({ "type": "linkCard", "props": {
            "href": "https://example.com/a", "title": "Exemplo", "description": "Um site",
            "image": "", "siteName": "Example" } });
        assert_eq!(
            blocks_to_markdown(std::slice::from_ref(&card)),
            "[Exemplo](https://example.com/a)"
        );
        assert_eq!(plain_text(&[card]), "Exemplo Um site Example");
    }

    #[test]
    fn quizzes_round_trip_through_markdown() {
        let markdown = "```quiz\nQual é a capital da França?\n- [ ] Lyon\n- [x] Paris\n- [ ] Marselha\n> Paris é a capital desde 987.\n>\n> Lyon é a terceira maior cidade.\n```";
        let blocks = markdown_to_blocks(markdown);
        assert_eq!(types(&blocks), vec!["quiz"]);
        let props = &blocks[0]["props"];
        assert_eq!(props["question"], "Qual é a capital da França?");
        assert_eq!(props["options"], r#"["Lyon","Paris","Marselha"]"#);
        assert_eq!(props["correct"], 1);
        assert_eq!(
            props["explanation"],
            "Paris é a capital desde 987.\n\nLyon é a terceira maior cidade."
        );
        assert_eq!(blocks_to_markdown(&blocks), markdown);
    }

    #[test]
    fn quizzes_hold_tables_code_and_formulas() {
        let question = "O que imprime?\n\n```js\nif (ok) {\n  - [ ] a\n\n  > b\n}\n```\n\n| a | b |\n| --- | :-: |\n| 1 | 2 |\n\n$$\nx\n> 0\n$$";
        let explanation = "Veja:\n\n```\n  - [x] nada\n```";
        let quoted = explanation
            .lines()
            .map(|line| format!("> {line}").trim_end().to_string())
            .collect::<Vec<_>>()
            .join("\n");
        let markdown = format!("````quiz\n{question}\n- [x] `1`\n- [ ] 2\n{quoted}\n````");
        let blocks = markdown_to_blocks(&markdown);
        assert_eq!(types(&blocks), vec!["quiz"]);
        let props = &blocks[0]["props"];
        assert_eq!(props["question"], question);
        assert_eq!(props["options"], r#"["`1`","2"]"#);
        assert_eq!(props["correct"], 0);
        assert_eq!(props["explanation"], explanation);
        assert_eq!(blocks_to_markdown(&blocks), markdown);
        // An explanation that is not marked with `>` keeps its code too.
        let blocks =
            markdown_to_blocks("````quiz\nQ\n- [x] a\n~~~py\ndef f():\n    - [ ] x\n~~~\n````");
        assert_eq!(
            blocks[0]["props"]["explanation"],
            "~~~py\ndef f():\n    - [ ] x\n~~~"
        );
        // A fence nothing closes is text, and hides no alternative.
        let blocks = markdown_to_blocks("````quiz\n```js\n- [x] a\n````");
        assert_eq!(blocks[0]["props"]["options"], r#"["a"]"#);
    }

    #[test]
    fn quizzes_accept_loose_writing() {
        let blocks = markdown_to_blocks(
            "```Quiz\n\nQuanto é $2+2$?\n\n* [ ] 3\n* [X] 4\n+ [x] 5\nPorque sim.\n```",
        );
        let props = &blocks[0]["props"];
        assert_eq!(props["question"], "Quanto é $2+2$?");
        assert_eq!(props["options"], r#"["3","4","5"]"#);
        // Only the first marked alternative is the right one.
        assert_eq!(props["correct"], 1);
        assert_eq!(props["explanation"], "Porque sim.");
    }

    #[test]
    fn quizzes_without_a_right_alternative_keep_none() {
        let blocks = markdown_to_blocks("```quiz\nPergunta\n- [ ] a\n- [ ] b\n```");
        assert_eq!(blocks[0]["props"]["correct"], -1);
        assert_eq!(
            blocks_to_markdown(&blocks),
            "```quiz\nPergunta\n- [ ] a\n- [ ] b\n```"
        );
    }

    #[test]
    fn quizzes_are_searchable() {
        let blocks =
            markdown_to_blocks("```quiz\nCapital?\n- [x] Paris\n- [ ] Lyon\n> Desde 987.\n```");
        assert_eq!(plain_text(&blocks), "Capital? Paris Lyon Desde 987.");
    }

    #[test]
    fn code_with_backticks_round_trips() {
        let markdown = "Use `` `a` `` e ```` ```quiz ```` no texto.\n\n````markdown\n```quiz\nPergunta\n```\n````";
        let blocks = markdown_to_blocks(markdown);
        assert_eq!(blocks[0]["content"][1]["text"], "`a`");
        assert_eq!(blocks[0]["content"][3]["text"], "```quiz");
        assert_eq!(blocks[1]["content"][0]["text"], "```quiz\nPergunta\n```");
        assert_eq!(blocks_to_markdown(&blocks), markdown);
    }

    #[test]
    fn plain_inline_code_and_code_blocks_keep_their_short_form() {
        let markdown = "Rode `ls`.\n\n```rust\nfn main() {}\n```";
        assert_eq!(blocks_to_markdown(&markdown_to_blocks(markdown)), markdown);
    }

    #[test]
    fn markdown_edits_keep_the_blocks_they_do_not_touch() {
        let blocks = vec![
            json!({ "type": "heading", "props": { "level": 2, "textColor": "red" }, "content": [{ "type": "text", "text": "Livros", "styles": {} }] }),
            json!({ "type": "paragraph", "props": { "textAlignment": "center" }, "content": [{ "type": "text", "text": "Lidos em 2026", "styles": {} }] }),
            json!({ "type": "checkListItem", "props": { "checked": false }, "content": [{ "type": "text", "text": "Duna", "styles": {} }] }),
            json!({ "type": "checkListItem", "props": { "checked": true }, "content": [{ "type": "text", "text": "Neuromancer", "styles": {} }] }),
        ];
        let markdown = blocks_to_markdown(&blocks);

        // A change inside one list item reparses only that item.
        let edited = splice_markdown_edit(&blocks, &markdown.replace("[ ] Duna", "[x] Duna"));
        assert_eq!(edited.len(), 4);
        assert_eq!(edited[0], blocks[0]);
        assert_eq!(edited[1], blocks[1]);
        assert_eq!(edited[2]["props"]["checked"], true);
        assert_eq!(edited[3], blocks[3]);

        // Text added at the end of a block, and a new block after the last.
        let edited = splice_markdown_edit(&blocks, &markdown.replace("2026", "2026 e 2027"));
        assert_eq!(edited[1]["content"][0]["text"], "Lidos em 2026 e 2027");
        assert_eq!(edited[0], blocks[0]);
        let edited = splice_markdown_edit(&blocks, &format!("{markdown}\n- [ ] Fundação"));
        assert_eq!(
            types(&edited),
            [
                "heading",
                "paragraph",
                "checkListItem",
                "checkListItem",
                "checkListItem"
            ]
        );
        assert_eq!(edited[..3], blocks[..3]);

        // Removing a block, and an edit that changes nothing.
        let edited = splice_markdown_edit(&blocks, &markdown.replace("Lidos em 2026\n\n", ""));
        assert_eq!(
            types(&edited),
            ["heading", "checkListItem", "checkListItem"]
        );
        assert_eq!(edited[0], blocks[0]);
        assert_eq!(splice_markdown_edit(&blocks, &markdown), blocks);
    }

    #[test]
    fn markdown_edits_find_the_change_among_repeated_text() {
        let blocks = markdown_to_blocks("Olá\n\nOlá\n\nOlá");
        let edited = splice_markdown_edit(&blocks, "Olá\n\nOlá, mundo\n\nOlá");
        assert_eq!(blocks_to_markdown(&edited), "Olá\n\nOlá, mundo\n\nOlá");
        assert_eq!(edited[0], blocks[0]);
        assert_eq!(edited[2], blocks[2]);
    }
}
