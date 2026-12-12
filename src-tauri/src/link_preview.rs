//! Link cards: the title, description and picture a web page gives for
//! sharing (Open Graph tags, else its `<title>` and description), fetched once
//! when the user asks for a card. The picture is copied into the media folder,
//! so the card shows without going online again.

use std::path::Path;
use std::time::Duration;

use reqwest::Url;
use serde::Serialize;

use crate::media;

/// The most of a page that is read: the tags sit in its `<head>`.
const MAX_HTML_BYTES: usize = 1024 * 1024;
const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(10);
/// A generic name: nothing about the user or the app's install is sent.
const USER_AGENT: &str = "Mozilla/5.0 (compatible; link preview)";

/// What a card shows. `image` is a `perai-media://` URL, or empty.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkPreview {
    pub url: String,
    pub title: String,
    pub description: String,
    pub image: String,
    pub site_name: String,
}

/// The tags found in a page, before its picture is downloaded.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct PageTags {
    pub title: String,
    pub description: String,
    /// Absolute URL of the picture, if any.
    pub image: Option<String>,
    pub site_name: String,
}

/// Only web addresses get a card.
pub fn parse_url(url: &str) -> Result<Url, String> {
    let parsed = Url::parse(url.trim()).map_err(|_| "invalid url".to_string())?;
    match parsed.scheme() {
        "http" | "https" if parsed.host_str().is_some() => Ok(parsed),
        _ => Err("invalid url".to_string()),
    }
}

/// Reads the card's tags from a page's HTML. Relative picture addresses are
/// resolved against `base`.
pub fn parse_tags(html: &str, base: &Url) -> PageTags {
    let mut og_title = None;
    let mut og_description = None;
    let mut og_image = None;
    let mut og_site = None;
    let mut description = None;
    let mut twitter_image = None;

    for tag in tags_named(html, "meta") {
        let key = attribute(tag, "property")
            .or_else(|| attribute(tag, "name"))
            .map(|k| k.to_ascii_lowercase());
        let Some(content) = attribute(tag, "content").map(|c| decode_entities(c.trim())) else {
            continue;
        };
        if content.is_empty() {
            continue;
        }
        let slot = match key.as_deref() {
            Some("og:title") => &mut og_title,
            Some("og:description") => &mut og_description,
            Some("og:image" | "og:image:url" | "og:image:secure_url") => &mut og_image,
            Some("og:site_name") => &mut og_site,
            Some("description") => &mut description,
            Some("twitter:image" | "twitter:image:src") => &mut twitter_image,
            _ => continue,
        };
        slot.get_or_insert(content);
    }

    let title = og_title.unwrap_or_else(|| title_element(html).unwrap_or_default());
    let image = og_image
        .or(twitter_image)
        .and_then(|src| base.join(&src).ok())
        .filter(|url| matches!(url.scheme(), "http" | "https"))
        .map(String::from);
    PageTags {
        title: shorten(&title, 200),
        description: shorten(&og_description.or(description).unwrap_or_default(), 400),
        image,
        site_name: shorten(&og_site.unwrap_or_default(), 100),
    }
}

/// The insides of every `<name ...>` tag, case-insensitively.
fn tags_named<'a>(html: &'a str, name: &str) -> impl Iterator<Item = &'a str> + 'a {
    let lower = html.to_ascii_lowercase();
    let open = format!("<{name}");
    let mut starts = Vec::new();
    let mut from = 0;
    while let Some(i) = lower[from..].find(&open) {
        let start = from + i + open.len();
        // `<metadata` is not `<meta`.
        if lower[start..].starts_with(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>') {
            starts.push(start);
        }
        from = start;
    }
    starts.into_iter().filter_map(move |start| {
        let end = html[start..].find('>')?;
        Some(&html[start..start + end])
    })
}

/// The value of attribute `name` in the insides of a tag.
fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let lower = tag.to_ascii_lowercase();
    let mut from = 0;
    while let Some(i) = lower[from..].find(name) {
        let at = from + i;
        from = at + name.len();
        let before_ok = at == 0 || lower.as_bytes()[at - 1].is_ascii_whitespace();
        let rest = lower[from..].trim_start();
        if !before_ok || !rest.starts_with('=') {
            continue;
        }
        let value_start = tag.len() - rest.len() + 1;
        let value = tag[value_start..].trim_start();
        return Some(match value.chars().next()? {
            quote @ ('"' | '\'') => value[1..].split(quote).next().unwrap_or(""),
            _ => value
                .split(|c: char| c.is_ascii_whitespace() || c == '/')
                .next()
                .unwrap_or(""),
        });
    }
    None
}

