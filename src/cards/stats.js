/**
 * Render a GitHub-style README stats SVG card.
 */

const {
  THEMES, formatValue, getTheme, isTrue, num, fitFontSize, textTag, hairline, ringMeter, header, card, emptyCard,
} = require("./shared");

const ICONS = {
  star: `<path fill="currentColor" d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z"/>`,
  commits: `<path fill="currentColor" d="M11.93 8.5a4.002 4.002 0 0 1-7.86 0H.75a.75.75 0 0 1 0-1.5h3.32a4.002 4.002 0 0 1 7.86 0h3.32a.75.75 0 0 1 0 1.5Zm-1.43-.75a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Z"/>`,
  prs: `<path fill="currentColor" d="M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z"/>`,
  issues: `<path fill="currentColor" d="M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path fill="currentColor" d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z"/>`,
  merged: `<path fill="currentColor" d="M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z"/>`,
  reviews: `<path fill="currentColor" d="M8 2c1.981 0 3.671.992 4.933 2.078 1.27 1.091 2.187 2.345 2.637 3.023a1.62 1.62 0 0 1 0 1.798c-.45.678-1.367 1.932-2.637 3.023C11.67 13.008 9.981 14 8 14c-1.981 0-3.671-.992-4.933-2.078C1.797 10.83.88 9.576.43 8.898a1.62 1.62 0 0 1 0-1.798c.45-.677 1.367-1.931 2.637-3.022C4.33 2.992 6.019 2 8 2ZM1.679 7.932a.12.12 0 0 0 0 .136c.411.622 1.241 1.75 2.366 2.717C5.176 11.758 6.527 12.5 8 12.5c1.473 0 2.825-.742 3.955-1.715 1.124-.967 1.954-2.096 2.366-2.717a.12.12 0 0 0 0-.136c-.412-.621-1.242-1.75-2.366-2.717C10.824 4.242 9.473 3.5 8 3.5c-1.473 0-2.825.742-3.955 1.715-1.124.967-1.954 2.096-2.366 2.717ZM8 10a2 2 0 1 1-.001-3.999A2 2 0 0 1 8 10Z"/>`,
  contribs: `<path fill="currentColor" d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1V1.5h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z"/>`,
  followers: `<path fill="currentColor" d="M2 5.5a3.5 3.5 0 1 1 5.898 2.549 5.508 5.508 0 0 1 3.034 4.084.75.75 0 1 1-1.482.235 4.001 4.001 0 0 0-7.9 0 .75.75 0 0 1-1.482-.236A5.507 5.507 0 0 1 3.102 8.05 3.493 3.493 0 0 1 2 5.5ZM11 4a3.001 3.001 0 0 1 2.22 5.018 5.01 5.01 0 0 1 2.56 3.012.749.749 0 0 1-.885.954.752.752 0 0 1-.549-.514 3.507 3.507 0 0 0-2.522-2.372.75.75 0 0 1-.574-.73v-.352a.75.75 0 0 1 .416-.672A1.5 1.5 0 0 0 11 5.5.75.75 0 0 1 11 4Zm-5.5-.5a2 2 0 1 0-.001 3.999A2 2 0 0 0 5.5 3.5Z"/>`,
};

