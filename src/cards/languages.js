/**
 * Render a top-languages SVG card for README embeds.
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
  const layout = options.layout || "normal";
  const hideBorder = isTrue(options.hide_border);
  const langs = normalizeLanguages(stats, options);
  const title = "Most Used Languages";
  const width = 420;

  if (!langs.length) {
    return emptyCard({
      id: "cw-langs",
      width,
      height: 150,
      title,
      message: "No public language data for this profile.",
      theme,
      hideBorder,
      ariaLabel: title,
    });
  }

  const chipLabel = `${langs.length} langs`;
  const chipW = Math.max(44, Math.round(chipLabel.length * 5.4 + 18));
  const header = `${brandMark(20, 14, theme)}
  ${textTag(54, 33, title, { fill: theme.title, size: "16", weight: "600" })}
  <rect x="${num(width - 20 - chipW)}" y="16" width="${chipW}" height="22" rx="11" fill="${theme.surface}" stroke="${theme.border}"/>
  ${textTag(width - 20 - chipW / 2, 30.8, chipLabel, {
    anchor: "middle",
    fill: theme.muted,
    size: "9.5",
    weight: "500",
  })}`;

  const top = langs[0];

  if (layout === "compact") {
    const rows = Math.ceil(langs.length / 2);
    const tileH = 38;
    const rowGap = 10;
    const totalH = rows * tileH + (rows - 1) * rowGap;
    const height = Math.max(208, 74 + totalH);
    const availH = height - 74;
    const startY = 54 + (availH - totalH) / 2;
    const cx = 100;
    const cy = 54 + availH / 2;
    const r = 48;
    const strokeW = 15;
    const circumference = 2 * Math.PI * r;

    let segments = `<circle cx="${cx}" cy="${num(cy)}" r="${r}" fill="none" stroke="${theme.surface2}" stroke-width="${strokeW}"/>`;
    let offset = 0;
    for (const lang of langs) {
      const segLen = (lang.percent / 100) * circumference;
      if (segLen <= 0) continue;
      const gap = Math.min(1.5, segLen * 0.15);
      const dash = Math.max(0, segLen - gap);
      segments += `
      <circle cx="${cx}" cy="${num(cy)}" r="${r}" fill="none" stroke="${lang.color}" stroke-width="${strokeW}" stroke-dasharray="${num(dash)} ${num(circumference)}" stroke-dashoffset="${num(-offset)}" transform="rotate(-90 ${cx} ${num(cy)})"/>`;
      offset += segLen;
    }

    const centerPct = `${Math.round(top.percent)}%`;
    const centerName = truncateText(top.name, 72, 9);
    const donut = `${segments}
    ${textTag(cx, cy + 2, centerPct, {
      anchor: "middle",
      fill: theme.accent2,
      size: "21",
      weight: "700",
    })}
    ${textTag(cx, cy + 17, centerName, {
      anchor: "middle",
      fill: theme.muted,
      size: "9",
      weight: "500",
    })}`;

    const left = 178;
    const right = 400;
    const colGap = 8;
    const tileW = (right - left - colGap) / 2;
    const trackW = tileW - 10 - 9 - 28 - 5;
    let legend = "";

    langs.forEach((lang, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = left + col * (tileW + colGap);
      const y = startY + row * (tileH + rowGap);
      const isTop = i === 0;
      const name = truncateText(lang.name, tileW - 29, 10);
      const barW = Math.max(lang.percent > 0 ? 2 : 0, (trackW * lang.percent) / 100);
      legend += `
      <rect x="${num(x)}" y="${num(y)}" width="${num(tileW)}" height="${tileH}" rx="9" fill="${theme.surface}" stroke="${isTop ? theme.accent2 : theme.border}" stroke-opacity="${isTop ? "0.55" : "0.7"}"/>
      <circle cx="${num(x + 11)}" cy="${num(y + 13)}" r="3.5" fill="${lang.color}"/>
      ${textTag(x + 20, y + 16.5, name, {
        fill: theme.text,
        size: "10",
        weight: "600",
      })}
      <rect x="${num(x + 10)}" y="${num(y + 22)}" width="${num(trackW)}" height="4" rx="2" fill="${theme.border}" fill-opacity="0.65"/>
      <rect x="${num(x + 10)}" y="${num(y + 22)}" width="${num(barW)}" height="4" rx="2" fill="${lang.color}"/>
      ${textTag(x + tileW - 9, y + 27.2, `${lang.rawPercent}%`, {
        anchor: "end",
        fill: isTop ? theme.accent2 : theme.muted,
        size: "8.5",
        weight: "500",
      })}`;
    });

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${num(height)}" viewBox="0 0 ${width} ${num(height)}" role="img" aria-label="${escapeXml(title)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(title)}</title>
  ${frameDefs("cw-langs", theme)}
  ${frameRects("cw-langs", width, height, hideBorder, theme)}
  ${header}
  ${donut}
  ${legend}
</svg>`;
  }

  // Normal layout with richer horizontal bars
  const tileH = 38;
  const gap = 8;
  const startY = 54;
  const height = startY + langs.length * tileH + (langs.length - 1) * gap + 18;
  const tileX = 20;
  const tileW = 380;
  const trackX = 47;
  const trackW = 339;
  let body = "";

  langs.forEach((lang, i) => {
    const y = startY + i * (tileH + gap);
    const isTop = i === 0;
    const name = truncateText(lang.name, 280, 12);
    const barW = Math.max(lang.percent > 0 ? 3 : 0, (trackW * lang.percent) / 100);
    body += `
      <rect x="${tileX}" y="${num(y)}" width="${tileW}" height="${tileH}" rx="10" fill="${theme.surface}" stroke="${isTop ? theme.accent2 : theme.border}" stroke-opacity="${isTop ? "0.5" : "0.7"}"/>
      <circle cx="34" cy="${num(y + 13)}" r="4.5" fill="${lang.color}"/>
      ${textTag(trackX, y + 17, name, {
        fill: theme.text,
        size: "12",
        weight: "600",
      })}
      ${textTag(386, y + 17, `${lang.rawPercent}%`, {
        anchor: "end",
        fill: isTop ? theme.accent2 : theme.muted,
        size: "11",
        weight: "500",
      })}
      <rect x="${trackX}" y="${num(y + 24)}" width="${trackW}" height="5" rx="2.5" fill="${theme.border}" fill-opacity="0.65"/>
      <rect x="${trackX}" y="${num(y + 24)}" width="${num(barW)}" height="5" rx="2.5" fill="${lang.color}"/>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${num(height)}" viewBox="0 0 ${width} ${num(height)}" role="img" aria-label="${escapeXml(title)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(title)}</title>
  ${frameDefs("cw-langs", theme)}
  ${frameRects("cw-langs", width, height, hideBorder, theme)}
  ${header}
  ${body}
</svg>`;
}

module.exports = { renderLanguagesCard };
