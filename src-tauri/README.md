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

## Sir Commits (floating pet)

A small transparent always-on-top window (`public/pet.html`) perches above the user's
tabs/apps, bottom-right by default. Drag him anywhere; click him and the widget opens
anchored to his position (clamped to his monitor). He reacts to the same stats feed —
jump on new contributions, wave on level-up or a streak at risk, sleep when ignored —
and his cape follows the widget's accent gradient. Click-through outside the sprite is
handled by a 20Hz cursor poll that ignores events over the window margins. The window
must be revealed only after the webview's first paint (`reveal_pet`), and re-stripped
after showing, or WebView2/DWM reattaches an opaque backing and caption frame.
Toggle him from the tray ("Sir Commits") or the widget menu; `CW_PET=off` disables the
startup reveal. `CW_PET_TEST=1` instead runs a showcase loop — every state, speech
phrases, roaming, and the real widget opening beside him — for eyeballing behavior.

His primary look is a generated sprite take: sprite sheets in
`public/pets/sir-commits/` (`idle`, `wave`, `jump`, `sleep`, `carry` — 49 frames
@12fps in one 256px row, animated with CSS `steps()`) that `pet.js` preloads and
swaps by state (`walk` reuses `idle` with a CSS bob and flip; `wait` reuses `wave`).
Sheets replaced animated WebPs after their disposal flags left ghost frames stacked
behind the moving sprite. A missing clip falls back to `idle`, and if no sprite
loads at all the hand-drawn SVG underneath remains — which is also the
`prefers-reduced-motion` presentation. Trade-off: sprite colors are baked in, so the
cape no longer follows the accent pick and the eyes stop following the cursor.
Source clips and the key pose live in `assets/pet-source/sir-commits/` (not shipped);
rebuild with `node scripts/build-pet-sprites.mjs` (ffmpeg chroma-keys the magenta
backdrop). New clips come from `scripts/gen-pet.mjs` / `gen-pet-actions.mjs` via the
Higgsfield API using `HF_CREDENTIALS` in a gitignored `.env.local` — credentials are
build-time only and never ship in the app.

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
  `clamp(28px, 9vw, 52px)` curve as `--radius`, measured from the child webview's
  bounds (the window's own scale factor disagrees with the webview viewport under
  mixed DPI, which produced a visible double arc at each corner).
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
