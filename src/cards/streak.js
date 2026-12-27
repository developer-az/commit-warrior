/**
 * Streak SVG card — total contributions, current streak, longest streak.
 */

const {
  formatCount, formatDateRange, getTheme, isTrue, fitFontSize, truncateText, textTag, hairline, ringMeter, header, card,
} = require("./shared");

/**
 * @param {object} stats
 * @param {object} options
 */
function renderStreakCard(stats, options = {}) {
  const theme = getTheme(options, "default");
  const streak = stats.streak || {};
  const total = stats.yearContributions ?? streak.total ?? 0;
  const current = Math.max(0, Number(streak.currentStreak) || 0);
  const longest = Math.max(0, Number(streak.longestStreak) || 0);
  const name = stats.name || stats.login || "GitHub";
  const width = 495;
  const title = `${name}'s Streak`;
  const columns = [
    ["Total Contributions", formatCount(total), "Last 12 months"],
    ["Current Streak", String(current), formatDateRange(streak.currentStart, streak.currentEnd)],
    ["Longest Streak", String(longest), formatDateRange(streak.longestStart, streak.longestEnd)],
  ];

  let body = header(width, title, stats.login ? `@${stats.login}` : "", theme);
  const colW = (width - 44) / 3;
  columns.forEach(([label, value, range], i) => {
    const x = 22 + i * colW + (i ? 16 : 0);
    const room = colW - (i ? 20 : 8);
    if (i) body += hairline(x - 16, 62, x - 16, 176, theme);
    body += textTag(x, 74, label, { fill: theme.muted, size: 11.5 });
    if (i === 1) {
      // How close the current streak is to the longest one.
      const cx = x + 32;
      body += ringMeter(cx, 118, 29, longest > 0 ? Math.min(1, current / longest) : 0, theme);
      const size = fitFontSize(value, 44, 22, 14);
      body += textTag(cx, 118 + size * 0.35, value, { fill: theme.text, size, weight: 600, anchor: "middle" });
    } else {
      body += textTag(x, 130, value, { fill: theme.text, size: fitFontSize(value, room, 34, 15), weight: 500 });
    }
    const size = range.length > 23 ? 9 : 10.5;
    body += textTag(x, 172, truncateText(range, room + 4, size), { fill: theme.muted, size });
  });

  return card(
    { id: "cw-streak", width, height: 200, title, ariaLabel: `${name}'s contribution streak`, theme, hideBorder: isTrue(options.hide_border) },
    body
  );
}

module.exports = { renderStreakCard };
