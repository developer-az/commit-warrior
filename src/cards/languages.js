/**
 * Render a top-languages SVG card for README embeds.
 */

const { getTheme, isTrue, num, truncateText, textTag, header, card, emptyCard } = require("./shared");

function normalizeLanguages(stats, options) {
  const all = Array.isArray(stats.topLanguages) ? stats.topLanguages : [];
  const requested = Number(options.langs_count) || 6;
  const count = Math.min(Math.max(0, Math.floor(requested)), all.length);
  return all.slice(0, count).map((lang) => {
    const rawPercent = lang.percent ?? 0;
    const percent = Math.max(0, Math.min(100, Number(rawPercent) || 0));
    return {
      name: String(lang.name ?? "Unknown"),
      color: lang.color || "#8b949e",
      percent,
      rawPercent: String(rawPercent),
    };
  });
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderLanguagesCard(stats, options = {}) {
  const theme = getTheme(options, "default");
  const langs = normalizeLanguages(stats, options);
  const title = "Most Used Languages";
  const width = 420;
  const frame = { id: "cw-langs", width, height: 150, title, theme, hideBorder: isTrue(options.hide_border) };
  if (!langs.length) {
    return emptyCard({ ...frame, message: "No public language data for this profile." });
  }
  let body = header(width, title, `${langs.length} langs`, theme);

  if (options.layout === "compact") {
    // One donut for the split, a plain two-column key for the names.
    const rowH = 46;
    const rows = Math.ceil(langs.length / 2);
    frame.height = Math.max(208, 64 + rows * 48);
    const cy = 52 + (frame.height - 70) / 2;
    const cx = 94;
    const r = 50;
    const length = 2 * Math.PI * r;
    body += `<circle cx="${cx}" cy="${num(cy)}" r="${r}" fill="none" stroke="${theme.track}" stroke-width="12"/>`;
    let offset = 0;
    for (const lang of langs) {
      const part = (lang.percent / 100) * length;
      if (part <= 0) continue;
      const dash = part - Math.min(2, part * 0.15);
      body += `<circle cx="${cx}" cy="${num(cy)}" r="${r}" fill="none" stroke="${lang.color}" stroke-width="12" stroke-dasharray="${num(dash)} ${num(length)}" stroke-dashoffset="${num(-offset)}" transform="rotate(-90 ${cx} ${num(cy)})"/>`;
      offset += part;
    }
    body += textTag(cx, cy + 4, `${Math.round(langs[0].percent)}%`, { fill: theme.text, size: 22, weight: 500, anchor: "middle" });
    body += textTag(cx, cy + 19, truncateText(langs[0].name, 76, 10), { fill: theme.muted, size: 10, anchor: "middle" });

    const startY = cy - (rows * rowH) / 2;
    langs.forEach((lang, i) => {
      const x = 180 + (i % 2) * 114;
      const y = startY + Math.floor(i / 2) * rowH;
      body += `<circle cx="${x + 4}" cy="${num(y + 15)}" r="4" fill="${lang.color}"/>`;
      body += textTag(x + 15, y + 19, truncateText(lang.name, 89, 12), { fill: theme.text, size: 12, weight: 500 });
      body += textTag(x + 15, y + 34, `${lang.rawPercent}%`, { fill: theme.muted, size: 11 });
    });
    return card(frame, body);
  }

  // Normal layout: one bar per language.
  frame.height = 54 + langs.length * 46 + 10;
  const trackW = width - 44;
  langs.forEach((lang, i) => {
    const y = 54 + i * 46;
    const barW = Math.max(lang.percent > 0 ? 6 : 0, (trackW * lang.percent) / 100);
    body += textTag(22, y + 17, truncateText(lang.name, 280, 12.5), { fill: theme.text, size: 12.5, weight: 500 });
    body += textTag(width - 22, y + 17, `${lang.rawPercent}%`, { fill: theme.muted, size: 11.5, anchor: "end" });
    body += `<rect x="22" y="${num(y + 25)}" width="${trackW}" height="6" rx="3" fill="${theme.track}"/>`;
    body += `<rect x="22" y="${num(y + 25)}" width="${num(barW)}" height="6" rx="3" fill="${lang.color}"/>`;
  });
  return card(frame, body);
}

module.exports = { renderLanguagesCard };
