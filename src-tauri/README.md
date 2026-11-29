# Commit Warrior — desktop app (Rust + Tauri)

The Windows app is a Tauri v2 shell around the same frontend used by the website (`public/`).
The difference is the backend: instead of the Node/Express server, `src-tauri/src/` is a Rust
implementation of the GitHub stats API, exposed to the webview as Tauri commands.

## Why this shape

- **One frontend** — `public/index.html`, `app.js`, `styles.css` are shared. `public/bridge.js`
  detects Tauri and calls Rust commands instead of `fetch('/api/...')`.
- **Real Rust backend** — `github.rs` (HTTP + cache + calendar parsing), `signals.rs`
  (rank/streak/insights), and `cards.rs` (SVG cards) are ports of the Node modules.
- **Scales to widgets** — the command layer is the seam extra surfaces talk to; the cache
  and data model live in Rust, not in the webview.

## Floating widget

A frameless, always-on-top mini window (`public/widget.html`) shows rank, score, current
streak, today's contributions and all-time commits. Toggle it from the system tray (left
click or the "Toggle widget" menu item) or from the **Widget** button in the main app.
It reads the last loaded username from local storage, accepts a new one, and refreshes
every 60 seconds.

## Build

Requires Rust (1.88+) and the WebView2 runtime (present on Windows 10/11).

```powershell
cargo install tauri-cli --version "^2"   # once
cargo tauri dev                           # debug window
cargo tauri build                         # NSIS installer + unpacked exe
```

Artifacts land in `target/release/bundle/`.

## In-app updates

The app uses `tauri-plugin-updater` and checks the latest release manifest at
`https://github.com/developer-az/commit-warrior/releases/latest/download/latest.json`.
When a newer signed build exists, the main window shows an update banner; installing
replaces the current NSIS install in place and relaunches.

Build a signed release with the private key outside the repo:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\commit-warrior.key"
cargo tauri build
npm run release:manifest
```

Upload both the installer and `target/release/bundle/latest.json` to the GitHub release.
The CI workflow does this automatically when a `v*` tag is pushed, using the
`TAURI_SIGNING_PRIVATE_KEY` repository secret.

## Environment

- `GITHUB_TOKEN` / `GH_TOKEN` — optional; raises GitHub rate limits.
- `PUBLIC_BASE_URL` — the public host used in generated README markdown
  (default `https://commit-warrior.vercel.app`).

## Tests

```powershell
cargo test
```
