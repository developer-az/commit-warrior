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
holes rather than dark triangles. Four details are load-bearing:

- `CreateRoundRectRgn` takes the **width and height of the corner ellipse**, not the
  radius. Passing the radius draws a much tighter corner than the CSS card and leaves
  tinted wedges outside it. `apply_widget_region` doubles the value, using the same
  `clamp(24px, 7.2vw, 44px)` curve as `--radius`.
- Windows reattaches non-client chrome when a window is resized, which shows up as a
  caption strip and opaque corners. `resize_widget` re-clips the region each frame and
  `polish_widget` restores the frameless state once the drag settles.
- WebView2 keeps the surface bounds it was created with, and only recomputes them once
  the window is **visible and settled** — measured at between 400ms and 500ms after
  `show()` on this machine. A resize before that is swallowed. Two more traps: calling
  `set_size(w+1)` and `set_size(w)` back to back is coalesced into no change at all, so
  the second step has to be 40ms later, and doing any of it while the window is hidden
  does nothing. The widget therefore hides the card, shows the window, waits 550ms, does
  a spaced resize and fades the card in — the correction is never visible.
- WebView2 also restores its creation-time surface whenever the window's activation
  changes, so the strip came back on every focus loss. `WindowEvent::Focused` triggers the
  same settle again; the control test with the delay pushed to 5s brings a 22px strip
  straight back.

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
- `CW_REVEAL_DELAY_MS` — override how long the card stays hidden while the surface settles (default 550).
- `CW_NUDGE_PX` — override the resize step used to settle it (default 8).
- `CW_NO_BLUR` — skip the native material entirely.

## Tests

```powershell
cargo test
```
