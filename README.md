# Commit Warrior

[![Latest release](https://img.shields.io/github/v/release/developer-az/commit-warrior)](https://github.com/developer-az/commit-warrior/releases/latest)
[![Stars](https://img.shields.io/github/stars/developer-az/commit-warrior)](https://github.com/developer-az/commit-warrior/stargazers)
[![License: ISC](https://img.shields.io/badge/license-ISC-blue.svg)](README.md#license)

**Engineering activity profiles from public GitHub data** — delivery, collaboration, cadence and stack. Use the website for a review-ready dashboard, embed SVG cards in your README, or run the native Windows app with a floating widget and a desktop pet.

🖥️ **[Live demo](https://commit-warrior.vercel.app/?username=developer-az)** · 📦 **[Download for Windows](https://github.com/developer-az/commit-warrior/releases/latest)** · 🔗 **[README embeds](#readme-embeds)**

## Demo

<p align="center">
  <img src="docs/demo.gif" alt="Sir Commits scrambles up a window's face and patrols along its top edge" width="640" />
</p>

<p align="center">
  <img src="docs/demo-dashboard.png" alt="Commit Warrior dashboard" width="820" />
</p>

## What it is

| | |
| --- | --- |
| **Website** | Search any public GitHub username and get a dashboard: rank and weighted score, six headline metrics, delivery and collaboration signals, work-pattern charts, and embeddable cards. |
| **README embeds** | SVG cards served from the same host, themeable and cache-friendly, for a profile README. |
| **Windows app** | The same frontend in a [Tauri v2](https://tauri.app) shell with a Rust backend over IPC: a tray icon, an always-on-top glass widget and **Sir Commits**, a desktop pet. |

## The Windows app

<p align="center">
  <img src="docs/demo-widget.png" alt="Commit Warrior floating widget" width="280" />
</p>

A tray app rather than a second window. The tray menu holds **Toggle widget**, **Sir Commits**, **Show Commit Warrior** and **Quit**; closing the main window leaves the app running in the tray, and **Show Commit Warrior** brings it back.

The app checks GitHub Releases at launch and offers a one-click update. Builds are signed, the installer replaces the previous version in place, and your widget settings and last username are kept.

### Floating widget

A small desktop widget: a translucent card with a hairline edge and fine grain, clipped to the same rounded corners as the window, so there is no frame, caption or native shadow.

- **Grade and weighted score** lead, followed by current streak, today's contributions and all-time commits, then a 26-week contribution pulse.
- **Ring on the border**: the 60-second refresh cycle is drawn along the card edge, so freshness reads at a glance. Toggle it off from the menu.
- **Two finishes** (Tinted, Clear) and **six accents** plus a custom colour, all remembered between launches.
- **Sizes**: mini 220×260, compact 340×360, standard 380×380, large 440×460, plus a 200–720 slider and a free resize grip. Type, padding, radius and the heatmap scale with the card; at mini the labels shorten and the heatmap drops weeks rather than shrinking its cells.
- **Settings** live behind the `•••` menu: grade, weighted score, refresh indicator, always-on-top, and the pet toggles.
- **Interaction**: click `@username` or double-click the card to change profiles, drag anywhere on the card to move it, and use the close button to hide it.

<p align="center">
  <img src="docs/widget-mini.png" alt="Widget at mini size" width="215" />
  <img src="docs/widget-large.png" alt="Widget at large size" width="290" />
  <img src="docs/widget-clear.png" alt="Clear finish with the Grape accent" width="245" />
</p>

<p align="center">
  <img src="docs/widget-menu.png" alt="Widget settings: finish, accent, size and toggles" width="262" />
</p>

### Sir Commits, the desktop pet

<p align="center">
  <img src="docs/pet.png" alt="Sir Commits with a speech bubble" width="220" />
</p>

A plumed knight-cat who lives above your windows. He is drawn from generated sprite sheets and animated frame by frame.

- **Roams**: walks along the top edge of the windows on his screen, drops to the shelf below at an edge, and lands on the taskbar floor when nothing is underneath.
- **Talks** in a cartoon speech bubble when your numbers move: a new rank, commits added today, a streak about to break.
- **Sleeps** when unattended: he settles onto the shelf under his feet, dozes off, and stays asleep until you click or drag him. Hovering and data refreshes leave him alone.
- **Click** opens the widget anchored next to him; **drag** carries him anywhere; **right-click** opens the widget too.
- Toggle the pet from the widget menu or the tray; roaming is its own toggle in the widget menu.

## Quick start

### Website

```bash
npm install
cp .env.example .env   # optional: GITHUB_TOKEN for fuller stats and higher rate limits
npm start
# → http://localhost:3000
```

Or use the hosted version at [commit-warrior.vercel.app](https://commit-warrior.vercel.app) — no setup needed.

### Windows app

1. Download `Commit.Warrior_*_x64-setup.exe` from [Releases](https://github.com/developer-az/commit-warrior/releases/latest) (Windows 10/11 with the WebView2 runtime).
2. Run the installer and load a profile.
3. The widget is one tray click away; **Sir Commits** can be enabled from the widget menu or the tray.

### Building from source

```bash
npm install
npm run desktop:dev     # development window
npm run desktop:build   # NSIS installer + unpacked exe
```

Releases are produced by `.github/workflows/release.yml` on a `v*` tag. Signing needs `TAURI_SIGNING_PRIVATE_KEY` (and its password) in the repository secrets; without them the workflow only warns and skips. The updater manifest points at `releases/latest/download/latest.json`, so every published build must carry it.

## What the stats include

| Metric | Meaning |
| --- | --- |
| Total Stars | Stars across owned (non-fork) repositories |
| Total Commits | **All-time**. With a token: GraphQL contribution commits across every contribution year. Without: GitHub commit search (`author:USER`) for indexed public commits |
| Total PRs / PRs Merged | Pull requests authored / merged |
| Total Issues / Issues Closed | Issues authored / closed |
| Code Reviews | PRs you reviewed (`reviewed-by:USER`, all-time) |
| Contributed to | Distinct repos you don't own with public commits, authored issues/PRs, or comments |
| Top Languages | Language mix across owned repos |
| Rank | Weighted score (S → C) from commits, PRs, issues, reviews, stars and followers |
| Current / longest streak | Consecutive contribution days from GitHub's calendar |
| Contribution graph | Last-year heatmap |
| Activity graph | Weekly contribution trend for the last year |

Rank is `weighted / 6.5 × 100`: commits ×1, PRs ×1.5, issues ×1, reviews ×0.5, **stars ×2**, followers ×0.5. Grades follow the visible score (S ≥ 90, A+ ≥ 85, A ≥ 80, A− ≥ 75, B+ ≥ 70, B ≥ 65, B− ≥ 60, C+ ≥ 50, C below 50).

## Visualizations

<p align="center">
  <img src="docs/demo-charts.png" alt="Commit Warrior work-pattern charts" width="860" />
</p>

Each chart answers one question with one series and one data hue:

- **Recent cadence** — today, yesterday, day change and the last 14 days as a straight-line sparkline.
- **Language mix** — share of owned-repo bytes, five languages at most.
- **Weekly rhythm** — contributions by weekday against their average; the busiest day carries the hue.
- **Pull request throughput** — opened, merged and closed, with merge rate stated below.
- **Consistency** — active days over the tracked year, plus average contributions per active day.
- **Last 12 weeks** — weekly contribution trend for the current quarter.
- **Six-month volume** — monthly contributions, current month marked.
- **Career totals** — shipping, collaboration, reach and rhythm in one ledger.

## README embeds

Defaults favor the **Professional** theme and hide the rank badge. The stats and languages cards are designed to sit side by side at 420 px, with the activity graph full width below.

```html
<p align="center">
  <a href="https://github.com/YOUR_USERNAME"><img src="https://commit-warrior.vercel.app/api/stats?username=YOUR_USERNAME&theme=professional&show_icons=true&hide_rank=true" width="420" alt="YOUR_USERNAME's GitHub stats" /></a>
  <img src="https://commit-warrior.vercel.app/api/top-langs?username=YOUR_USERNAME&theme=professional&layout=compact" width="420" alt="Top Languages" />
</p>

<p align="center">
  <img src="https://commit-warrior.vercel.app/api/activity?username=YOUR_USERNAME&theme=professional" width="840" alt="Activity Graph" />
</p>
```

Other cards — streak (495×200), contribution graph (794×190) and milestones — share the same themes and query options.

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/stats?username=` | Stats SVG card |
| `GET /api/top-langs?username=` | Top languages SVG card |
| `GET /api/streak?username=` | Total / current / longest streak SVG |
| `GET /api/graph?username=` | Contribution heatmap SVG |
| `GET /api/activity?username=` | Weekly activity trend SVG |
| `GET /api/milestones?username=` | Milestone badge strip SVG |
| `GET /api/json?username=` | JSON used by the website and the desktop app |
| `GET /api/health` | Health + token status |

Query options: `theme` (professional/default/dark/light/tokyonight/radical/transparent), `show_icons`, `hide_rank`, `hide_border`, `hide`, `layout`, `langs_count`.

SVG responses are served as `image/svg+xml` with `Cache-Control: public, max-age=1800`.

## GitHub token (recommended)

Set `GITHUB_TOKEN` in `.env` (classic PAT with public repo access, or fine-grained read on public data) for GraphQL contribution commits and higher rate limits. Without it the server uses public REST; commits, reviews and contributed-to still use all-time public search.

Optional `WARM_USERS=user1,user2` pre-caches profiles at startup so the first request isn't cold. Responses use stale-while-revalidate (fresh 30 min, stale up to 24 h).

## Development

```bash
npm install
npm test                      # Node unit tests (45)
npm start                     # http://localhost:3000
cd src-tauri && cargo test    # Rust unit tests (15)
```

Layout:

- `server.js` — Express app: static site and the `/api/*` routes.
- `src/` — GitHub data fetching, rank math, streak/insight helpers and the SVG card renderers.
- `public/` — the website, the widget and the pet (`widget.html`, `pet.html` and the matching scripts).
- `src-tauri/` — the desktop shell: windows, tray, IPC commands and the updater. See [`src-tauri/README.md`](src-tauri/README.md) for architecture and build details.

## Privacy

- The website only needs a public GitHub username.
- An optional server `GITHUB_TOKEN` stays on the server and is never sent to the browser.
- Responses are cached in memory (~30 minutes) to respect GitHub rate limits.

## License

ISC — built by [Anthony Zhou](https://github.com/developer-az).
