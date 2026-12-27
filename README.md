<p align="center">
  <img src="assets/icon/app-icon.svg" alt="" width="112" />
</p>

<h1 align="center">Commit Warrior</h1>

<p align="center">
  Your public GitHub activity as one clear profile: on the web, in your README,<br />
  and on your desktop with a small widget and a pet.
</p>

<p align="center">
  <a href="https://github.com/developer-az/commit-warrior/releases/latest/download/Commit-Warrior-macOS-arm64.dmg"><img src="docs/download-macos.svg" alt="Download for macOS, Apple silicon" width="248" /></a>
  &nbsp;
  <a href="https://github.com/developer-az/commit-warrior/releases/latest/download/Commit-Warrior-Windows-x64-setup.exe"><img src="docs/download-windows.svg" alt="Download for Windows" width="248" /></a>
</p>

<p align="center">
  <a href="https://commit-warrior.vercel.app/?username=developer-az">Try it in the browser</a> ·
  <a href="#readme-cards">README cards</a> ·
  <a href="https://github.com/developer-az/commit-warrior/releases/latest">What's new</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/demo-dashboard.png" />
    <img src="docs/demo-dashboard-light.png" alt="A profile in Commit Warrior: rank, commits, streak, stars, reviews and the contribution heatmap" width="860" />
  </picture>
</p>

