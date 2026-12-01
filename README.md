# Peraí, Anota!

A local-first desktop notes and pages app, in the spirit of Notion.
Everything stays on your computer: no server, no account, no telemetry.

Built with [Tauri 2](https://tauri.app), React, TypeScript, [BlockNote](https://www.blocknotejs.org) and SQLite.

## Images, video and audio

Add them with the `/` menu (Image, Video, Audio, File), or by pasting or dropping a file into a
page. Files are copied into a `media` folder next to `notes.db` and shown from there; links to files
on the internet are not loaded, since the app never goes online. When you remove one and leave
the page (until then, undo can bring it back), its file leaves the folder unless another page or a
page in the trash still uses it. It waits in `media/.removed`, in case the block was cut to be
pasted elsewhere, and is deleted when the app next starts or the trash is emptied. A backup writes `<name>.db` plus a
`<name>-media` folder with the files its pages use: to restore one, put both back as `notes.db`
and `media`.

## Connecting AI assistants (MCP)

The app includes a [Model Context Protocol](https://modelcontextprotocol.io) server, so assistants
such as Claude can search, read, create and edit your pages ("note this down in Perai", "update my
book list"). It runs locally over stdio, started by the assistant as:

```sh
perai-anota --mcp            # uses the app's notes.db
perai-anota --mcp --db PATH  # uses another database file
```

Open **Settings → Integrations** in the app for ready-to-paste setup for Claude Desktop, Claude
Code, Codex, Gemini CLI, VS Code (Copilot) and other apps that support local (stdio) MCP servers,
with the path of your installed executable. Apps that only connect to remote MCP servers by URL
(ChatGPT on the web, the Gemini app) cannot use it, since the server never leaves your computer.

Tools: `list_workspaces`, `list_pages`, `search_pages`, `read_page`, `create_page`,
`append_to_page`, `update_page` and `move_page_to_trash`. Pages are exchanged as Markdown. The
assistant can never delete pages permanently, and the app refreshes itself when pages change.

The app itself still makes no network requests, but whatever the assistant reads or writes is
part of your conversation with it.

## Development

Prerequisites: [Node.js](https://nodejs.org) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust and the platform toolchain).

```sh
npm install
npm run tauri dev
```

Checks:

```sh
npx tsc --noEmit
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test
```

## Releasing

1. Bump `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
3. The release workflow builds the Windows, macOS (Apple Silicon and Intel) and Linux
   installers and attaches them to a draft GitHub Release. Review it and publish.

The builds are not signed with paid certificates. macOS builds are ad-hoc signed, so on first
launch users may need to right-click the app and choose Open; Windows may show a SmartScreen warning.

## License

[GPL-3.0](LICENSE)

The app icon is the pear from [Fluent Emoji](https://github.com/microsoft/fluentui-emoji),
© Microsoft Corporation, under the MIT license: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