function iconSvg(name, color, x, y) {
  return `<g transform="translate(${num(x)},${num(y)})" style="color:${color}"><svg width="12" height="12" viewBox="0 0 16 16">${ICONS[name]}</svg></g>`;
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderStatsCard(stats, options = {}) {
  const theme = getTheme(options, "default");
  const showIcons = options.show_icons !== false && options.show_icons !== "false";
  const hideRank = isTrue(options.hide_rank);

  const hide = new Set(
    String(options.hide || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const rows = [
    { key: "stars", label: "Total Stars", value: stats.totalStars, icon: "star" },
    { key: "commits", label: "Total Commits", value: stats.totalCommits, icon: "commits" },
    { key: "prs", label: "Total PRs", value: stats.totalPRs, icon: "prs" },
    { key: "prs_merged", label: "PRs Merged", value: stats.mergedPRs, icon: "merged" },
    { key: "issues", label: "Total Issues", value: stats.totalIssues, icon: "issues" },
    { key: "issues_closed", label: "Issues Closed", value: stats.closedIssues, icon: "issues" },
    { key: "reviews", label: "Code Reviews", value: stats.totalReviews, icon: "reviews" },
    { key: "contribs", label: "Contributed to", value: stats.contributedTo, icon: "contribs" },
    { key: "followers", label: "Followers", value: stats.followers, icon: "followers" },
  ].filter((r) => !hide.has(r.key));

  const defaultKeys = new Set([
    "stars",
    "commits",
    "prs",
    "prs_merged",
    "issues",
    "issues_closed",
    "reviews",
    "contribs",
  ]);
  const extra = new Set(
    String(options.show || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const visible = rows.filter((r) => defaultKeys.has(r.key) || extra.has(r.key));

  const name = stats.name || stats.login || "GitHub";
  const title = `${name}'s GitHub Stats`;
  const width = 420;

  const frame = { id: "cw-stats", width, height: 208, title, theme, hideBorder: isTrue(options.hide_border) };
  if (!visible.length) {
    return emptyCard({ ...frame, message: "No stats to display for this profile yet." });
  }

  const left = 22;
  let body = header(width, title, stats.login ? `@${stats.login}` : "", theme);

  if (hideRank) {
    // Four columns of number over label, split by hairlines.
    const cols = 4;
    const colW = (width - left * 2) / cols;
    const rowH = 72;
    const startY = 54;
    const rowCount = Math.max(2, Math.ceil(visible.length / cols));
    frame.height = startY + rowCount * rowH + 10;
    visible.forEach((row, i) => {
      const col = i % cols;
      const y = startY + Math.floor(i / cols) * rowH;
      const x = left + col * colW + (col ? 12 : 0);
      const value = formatValue(row.value);
      const top = showIcons ? y + 6 : y - 4;
      if (col === 0 && i) body += hairline(left, y, width - left, y, theme);
      if (col) body += hairline(x - 12, y + 12, x - 12, y + rowH - 12, theme);
      if (showIcons) body += iconSvg(row.icon, theme.muted, x, y + 9);
      body += textTag(x, top + 36, value, { fill: theme.text, size: fitFontSize(value, colW - 16, 20, 13), weight: 600 });
      body += textTag(x, top + 52, row.label, { fill: theme.muted, size: 10.5 });
    });
  } else {
    // Two columns of label and value, with the rank ring beside them.
    const colW = 128;
    const gap = 20;
    const rowH = 35.5;
    const startY = 50;
    const rowCount = Math.max(4, Math.ceil(visible.length / 2));
    frame.height = startY + rowCount * rowH + 16;
    visible.forEach((row, i) => {
      const x = left + (i % 2) * (colW + gap);
      const y = startY + Math.floor(i / 2) * rowH;
      const value = formatValue(row.value);
      if (i > 1) body += hairline(x, y, x + colW, y, theme);
      if (showIcons) body += iconSvg(row.icon, theme.muted, x, y + 12);
      body += textTag(x + (showIcons ? 18 : 0), y + 22, row.label, { fill: theme.muted, size: 10.5 });
      body += textTag(x + colW, y + 22.5, value, { fill: theme.text, size: fitFontSize(value, 44, 13, 9.5), weight: 600, anchor: "end" });
    });

    const cx = 352;
    const cy = startY + (rowCount * rowH) / 2 - 8;
    const rank = stats.rank || {};
    const level = String(rank.level || "—");
    const score = Math.max(0, Math.min(100, Number(rank.score) || 0));
    body += ringMeter(cx, cy, 38, score / 100, theme);
    body += textTag(cx, cy + 6, level, { fill: theme.text, size: fitFontSize(level, 52, 27, 16), weight: 500, anchor: "middle" });
    if (rank.level) body += textTag(cx, cy + 21, String(Math.round(score)), { fill: theme.muted, size: 10, anchor: "middle" });
    body += textTag(cx, cy + 62, "Rank", { fill: theme.muted, size: 10.5, anchor: "middle" });
  }

  return card(frame, body);
}

module.exports = { renderStatsCard, THEMES };
