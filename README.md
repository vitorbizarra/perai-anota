# Peraí, Anota!

A local-first desktop notes and pages app, in the spirit of Notion.
Everything stays on your computer: no server, no account, no telemetry.

Built with [Tauri 2](https://tauri.app), React, TypeScript, [BlockNote](https://www.blocknotejs.org) and SQLite.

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

## License

[GPL-3.0](LICENSE)
