/**
 * Streak SVG card — total contributions, current streak, longest streak.
 */

const {
  FONT_FAMILY,
  escapeXml,
  formatCount,
  formatDateRange,
  getTheme,
  isTrue,
  num,
  fitFontSize,
  truncateText,
  textTag,
  frameDefs,
  frameRects,
  brandMark,
  loginChip,
} = require("./shared");

const ICON_TOTAL =
  '<path fill="currentColor" d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1V1.5h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z"/>';
const ICON_BOLT =
  '<path fill="currentColor" d="M9.2 1 3 9.1h3.6L6.3 15 12.5 6.9H8.9L9.2 1Z"/>';
const ICON_STAR =
  '<path fill="currentColor" d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z"/>';

function iconSvg(path, color, x, y, size = 12) {
  return `<g transform="translate(${num(x)},${num(y)})" style="color:${color}">
    <svg width="${num(size)}" height="${num(size)}" viewBox="0 0 16 16">${path}</svg>
  </g>`;
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderStreakCard(stats, options = {}) {
  const theme = getTheme(options, "default");
  const hideBorder = isTrue(options.hide_border);
  const streak = stats.streak || {};
  const total = stats.yearContributions ?? streak.total ?? 0;
  const current = Math.max(0, Number(streak.currentStreak) || 0);
  const longest = Math.max(0, Number(streak.longestStreak) || 0);
  const name = stats.name || stats.login || "GitHub";
  const width = 495;
  const height = 200;

  const tileY = 52;
  const tileH = 132;
  const padX = 20;
  const gap = 8;
  const tileW = (width - padX * 2 - gap * 2) / 3;

  const totalValue = formatCount(total);
  const currentValue = String(current);
  const longestValue = String(longest);

  const tiles = [
    {
      label: "Total Contributions",
      icon: ICON_TOTAL,
      accent: theme.accent,
      value: totalValue,
      valueFill: theme.text,
      sub: "Last 12 months",
      ring: false,
    },
    {
      label: "Current Streak",
      icon: ICON_BOLT,
      accent: theme.ring,
      value: currentValue,
      valueFill: theme.text,
      sub: formatDateRange(streak.currentStart, streak.currentEnd),
      ring: true,
    },
    {
      label: "Longest Streak",
      icon: ICON_STAR,
      accent: theme.accent2,
      value: longestValue,
      valueFill: theme.accent2,
      sub: formatDateRange(streak.longestStart, streak.longestEnd),
      ring: false,
    },
  ];

  let body = "";
  tiles.forEach((tile, i) => {
    const x = padX + i * (tileW + gap);
    const label = truncateText(tile.label, tileW - 47, 9.2);
    const sub = truncateText(tile.sub, tileW - 12, 9);
    body += `
    <rect x="${num(x)}" y="${tileY}" width="${num(tileW)}" height="${tileH}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-opacity="0.78"/>
    <rect x="${num(x + 11)}" y="${num(tileY + 12)}" width="22" height="22" rx="6" fill="${theme.surface2}" stroke="${theme.border}" stroke-opacity="0.8"/>
    ${iconSvg(tile.icon, tile.accent, x + 16, tileY + 17, 12)}
    ${textTag(x + 39, tileY + 27, label, {
      fill: theme.muted,
      size: "9.2",
      weight: "500",
    })}`;

    if (tile.ring) {
      const cx = x + tileW / 2;
      const cy = tileY + 68;
      const r = 26;
      const circumference = 2 * Math.PI * r;
      const ratio =
        longest > 0 ? Math.min(1, current / longest) : current > 0 ? 1 : 0;
      const dash = ratio * circumference;
      const valueSize = fitFontSize(tile.value, 44, 22, 14);
      body += `
    <circle cx="${num(cx)}" cy="${num(cy)}" r="${r}" fill="none" stroke="${theme.border}" stroke-width="5"/>
    ${
      dash > 0
        ? `<circle cx="${num(cx)}" cy="${num(cy)}" r="${r}" fill="none" stroke="${theme.ring}" stroke-width="5" stroke-dasharray="${num(dash)} ${num(circumference)}" stroke-linecap="round" transform="rotate(-90 ${num(cx)} ${num(cy)})"/>`
        : ""
    }
    ${textTag(cx, cy + valueSize * 0.34, tile.value, {
      anchor: "middle",
      fill: tile.valueFill,
      size: String(valueSize),
      weight: "700",
    })}
    ${textTag(cx, tileY + 116, sub, {
      anchor: "middle",
      fill: theme.muted,
      size: "9",
      weight: "400",
    })}`;
    } else {
      const valueSize = fitFontSize(tile.value, tileW - 24, 29, 15);
      body += `
    ${textTag(x + 12, tileY + 84, tile.value, {
      fill: tile.valueFill,
      size: String(valueSize),
      weight: "700",
    })}
    ${textTag(x + 12, tileY + 116, sub, {
      fill: theme.muted,
      size: "9",
      weight: "400",
    })}`;
    }
  });

  const title = `${name}'s Streak`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(`${name}'s contribution streak`)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(title)}</title>
  ${frameDefs("cw-streak", theme)}
  ${frameRects("cw-streak", width, height, hideBorder, theme)}
  ${brandMark(20, 14, theme)}
  ${textTag(54, 33, title, { fill: theme.title, size: "16", weight: "600" })}
  ${loginChip(width - 20, 16, stats.login, theme)}
  ${body}
</svg>`;
}

module.exports = { renderStreakCard };
