# Commit Warrior — desktop app (Rust + Tauri)

The Windows and macOS apps use a Tauri v2 shell around the same frontend as the website (`public/`).
The difference is the backend: instead of the Node/Express server, `src-tauri/src/` is a Rust
implementation of the GitHub stats API, exposed to the webview as Tauri commands.

## Why this shape

- **One frontend** — `public/index.html`, `app.js`, `styles.css` are shared. `public/bridge.js`
  detects Tauri and calls Rust commands instead of `fetch('/api/...')`.
- **Real Rust backend** — `github.rs` (HTTP + cache + calendar parsing), `signals.rs`
  (rank/streak/insights), and `cards.rs` (SVG cards) are ports of the Node modules.
- **Scales to widgets** — the command layer is the seam extra surfaces talk to; the cache
  and data model live in Rust, not in the webview.

## Desktop pet

Toggle **Desktop pet** from the tray or the widget menu. Choose Sir Commits (the
kitten) or Captain Merge (the puppy) under **Character** in the widget menu. Drag
the pet to move it, or click it to open the widget nearby. It reacts to GitHub
activity.

Both platforms use the renderer and actions in `public/pet3d/`, the bundled Three.js
build in `public/vendor/`, and the catalogue and GLB models in `public/pets/`; rebuild
the models with `node scripts/build-pet-models.mjs` from the repository root. See
[Adding a pet](../docs/adding-a-pet.md) for the recipe and catalogue format.

**macOS** (`src/pet.rs`): nothing is rendered while he is on screen.

- The first time a pet is shown, a hidden page (`pet-bake.html`) renders every action
  into frames in about two seconds and closes. The compressed frames (about 40 MB per
  pet) stay in the cache folder, under a name made from everything that affects them.
- A clip is one Core Animation keyframe animation over a sheet of frames. The app sleeps
  until the clip ends. A walk is the same plus a position animation, two Retina pixels
  per frame, so paws stay planted. The window is widened for the walk and never moved.
- AppKit only sends clicks for pixels he covers, so the cursor is never polled. Do not
  set `ignoresMouseEvents` on his window: that switches the per-pixel check off.
- Settings (on, roaming, pet, username, spot) are in `pet.json` in the app data folder,
  because no page may be open to read local storage. Pages send changes with `pet_sync`.
- `CW_PET=off` starts without him. `CW_PET_HOLD=walk`, `rest`, `sleep` or `show` keeps
  one state going, for measuring or for looking at every action.

**Windows**: a transparent window with a page (`public/pet.html`, `pet.js`) that draws
him live. If 3D is unavailable, it uses the bundled fallback art. `CW_PET=off` disables
startup reveal; `CW_PET_TEST=1` runs a showcase.

## Loading a profile

`github.rs` keeps one record per profile for all windows and the pet. A lookup that
fails is `null`, never 0, and a result with a missing figure never replaces a complete
one: the last complete result stays on screen with its own date (`updating: true`,
`retryInMs`) and is asked for again when GitHub's headers allow it. With no complete
result yet there is no rank. Complete results are saved in `profiles/` in the app data
folder. One load takes 8 searches, because GitHub allows 10 a minute without a token.

## Floating widget

A frameless, always-on-top mini window (`public/widget.html`) shows rank, score, current
streak, today's contributions and all-time commits. Toggle it from the system tray (left
click or the "Toggle widget" menu item) or from the **Widget** button in the main app.
It reads the last loaded username from local storage, accepts a new one, and refreshes
every 60 seconds while visible. On macOS its page is only loaded while the widget is in
use and is let go after three minutes hidden.

### The glass

On macOS the material is AppKit's. Clear adds a light veil in CSS (`--clear-glass`), because
AppKit's clear glass alone is too see-through for text over a busy wallpaper. Elsewhere
the card draws its own material: a tinted translucent background, a hairline edge and a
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

Requires Rust (1.88+), and on Windows the WebView2 runtime (present on Windows 10/11).

```powershell
cargo install tauri-cli --version "^2"   # once
cargo tauri dev                           # debug window
cargo tauri build --config local.json     # NSIS installer + unpacked exe
```

`local.json` holds `{"bundle":{"createUpdaterArtifacts":false}}`; without it the build ends in
an error unless the signing key is set. Artifacts land in `target/release/bundle/`.

## In-app updates

The app uses `tauri-plugin-updater` and checks the latest release manifest at
`https://github.com/developer-az/commit-warrior/releases/latest/download/latest.json`.
When a newer signed build exists, the main window shows an update banner; installing
replaces the current NSIS install in place and relaunches.

An update must be signed with the key that matches `pubkey` in `tauri.conf.json`. A
release without a signed build therefore carries the previous `latest.json` unchanged:
installed apps then see no update. A release without that file gives them an error.
The manifest has no Mac entry, so the Mac app does not update itself.

## Releasing

1. Set the version in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`,
   and write `docs/releases/<version>.md`.
2. On an Apple silicon Mac, build and test the DMG, and copy it to
   `Commit-Warrior-macOS-arm64.dmg`:

   ```bash
   RUSTFLAGS="--remap-path-prefix=$HOME=/build" cargo tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'
   ```

   The flag keeps your home folder's name out of the app.
3. Push `main`, then a `v<version>` tag. `.github/workflows/release.yml` runs all tests on
   Windows, builds the installer, installs and starts it, and attaches
   `Commit-Warrior-Windows-x64-setup.exe` and `latest.json` to a draft release. Any failure
   fails the run. Started by hand, it does the same without a release.
4. Add the DMG to the draft with `gh release upload`, check it and publish it.

With the repository secret `TAURI_SIGNING_PRIVATE_KEY` (and its password) the workflow also
signs the installer and writes a new `latest.json`. The README links to the two file names
above, so they must not change.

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
