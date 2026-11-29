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

### The glass

The card draws its own material: a tinted translucent background, a hairline edge and a
fine grain, over a window whose background is fully transparent. The window is clipped
with `SetWindowRgn` to the same rounded shape the CSS card draws, so the corners are real
holes rather than dark triangles. Three details are load-bearing:

- `CreateRoundRectRgn` takes the **width and height of the corner ellipse**, not the
  radius. Passing the radius draws a much tighter corner than the CSS card and leaves
  tinted wedges outside it. `apply_widget_region` doubles the value, using the same
  `clamp(24px, 7.2vw, 44px)` curve as `--radius`.
- Windows reattaches non-client chrome when a window is resized, which shows up as a
  caption strip and opaque corners. `resize_widget` re-clips the region each frame and
  `polish_widget` restores the frameless state once the drag settles.
- **The widget is a plain window with a child webview.** Tauri creates a
  `WebviewWindow` with `WS_CAPTION` still set even when `decorations(false)` is passed
  (logged right after `build()`: `style=0x4CB0000 caption=true`; adding
  `maximizable/minimizable/closable(false)` does not change it), and the webview takes
  its first bounds from the client rect. Attaching it inside that window left a permanent
  caption-height strip — 22px — along the top of the card, which only cleared on a
  visible resize and returned on every focus change. Building the window with
  `WindowBuilder`, stripping the caption, and only then calling `add_child` removes the
  offset at the source, so there is no settle, no delay and no focus handler. A child
  webview has explicit bounds and does not follow the window, so `apply_widget_size`
  resizes both together.

The child-webview APIs are behind Tauri's `unstable` feature, which `Cargo.toml` enables.

`window-vibrancy` is still wired up behind `CW_MATERIAL` (`none`, `blur`, `acrylic`,
`mica`), but on current Windows 11 builds all three materials resolve to a flat opaque
sheet behind a transparent, region-clipped window. The widget therefore defaults to
`none` and draws its own glass.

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
- `CW_MATERIAL` — `none` (default) / `blur` / `acrylic` / `mica`; see *The glass* above.
- `CW_WIDGET_QUERY` — extra query string for the widget URL, e.g. `debug=1&menu=1`.
- `CW_WIDGET_OPEN` — `1` shows the widget at launch; a number of milliseconds opens it later, exercising the tray path.
- `CW_NO_BLUR` — skip the native material entirely.

## Tests

```powershell
cargo test
```
