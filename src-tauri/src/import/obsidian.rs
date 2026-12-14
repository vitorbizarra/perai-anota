//! What sets an Obsidian vault apart from other Markdown folders, besides the
//! `[[links]]` and `![[embeds]]` that `resolve` handles: `#tags` in the text.

use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd, TextMergeStream};

/// Whether `c` can be part of a tag name: letters, digits, `_`, `-` and `/`
/// (nested tags, `#area/sub`).
fn is_tag_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '-' | '/')
}

/// The `#tags` in a note's text, without the `#`, in order and once each.
/// Like Obsidian, a tag starts after a space or at the start of the text and
/// has a character other than digits; tags in code and in link targets are not tags.
pub fn inline_tags(markdown: &str) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();
    let mut in_code = 0;
    let parser = Parser::new_ext(markdown, Options::ENABLE_WIKILINKS | Options::ENABLE_TABLES);
    for event in TextMergeStream::new(parser) {
        match event {
            Event::Start(Tag::CodeBlock(_)) => in_code += 1,
            Event::End(TagEnd::CodeBlock) => in_code -= 1,
            Event::Text(text) if in_code == 0 => {
                let mut previous = ' ';
                let mut chars = text.char_indices().peekable();
                while let Some((i, c)) = chars.next() {
                    if c == '#' && previous.is_whitespace() {
                        let rest = &text[i + 1..];
                        let len = rest
                            .char_indices()
                            .find(|(_, c)| !is_tag_char(*c))
                            .map_or(rest.len(), |(at, _)| at);
                        let tag = rest[..len].trim_end_matches('/');
                        if tag.chars().any(|c| !c.is_ascii_digit())
                            && !tags.iter().any(|t| t.eq_ignore_ascii_case(tag))
                        {
                            tags.push(tag.to_string());
                        }
                        while chars.peek().is_some_and(|(at, _)| *at <= i + len) {
                            chars.next();
                        }
                        previous = '#';
                        continue;
                    }
                    previous = c;
                }
            }
            _ => {}
        }
    }
    tags.retain(|t| !t.is_empty());
    tags
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_tags_in_the_text() {
        let tags = inline_tags(
            "#ideia no início, outra #projeto/casa e #ideia de novo.\n\n\
             Não: issue#3, #123, `#código`, [[Nota#Seção]].\n\n\
             ```\n#comentario\n```\n\n- item #lista_1\n",
        );
        assert_eq!(tags, vec!["ideia", "projeto/casa", "lista_1"]);
    }
}
