/**
 * Activity graph SVG — weekly contribution trend for README embeds.
 * Similar idea to popular "activity graph" README widgets.
 */

const {
  FONT_FAMILY,
  MONTHS,
  escapeXml,
  formatCount,
  getTheme,
  isTrue,
  num,
  textTag,
  frameDefs,
  frameRects,
  brandMark,
  emptyCard,
} = require("./shared");

/**
 * Catmull-Rom → cubic bezier path through points.
 */
function smoothPath(points) {
  if (!points.length) return "";
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y}`;
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderActivityCard(stats, options = {}) {
  const theme = getTheme(options, "professional");
  const hideBorder = isTrue(options.hide_border);
  const name = stats.name || stats.login || "GitHub";
  const login = stats.login ? `@${stats.login}` : "Weekly contributions";
  const series = Array.isArray(stats.viz?.activity) ? stats.viz.activity : [];
  const width = 840;
  const height = 300;

  if (!series.length) {
    return emptyCard({
      id: "cw-activity",
      width,
      height: 150,
      title: `${name}'s Activity`,
      message: "Contribution activity is unavailable for this profile right now.",
      theme,
      hideBorder,
      ariaLabel: `${name}'s Activity`,
    });
  }

  const title = `${name}'s Activity`;
  const counts = series.map((p) => Number(p.count) || 0);
  const total = counts.reduce((sum, v) => sum + v, 0);
  const max = Math.max(1, ...counts);
  const peak = Math.max(...counts);
  const peakIndex = counts.indexOf(peak);
  const activePct = stats.viz?.consistency?.activePct;
  const activeLabel =
    activePct !== null && activePct !== undefined && activePct !== ""
      ? `${activePct}%`
      : "—";

  const padL = 54;
  const padR = 26;
  const chartTop = 86;
  const chartBottom = 262;
  const chartW = width - padL - padR;
  const chartH = chartBottom - chartTop;

  const points = series.map((p, i) => {
    const count = Number(p.count) || 0;
    const x =
      padL + (series.length === 1 ? chartW / 2 : (i / (series.length - 1)) * chartW);
    const y = chartBottom - (count / max) * chartH;
    return { x, y, count, start: p.start };
  });

  const line = smoothPath(points);
  const area = `${line} L ${num(points[points.length - 1].x)} ${chartBottom} L ${num(points[0].x)} ${chartBottom} Z`;

  // Stat chips in header
  const chips = [
    { label: "TOTAL CONTRIBUTIONS", value: formatCount(total), fill: theme.text },
    { label: "PEAK WEEK", value: formatCount(peak), fill: theme.accent2 },
    { label: "ACTIVE DAYS", value: activeLabel, fill: theme.text },
  ].map((c) => ({
    ...c,
    w: Math.max(96, Math.round(c.label.length * 5.5 + 22)),
  }));
  const chipGap = 8;
  const chipsTotal = chips.reduce((s, c) => s + c.w, 0) + chipGap * (chips.length - 1);
  let chipX = width - 20 - chipsTotal;
  const chipY = 12;
  const chipH = 38;
  let chipsSvg = "";
  for (const chip of chips) {
    chipsSvg += `
    <rect x="${num(chipX)}" y="${chipY}" width="${num(chip.w)}" height="${chipH}" rx="10" fill="${theme.surface}" stroke="${theme.border}" stroke-opacity="0.85"/>
    ${textTag(chipX + 12, chipY + 14.5, chip.label, {
      fill: theme.muted,
      size: "8",
      weight: "600",
      spacing: "0.5",
    })}
    ${textTag(chipX + 12, chipY + 31, chip.value, {
      fill: chip.fill,
      size: "13",
      weight: "700",
    })}`;
    chipX += chip.w + chipGap;
  }

  // Horizontal grid + y labels
  let grid = "";
  for (let i = 0; i <= 3; i += 1) {
    const y = chartTop + (chartH * i) / 3;
    const val = Math.round(max * (1 - i / 3));
    grid += `
    <line x1="${padL}" y1="${num(y)}" x2="${width - padR}" y2="${num(y)}" stroke="${theme.grid}" stroke-width="1"/>
    ${textTag(padL - 12, y + 3.5, formatCount(val), {
      anchor: "end",
      fill: theme.muted,
      size: "10",
      weight: "400",
    })}`;
  }

  // Subtle weekly bars
  const spacing = series.length > 1 ? chartW / (series.length - 1) : chartW;
  const barW = Math.max(3, Math.min(8, spacing * 0.38));
  let bars = "";
  for (const p of points) {
    const h = chartBottom - p.y;
    if (h <= 0) continue;
    bars += `<rect x="${num(p.x - barW / 2)}" y="${num(p.y)}" width="${num(barW)}" height="${num(h)}" rx="1.5" fill="${theme.surface2}"/>`;
  }

  // Peak marker + annotation
  const peakPoint = points[peakIndex];
  const peakText = `Peak ${formatCount(peak)}`;
  const pillW = Math.max(48, Math.round(peakText.length * 5.2 + 16));
  const pillH = 18;
  let pillX = peakPoint.x - pillW / 2;
  pillX = Math.max(padL, Math.min(width - padR - pillW, pillX));
  let pillY = peakPoint.y - 30;
  if (pillY < chartTop - 4) pillY = peakPoint.y + 10;
  if (pillY + pillH > chartBottom - 2) {
    pillY = Math.max(chartTop + 2, peakPoint.y - 30);
  }
  const peakSvg = `
    <line x1="${num(peakPoint.x)}" y1="${num(peakPoint.y)}" x2="${num(peakPoint.x)}" y2="${chartBottom}" stroke="${theme.accent2}" stroke-opacity="0.32" stroke-width="1" stroke-dasharray="3 4"/>
    <circle cx="${num(peakPoint.x)}" cy="${num(peakPoint.y)}" r="7" fill="${theme.accent2}" fill-opacity="0.16"/>
    <circle cx="${num(peakPoint.x)}" cy="${num(peakPoint.y)}" r="3.6" fill="${theme.accent2}"/>
    <rect x="${num(pillX)}" y="${num(pillY)}" width="${num(pillW)}" height="${pillH}" rx="6" fill="${theme.surface2}" stroke="${theme.accent2}" stroke-opacity="0.45"/>
    ${textTag(pillX + pillW / 2, pillY + 12.5, peakText, {
      anchor: "middle",
      fill: theme.accent2,
      size: "9",
      weight: "600",
    })}`;

  // Last point marker
  const last = points[points.length - 1];
  const lastSvg = `
    <circle cx="${num(last.x)}" cy="${num(last.y)}" r="7" fill="${theme.icon}" fill-opacity="0.16"/>
    <circle cx="${num(last.x)}" cy="${num(last.y)}" r="3.6" fill="${theme.icon}"/>`;

  // Month labels from week starts, non-overlapping
  const monthLabels = [];
  let lastMonthKey = "";
  for (let i = 0; i < points.length; i += 1) {
    const start = series[i].start;
    if (!start || String(start).length < 7) continue;
    const s = String(start);
    const monthIdx = Number(s.slice(5, 7)) - 1;
    if (!Number.isInteger(monthIdx) || monthIdx < 0 || monthIdx > 11) continue;
    const key = s.slice(0, 7);
    if (key === lastMonthKey) continue;
    lastMonthKey = key;
    const x = Math.max(padL, Math.min(width - padR, points[i].x));
    if (monthLabels.length && x - monthLabels[monthLabels.length - 1].x < 28) {
      monthLabels[monthLabels.length - 1] = { x, label: MONTHS[monthIdx] };
    } else {
      monthLabels.push({ x, label: MONTHS[monthIdx] });
    }
  }
  let xLabels = "";
  for (const label of monthLabels) {
    xLabels += `
    ${textTag(label.x, height - 15, label.label, {
      anchor: "middle",
      fill: theme.muted,
      size: "10",
      weight: "400",
    })}`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(`${name}'s contribution activity`)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(`${name}'s GitHub Activity`)}</title>
  ${frameDefs("cw-activity", theme)}
  <defs>
    <linearGradient id="cw-activity-fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${theme.ring}" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="${theme.ring}" stop-opacity="0.02"/>
    </linearGradient>
  </defs>
  ${frameRects("cw-activity", width, height, hideBorder, theme)}
  ${brandMark(20, 14, theme)}
  ${textTag(54, 32, title, { fill: theme.title, size: "16", weight: "600" })}
  ${textTag(54, 47, login, { fill: theme.muted, size: "10", weight: "400" })}
  ${chipsSvg}
  ${grid}
  ${bars}
  <path d="${area}" fill="url(#cw-activity-fill)"/>
  <path d="${line}" fill="none" stroke="${theme.ring}" stroke-opacity="0.18" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${line}" fill="none" stroke="${theme.ring}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  ${peakSvg}
  ${lastSvg}
  ${xLabels}
</svg>`;
}

module.exports = { renderActivityCard, smoothPath };
