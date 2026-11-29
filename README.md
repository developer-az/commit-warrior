# Commit Warrior

[![Latest release](https://img.shields.io/github/v/release/developer-az/commit-warrior)](https://github.com/developer-az/commit-warrior/releases/latest)
[![Stars](https://img.shields.io/github/stars/developer-az/commit-warrior)](https://github.com/developer-az/commit-warrior/stargazers)
[![License: ISC](https://img.shields.io/badge/license-ISC-blue.svg)](README.md#license)

**Engineering activity profiles from public GitHub data** — delivery, collaboration, cadence, and stack. Use the website for a review-ready dashboard, embed SVG cards in your README, or run the native Windows app with a floating widget.

🖥️ **[Live demo](https://commit-warrior.vercel.app/?username=developer-az)** · 📦 **[Download the Windows app](https://github.com/developer-az/commit-warrior/releases/latest)** · 🔗 **[README embeds](#readme-embeds-optional)**

## Demo

![Commit Warrior dashboard and floating widget](docs/demo.gif)

<p align="center">
  <img src="docs/demo-dashboard.png" alt="Commit Warrior dashboard" width="700" />
  <img src="docs/demo-widget.png" alt="Commit Warrior floating widget" width="260" />
</p>

The Windows app is built with **Rust + Tauri v2**. It reuses the same frontend as the website but talks to a Rust backend over IPC. A system-tray icon and an always-on-top mini window keep your rank, streak and daily activity one click away.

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

1. Download `Commit Warrior x64 setup.exe` from [Releases](https://github.com/developer-az/commit-warrior/releases/latest).
2. Run the installer (Windows 10/11, WebView2 runtime).
3. Load a profile. Click the **Widget** button or the system-tray icon to toggle the floating mini window.

The widget refreshes every 60 seconds and remembers the last username you loaded.

### Updating

The app checks GitHub Releases at launch and shows an update banner when a newer signed build exists. Click **Install and restart**; the NSIS updater replaces the old version in place and relaunches. There is no uninstall step, and your widget settings and last username are kept.

Updates are signed with the key stored outside the repo. Releases published from CI must set `TAURI_SIGNING_PRIVATE_KEY` in the repository secrets; the workflow at `.github/workflows/release.yml` builds, signs, publishes, and uploads `latest.json` automatically.

### Floating widget

<p align="center">
  <img src="docs/demo-widget.png" alt="Commit Warrior floating widget" width="300" />
</p>

A small Apple-style desktop widget rather than a second app window:

- **Translucent material, not a panel**: a tinted glass card with a hairline edge, a fine grain and fully transparent rounded corners, so whatever is behind it shows through. The window itself is clipped to the same rounded shape, so there is no frame, caption or shadow.
- **Tinted / Clear / Color** appearances, switched from the `•••` menu and remembered between launches.
- **Size slider** in the `•••` menu: 260–720px in 20px ticks with a live readout, plus a free **resize grip** for independent width and height in 10px ticks. Type, padding, corner radius and the heatmap all scale with the card, and under 300px the card switches to short labels and a compact menu so nothing is cut off.
- **Always on top** toggle in the same menu, for keeping it above other windows or letting it sit behind them.
- **Grade and Weighted score** can each be hidden from the menu for a stats-only widget.
- Optional refresh progress indicator for the next 60-second check, toggleable in the menu.
- No logo or persistent form; everything else lives behind the menu.
- One lead grade and score bar, then current streak, today's contributions and all-time commits.
- A 26-week contribution pulse, the same calendar the dashboard uses.
- Click the `@username` (or double-click the card) to change profiles; drag anywhere on the card.
- Close button on hover; the tray icon toggles the widget from anywhere.

<p align="center">
  <img src="docs/widget-tinted.png" alt="Tinted appearance" width="210" />
  <img src="docs/widget-clear.png" alt="Clear glass appearance" width="210" />
  <img src="docs/widget-color.png" alt="Color appearance" width="210" />
</p>

<p align="center">
  <img src="docs/widget-compact.png" alt="Compact size" width="190" />
  <img src="docs/widget-menu.png" alt="Widget appearance and size menu" width="210" />
  <img src="docs/widget-large.png" alt="Large size" width="240" />
</p>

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

![Commit Warrior charts](docs/demo-charts.png)

Each chart answers one question with one series and one data hue:

- **Recent cadence** — today, yesterday, day change and the last 14 days as a straight-line sparkline.
- **Language mix** — share of owned-repo bytes, five languages at most.
- **Weekly rhythm** — contributions by weekday against their average; the busiest day carries the hue.
- **Pull request throughput** — opened, merged and closed, with merge rate stated below.
- **Consistency** — active days over the tracked year, plus average contributions per active day.
- **Last 12 weeks** — weekly contribution trend for the current quarter.
- **Six-month volume** — monthly contributions, current month marked.
- **Career totals** — shipping, collaboration, reach and rhythm in one ledger.

## README embeds (optional)

Defaults favor the **Professional** theme and hide the rank badge.

```md
[![GitHub stats](https://commit-warrior.vercel.app/api/stats?username=YOUR_USERNAME&theme=professional&hide_rank=true)](https://github.com/YOUR_USERNAME)
![Top Languages](https://commit-warrior.vercel.app/api/top-langs?username=YOUR_USERNAME&theme=professional&layout=compact)
![Activity Graph](https://commit-warrior.vercel.app/api/activity?username=YOUR_USERNAME&theme=professional)
```

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/stats?username=` | Stats SVG card |
| `GET /api/top-langs?username=` | Top languages SVG card |
| `GET /api/streak?username=` | Total / current / longest streak SVG |
| `GET /api/graph?username=` | Contribution heatmap SVG |
| `GET /api/activity?username=` | Weekly activity trend SVG |
| `GET /api/milestones?username=` | Milestone badge strip SVG |
| `GET /api/json?username=` | JSON used by the website |
| `GET /api/health` | Health + token status |

Query options: `theme` (professional/default/dark/light/tokyonight/radical/transparent), `show_icons`, `hide_rank`, `hide_border`, `hide`, `layout`, `langs_count`.

## GitHub token (recommended)

Set `GITHUB_TOKEN` in `.env` (classic PAT with public repo access, or fine-grained read on public data) for GraphQL contribution commits and higher rate limits. Without it the server uses public REST; commits, reviews and contributed-to still use all-time public search.

Optional `WARM_USERS=user1,user2` pre-caches profiles at startup so the first request isn't cold. Responses use stale-while-revalidate (fresh 30 min, stale up to 24 h).

## Desktop app (Rust + Tauri)

See [`src-tauri/README.md`](src-tauri/README.md) for architecture and build details.

```bash
npm run desktop:dev     # development window
npm run desktop:build   # NSIS installer + unpacked exe
```

## Development

```bash
npm install
npm test        # Node unit tests (30)
npm start       # http://localhost:3000
cd src-tauri && cargo test   # Rust unit tests (12)
```

## Privacy

- The website only needs a public GitHub username.
- An optional server `GITHUB_TOKEN` stays on the server and is never sent to the browser.
- Responses are cached in memory (~30 minutes) to respect GitHub rate limits.

## License

ISC — built by [Anthony Zhou](https://github.com/developer-az).