fn title_element(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let open_end = start + lower[start..].find('>')? + 1;
    let close = open_end + lower[open_end..].find("</title")?;
    let text = decode_entities(html[open_end..close].trim());
    Some(text.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// The entities common in titles and descriptions.
fn decode_entities(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let Some(end) = rest[..rest.len().min(12)].find(';') else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let entity = &rest[1..end];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ => entity
                .strip_prefix("#x")
                .or_else(|| entity.strip_prefix("#X"))
                .and_then(|hex| u32::from_str_radix(hex, 16).ok())
                .or_else(|| entity.strip_prefix('#').and_then(|dec| dec.parse().ok()))
                .and_then(char::from_u32),
        };
        match decoded {
            Some(c) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn shorten(text: &str, max_chars: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let cut: String = text.chars().take(max_chars - 1).collect();
    format!("{}…", cut.trim_end())
}

fn client() -> Result<reqwest::Client, String> {
    // reqwest is built without a default TLS provider (as for the updater).
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| format!("network error: {e}"))
}

/// Reads at most `max` bytes of a response.
async fn read_limited(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("network error: {e}"))?
    {
        let room = max.saturating_sub(bytes.len());
        bytes.extend_from_slice(&chunk[..chunk.len().min(room)]);
        if bytes.len() >= max {
            break;
        }
    }
    Ok(bytes)
}

fn content_type(response: &reqwest::Response) -> String {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase()
}

/// Fetches `url` and builds its card, saving its picture in `media_dir`. A
/// picture that fails to download only leaves the card without one.
pub async fn fetch(url: &str, media_dir: &Path) -> Result<LinkPreview, String> {
    let url = parse_url(url)?;
    let client = client()?;
    let response = client
        .get(url.clone())
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("network error: {e}"))?;
    // Redirects (http to https, short links) end on the page that has the tags.
    let final_url = response.url().clone();
    if !content_type(&response).contains("html") {
        return Err("network error: not a web page".to_string());
    }
    let html = read_limited(response, MAX_HTML_BYTES).await?;
    let tags = parse_tags(&String::from_utf8_lossy(&html), &final_url);

    let image = match &tags.image {
        Some(src) => fetch_image(&client, src, media_dir)
            .await
            .unwrap_or_default(),
        None => String::new(),
    };
    let site_name = if tags.site_name.is_empty() {
        final_url
            .host_str()
            .unwrap_or("")
            .trim_start_matches("www.")
            .to_string()
    } else {
        tags.site_name
    };
    Ok(LinkPreview {
        url: url.to_string(),
        title: tags.title,
        description: tags.description,
        image,
        site_name,
    })
}

async fn fetch_image(
    client: &reqwest::Client,
    src: &str,
    media_dir: &Path,
) -> Result<String, String> {
    let response = client
        .get(src)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let kind = content_type(&response);
    let extension = match kind.split(';').next().unwrap_or("").trim() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        _ => return Err("not an image".into()),
    };
    if response
        .content_length()
        .is_some_and(|len| len as usize > MAX_IMAGE_BYTES)
    {
        return Err("image too large".into());
    }
    let bytes = read_limited(response, MAX_IMAGE_BYTES + 1).await?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("image too large".into());
    }
    media::save(media_dir, &format!("link.{extension}"), &bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> Url {
        Url::parse("https://example.com/blog/post").unwrap()
    }

    #[test]
    fn reads_open_graph_tags_first() {
        let html = r#"<html><head>
            <title>Plain title</title>
            <meta name="description" content="Plain description">
            <meta property="og:title" content="Caf&eacute; &amp; P&#227;o">
            <meta content="OG description" property="og:description" />
            <META PROPERTY="og:image" CONTENT="/img/cover.png">
            <meta property="og:site_name" content='Example Blog'>
        </head></html>"#;
        let tags = parse_tags(html, &base());
        assert_eq!(tags.title, "Caf&eacute; & Pão");
        assert_eq!(tags.description, "OG description");
        assert_eq!(
            tags.image.as_deref(),
            Some("https://example.com/img/cover.png")
        );
        assert_eq!(tags.site_name, "Example Blog");
    }

    #[test]
    fn falls_back_to_title_and_description() {
        let html = "<head><metadata x='y'><title>\n  Hello   world \n</title>\
                    <meta name=description content=Short></head>";
        let tags = parse_tags(html, &base());
        assert_eq!(tags.title, "Hello world");
        assert_eq!(tags.description, "Short");
        assert_eq!(tags.image, None);
    }

    #[test]
    fn only_web_addresses_are_fetched() {
        assert!(parse_url("https://example.com/a").is_ok());
        assert!(parse_url(" http://example.com ").is_ok());
        assert!(parse_url("file:///C:/Windows/win.ini").is_err());
        assert!(parse_url("javascript:alert(1)").is_err());
        assert!(parse_url("not a url").is_err());
    }

    #[test]
    fn pictures_must_be_web_addresses() {
        let html = r#"<meta property="og:image" content="data:image/png;base64,AAAA">"#;
        assert_eq!(parse_tags(html, &base()).image, None);
    }

    #[test]
    fn long_text_is_shortened() {
        let long = "a".repeat(500);
        let html = format!(r#"<meta name="description" content="{long}">"#);
        let description = parse_tags(&html, &base()).description;
        assert_eq!(description.chars().count(), 400);
        assert!(description.ends_with('…'));
    }
}
