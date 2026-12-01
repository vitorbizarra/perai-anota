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

## Releasing

1. Bump `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
3. The release workflow builds the Windows, macOS (Apple Silicon and Intel) and Linux
   installers and attaches them to a draft GitHub Release. Review it and publish.

The builds are not signed with paid certificates. macOS builds are ad-hoc signed, so on first
launch users may need to right-click the app and choose Open; Windows may show a SmartScreen warning.

## License

[GPL-3.0](LICENSE)
