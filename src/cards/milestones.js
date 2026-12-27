/**
 * Credential strip for README embeds — factual thresholds, not trophies.
 */

const { getTheme, isTrue, num, truncateText, textTag, hairline, header, card, emptyCard } = require("./shared");

/**
 * @param {object} stats
 * @param {object} options
 */
function renderMilestonesCard(stats, options = {}) {
  const theme = getTheme(options, "professional");
  const name = stats.name || stats.login || "GitHub";
  const items = (stats.milestones || []).slice(0, 6);
  const width = 495;
  const title = "Activity thresholds";
  const frame = {
    id: "cw-milestones", width, height: 130, title, ariaLabel: `${name} activity thresholds`, theme, hideBorder: isTrue(options.hide_border),
  };
  if (!items.length) {
    return emptyCard({ ...frame, message: "No qualifying thresholds for this profile yet." });
  }

  const rowH = 42;
  const colW = (width - 44 - 26) / 2;
  frame.height = 52 + Math.ceil(items.length / 2) * rowH + 8;
  let body = header(width, title, "", theme);
  items.forEach((item, i) => {
    const x = 22 + (i % 2) * (colW + 26);
    const y = 52 + Math.floor(i / 2) * rowH;
    if (i > 1) body += hairline(x, y, x + colW, y, theme);
    body += `<path d="M${num(x + 1)} ${num(y + 21.5)}l3.6 3.7l7 -8" fill="none" stroke="${theme.ring}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    body += textTag(x + 22, y + 25.5, truncateText(String(item?.label ?? ""), colW - 24, 12.5), { fill: theme.text, size: 12.5, weight: 500 });
  });
  return card(frame, body);
}

module.exports = { renderMilestonesCard };