Type a GitHub username and see what was shipped, how much was reviewed, how steady the work is and which languages it uses. There is no account to create. The rank follows a [formula you can read](#what-the-numbers-mean).

## Desktop app

The app adds a widget and a pet to the same profile page. It lives in the menu bar on a Mac and in the tray on Windows, and keeps running there when you close the window.

### Widget

<p align="center">
  <img src="docs/widgets.png" alt="The widget in its tinted, clear and full color finishes" width="860" />
</p>

Your rank, streak, today's contributions and the last 26 weeks, on a card you can drag anywhere and size from 200 to 720 points. The `•••` menu has the finish, six accents or your own colour, and what the card shows. The picture shows the Mac style in tinted, clear and full color; on your desktop, macOS supplies the glass, and the card follows light and dark mode.

The Windows widget has the same figures in its own dark style, with the tinted and clear finishes:

<p align="center">
  <img src="docs/widget-windows.png" alt="The widget on Windows" width="280" />
</p>

### Pets

<p align="center">
  <img src="docs/pet.png" alt="Sir Commits, a ginger and white kitten, and Captain Merge, a cream puppy" width="750" />
</p>

Sir Commits is a kitten and Captain Merge is a puppy. They walk along the tops of your windows, nap, and speak up when your rank rises, new contributions arrive or a streak is about to end. Click one to open the widget, or drag it somewhere else. You can turn off the pet, or only its walks, in the widget menu. [Adding a pet](docs/adding-a-pet.md) takes one model file and one manifest entry.

### Install on a Mac

You need a Mac with Apple silicon and macOS 12 or later. There is no Intel version.

The app is **not notarized by Apple**, so macOS blocks it the first time:

1. Open the DMG and drag Commit Warrior to Applications.
2. Open the app. macOS says it could not verify it. Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down to **Security** and click **Open Anyway**.
4. Confirm in the message that follows. macOS may ask for your password.

You do this once after each download. The app does not ask for Screen Recording or Accessibility access. It does not update itself on a Mac; download the new version here.

### Install on Windows

You need 64-bit Windows 10 or 11. Run the installer; it replaces an older version and keeps your settings. The installer has no publisher certificate, so SmartScreen may warn you: choose **More info**, then **Run anyway**.

### What it uses

Measured with version 3.0.0 on an Apple M5 Pro with macOS 27.3.1, main window closed, over one minute each:

| | CPU, of one core | Memory |
| --- | --- | --- |
| Menu bar only | under 0.1% | 137 MB |
| With the pet | 0.2% | 233 MB |
| With the pet and the widget | 1.0% | 325 MB |

These figures cover the app and its web helpers. macOS also does some work of its own to draw a moving pet, about 5% of one core in the same test. The pet stops when the screen is locked or asleep, and does not walk in Low Power Mode. The Windows version draws the pet live and has not been measured.

## README cards

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/embeds-dark.png" />
    <img src="docs/embeds-light.png" alt="Stats, languages, activity and contribution cards" width="860" />
  </picture>
</p>

Load your profile on the [website](https://commit-warrior.vercel.app) and copy the cards you like, or start from this:

```html
<p align="center">
  <a href="https://github.com/YOUR_USERNAME"><img src="https://commit-warrior.vercel.app/api/stats?username=YOUR_USERNAME&theme=professional&show_icons=true&hide_rank=true" width="420" alt="YOUR_USERNAME's GitHub stats" /></a>
  <img src="https://commit-warrior.vercel.app/api/top-langs?username=YOUR_USERNAME&theme=professional&layout=compact" width="420" alt="Top Languages" />
</p>

<p align="center">
  <img src="https://commit-warrior.vercel.app/api/activity?username=YOUR_USERNAME&theme=professional" width="840" alt="Activity Graph" />
</p>
```

The README picker offers both contribution graphs: the default 12-month graph (794×190) and a compact 3-month graph (234×226). The activity trend comes in the same two spans: 12 months (840×300) and 3 months (420×208). The streak (495×200) and milestone cards share the same themes.

### Card addresses

| Endpoint | Description |
| --- | --- |
| `GET /api/stats?username=` | Stats SVG card |
| `GET /api/top-langs?username=` | Top languages SVG card |
| `GET /api/streak?username=` | Total / current / longest streak SVG |
| `GET /api/graph?username=` | Contribution heatmap SVG (12 months by default; add `&months=3` for 13 weeks) |
| `GET /api/activity?username=` | Weekly activity trend SVG (12 months by default; add `&months=3` for the last 13 weeks) |
| `GET /api/milestones?username=` | Milestone badge strip SVG |
| `GET /api/json?username=` | JSON used by the website and the desktop app |
| `GET /api/health` | Health + token status |

The contribution heatmap uses the same fixed steps everywhere (none, 1 to 3, 4 to 9, 10 or more a day), so one huge day never fades the ordinary ones.

Query options: `theme` (professional/default/dark/light/tokyonight/radical/transparent), `show_icons`, `hide_rank`, `hide_border`, `hide`, `layout`, `langs_count`, `months=3` (contribution and activity graphs).

SVG responses are served as `image/svg+xml` with `Cache-Control: public, max-age=1800`.

## What the numbers mean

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

If GitHub refuses a request, the app and the website keep the last complete result and its date. A missing figure is shown as "—", never as 0, and there is no rank until all its inputs are known.

<details>
<summary>The charts</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/demo-charts.png" />
    <img src="docs/demo-charts-light.png" alt="Language mix, weekly rhythm, pull requests, consistency and volume" width="760" />
  </picture>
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

</details>

## Run it yourself

```bash
npm install
cp .env.example .env   # optional: GITHUB_TOKEN
npm start              # http://localhost:3000
npm test
```

Set `GITHUB_TOKEN` in `.env` (classic PAT with public repo access, or fine-grained read on public data) for GraphQL contribution commits and higher rate limits. Without it the server uses public REST; commits, reviews and contributed-to still use all-time public search.

Optional `WARM_USERS=user1,user2` pre-caches profiles at startup so the first request isn't cold. Responses use stale-while-revalidate (fresh 30 min, stale up to 24 h).

The desktop app needs Rust and the Tauri CLI (`cargo install tauri-cli --version "^2"`):

```bash
npm run desktop:dev
npm run desktop:build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

The second command makes a DMG on a Mac and an installer on Windows. [`src-tauri/README.md`](src-tauri/README.md) explains how the app is built and released.

- `server.js` — Express app: static site and the `/api/*` routes.
- `src/` — GitHub data fetching, rank math, streak/insight helpers and the SVG card renderers.
- `public/` — the website, the widget and the pets (`widget.html`, `pet.html`, `pet3d/`, `pets/`).
- `scripts/build-icons.mjs` — rebuilds every icon file from the SVGs in `assets/icon/` and `public/favicon.svg`.
- `scripts/update-card-goldens.mjs` — run after changing a card; the Node and Rust renderers are both tested against its files.
- `src-tauri/` — the desktop shell: windows, tray, IPC commands and the updater. See [`src-tauri/README.md`](src-tauri/README.md) for architecture and build details.

## Privacy

- Only public GitHub data is used, looked up by username.
- The desktop app talks to GitHub directly and keeps the last result on your computer.
- A server's `GITHUB_TOKEN` stays on the server and never reaches the browser.

## License

ISC. Built by [Anthony Zhou](https://github.com/developer-az).
