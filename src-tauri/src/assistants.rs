//! Connects the MCP server to the assistants that install one from a link:
//! the app opens the link, and the assistant shows the server and asks the
//! person to confirm. Claude Desktop has no such link (see `claude_desktop`).

use std::process::Command;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::json;

use crate::app_paths;
use crate::claude_desktop::{SERVER_ARG, SERVER_NAME};

/// Percent-encodes everything but the unreserved characters.
fn encode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                char::from(b).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// The link that installs the server in `client`; `None` for an unknown one.
fn install_link(client: &str, executable: &str) -> Option<String> {
    let args = [SERVER_ARG];
    let config = || {
        let config = json!({ "command": executable, "args": args }).to_string();
        encode(&STANDARD.encode(config))
    };
    match client {
        "vscode" => {
            let config = json!({ "name": SERVER_NAME, "command": executable, "args": args });
            Some(format!(
                "vscode:mcp/install?{}",
                encode(&config.to_string())
            ))
        }
        "cursor" => Some(format!(
            "cursor://anysphere.cursor-deeplink/mcp/install?name={SERVER_NAME}&config={}",
            config()
        )),
        "lmstudio" => Some(format!(
            "lmstudio://add_mcp?name={SERVER_NAME}&config={}",
            config()
        )),
        _ => None,
    }
}

/// Opens the link in its app. `false` when no app takes it.
#[cfg(windows)]
fn open_link(link: &str) -> bool {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    let scheme = link.split(':').next().unwrap_or_default();
    // Without the app, Windows would open a window asking which one to use.
    let installed = Command::new("reg")
        .args(["query", &format!(r"HKCR\{scheme}"), "/v", "URL Protocol"])
        .creation_flags(NO_WINDOW)
        .output()
        .is_ok_and(|output| output.status.success());
    installed
        && Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", link])
            .spawn()
            .is_ok()
}

#[cfg(not(windows))]
fn open_link(link: &str) -> bool {
    let program = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    Command::new(program)
        .arg(link)
        .status()
        .is_ok_and(|status| status.success())
}

/// Opens the installation in the assistant. `false` when it is not installed.
#[tauri::command]
pub async fn connect_assistant(client: String) -> Result<bool, String> {
    let executable = app_paths::executable_path()
        .ok_or_else(|| "file error: executable not found".to_string())?;
    let link = install_link(&client, &executable.to_string_lossy())
        .ok_or_else(|| "unknown assistant".to_string())?;
    Ok(open_link(&link))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const EXE: &str = r"C:\Perai Anota\perai-anota.exe";

    fn decode(text: &str) -> String {
        let bytes = text.as_bytes();
        let mut out = Vec::new();
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b'%' {
                out.push(u8::from_str_radix(&text[i + 1..i + 3], 16).unwrap());
                i += 3;
            } else {
                out.push(bytes[i]);
                i += 1;
            }
        }
        String::from_utf8(out).unwrap()
    }

    #[test]
    fn links_carry_the_command_and_the_argument() {
        let vscode = install_link("vscode", EXE).unwrap();
        let config = decode(vscode.strip_prefix("vscode:mcp/install?").unwrap());
        let config: Value = serde_json::from_str(&config).unwrap();
        assert_eq!(config["name"], SERVER_NAME);
        assert_eq!(config["command"], EXE);
        assert_eq!(config["args"], json!(["--mcp"]));

        for client in ["cursor", "lmstudio"] {
            let link = install_link(client, EXE).unwrap();
            assert!(link.starts_with(&format!("{client}://")), "{link}");
            assert!(link.contains(&format!("name={SERVER_NAME}&")), "{link}");
            let (_, config) = link.split_once("&config=").unwrap();
            let config = STANDARD.decode(decode(config)).unwrap();
            let config: Value = serde_json::from_slice(&config).unwrap();
            assert_eq!(config, json!({ "command": EXE, "args": ["--mcp"] }));
        }
    }

    #[test]
    fn unknown_assistants_have_no_link() {
        assert_eq!(install_link("other", EXE), None);
    }
}
