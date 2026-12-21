/**
 * Credential strip for README embeds — factual thresholds, not trophies.
 */

const {
  FONT_FAMILY,
  escapeXml,
  getTheme,
  isTrue,
  num,
  truncateText,
  textTag,
  frameDefs,
  frameRects,
  brandMark,
  emptyCard,
} = require("./shared");

/**
 * @param {object} stats
 * @param {object} options
 */
function renderMilestonesCard(stats, options = {}) {
  const theme = getTheme(options, "professional");
  const hideBorder = isTrue(options.hide_border);
  const name = stats.name || stats.login || "GitHub";
  const items = (stats.milestones || []).slice(0, 6);
  const width = 495;

  if (!items.length) {
    return emptyCard({
      id: "cw-milestones",
      width,
      height: 130,
      title: "Activity thresholds",
      message: "No qualifying thresholds for this profile yet.",
      theme,
      hideBorder,
      ariaLabel: `${name} activity thresholds`,
    });
  }

  const rows = Math.ceil(items.length / 2);
  const tileH = 34;
  const rowGap = 8;
  const colGap = 10;
  const startY = 52;
  const height = startY + rows * tileH + (rows - 1) * rowGap + 16;
  const tileW = (width - 40 - colGap) / 2;

  let body = "";
  items.forEach((item, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 20 + col * (tileW + colGap);
    const y = startY + row * (tileH + rowGap);
    const label = truncateText(String(item?.label ?? ""), tileW - 51, 11);
    const bx = x + 20;
    const by = y + 17;
    body += `
    <rect x="${num(x)}" y="${num(y)}" width="${num(tileW)}" height="${tileH}" rx="10" fill="${theme.surface}" stroke="${theme.border}" stroke-opacity="0.78"/>
    <rect x="${num(x + 10)}" y="${num(y + 7)}" width="20" height="20" rx="6" fill="${theme.surface2}" stroke="${theme.border}" stroke-opacity="0.8"/>
    <path d="M ${num(bx)} ${num(by - 4.5)} L ${num(bx + 4.5)} ${num(by)} L ${num(bx)} ${num(by + 4.5)} L ${num(bx - 4.5)} ${num(by)} Z" fill="${theme.accent2}"/>
    ${textTag(x + 39, y + 21.5, label, {
      fill: theme.text,
      size: "11",
      weight: "600",
    })}`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${num(height)}" viewBox="0 0 ${width} ${num(height)}" role="img" aria-label="${escapeXml(`${name} activity thresholds`)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(`${name} — activity thresholds`)}</title>
  ${frameDefs("cw-milestones", theme)}
  ${frameRects("cw-milestones", width, height, hideBorder, theme)}
  ${brandMark(20, 14, theme)}
  ${textTag(54, 33, "Activity thresholds", { fill: theme.title, size: "16", weight: "600" })}
  ${body}
</svg>`;
}

module.exports = { renderMilestonesCard };
