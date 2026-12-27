/**
 * Activity graph SVG — weekly contribution trend for README embeds.
 * Similar idea to popular "activity graph" README widgets.
 */

const {
  MONTHS, formatCount, getTheme, isTrue, num, truncateText, textTag, hairline, header, card, emptyCard,
} = require("./shared");

/**
 * Catmull-Rom → cubic bezier path through points.
 */
function smoothPath(points) {
  if (!points.length) return "";
  if (points.length === 1) {
    return `M ${num(points[0].x)} ${num(points[0].y)}`;
  }
  let d = `M ${num(points[0].x)} ${num(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${num(cp1x)} ${num(cp1y)}, ${num(cp2x)} ${num(cp2y)}, ${num(p2.x)} ${num(p2.y)}`;
  }
  return d;
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderActivityCard(stats, options = {}) {
  const theme = getTheme(options, "professional");
  const name = stats.name || stats.login || "GitHub";
  // months=3, as on the contribution graph: the last 13 weeks on a half-width card.
  const compact = options.months === "3" || options.months === 3;
  const all = Array.isArray(stats.viz?.activity) ? stats.viz.activity : [];
  const series = compact ? all.slice(-13) : all;
  const width = compact ? 420 : 840;
  const height = compact ? 208 : 300;
  const title = `${name}'s Activity`;
  const frame = {
    id: "cw-activity", width, height, title, ariaLabel: `${name}'s contribution activity`, theme, hideBorder: isTrue(options.hide_border),
  };
  if (!series.length) {
    return emptyCard({
      ...frame,
      height: compact ? height : 150,
      message: compact ? "Activity unavailable" : "Contribution activity is unavailable for this profile right now.",
    });
  }

  const counts = series.map((p) => Number(p.count) || 0);
  const total = counts.reduce((sum, v) => sum + v, 0);
  const peak = Math.max(...counts);
  const max = Math.max(1, peak);
  const activePct = stats.viz?.consistency?.activePct;
  const hasPct = activePct !== null && activePct !== undefined && activePct !== "";

  let body = "";
  if (compact) {
    body += header(width, title, `${formatCount(total)} in the last 3 months`, theme);
  } else {
    body += textTag(22, 36, truncateText(title, 440, 17), { fill: theme.title, size: 17, weight: 600 });
    body += textTag(22, 54, stats.login ? `@${stats.login}` : "Weekly contributions", { fill: theme.muted, size: 11.5 });
    [
      ["Active days", hasPct ? `${activePct}%` : "—"],
      ["Peak week", formatCount(peak)],
      ["Contributions", formatCount(total)],
    ].forEach(([label, value], i) => {
      const x = width - 26 - i * 100;
      body += textTag(x, 36, value, { fill: theme.text, size: 17, weight: 600, anchor: "end" });
      body += textTag(x, 54, label, { fill: theme.muted, size: 11, anchor: "end" });
    });
  }

  const padL = 54;
  const padR = 26;
  const chartTop = compact ? 72 : 90;
  const chartBottom = compact ? 166 : 258;
  const chartW = width - padL - padR;
  const chartH = chartBottom - chartTop;
  const points = counts.map((count, i) => ({
    x: padL + (series.length === 1 ? chartW / 2 : (i / (series.length - 1)) * chartW),
    y: chartBottom - (count / max) * chartH,
  }));

  for (let i = 0; i <= 3; i += 1) {
    const y = chartTop + (chartH * i) / 3;
    body += hairline(padL, y, width - padR, y, theme);
    body += textTag(padL - 12, y + 3.5, formatCount(Math.round(max * (1 - i / 3))), { fill: theme.muted, size: 10.5, anchor: "end" });
  }

  const line = smoothPath(points);
  const last = points[points.length - 1];
  const peakPoint = points[counts.indexOf(peak)];
  body += `<defs><linearGradient id="cw-activity-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${theme.ring}" stop-opacity="0.3"/><stop offset="1" stop-color="${theme.ring}" stop-opacity="0"/></linearGradient></defs>`;
  body += `<path d="${line} L ${num(last.x)} ${chartBottom} L ${num(points[0].x)} ${chartBottom} Z" fill="url(#cw-activity-fill)"/>`;
  body += `<path d="${line}" fill="none" stroke="${theme.ring}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  for (const p of [peakPoint, last]) {
    body += `<circle cx="${num(p.x)}" cy="${num(p.y)}" r="4" fill="${theme.ring}"/>`;
  }
  body += textTag(Math.max(padL + 30, Math.min(width - padR - 30, peakPoint.x)), peakPoint.y - 11, `Peak ${formatCount(peak)}`, {
    fill: theme.text, size: 11, weight: 600, anchor: "middle",
  });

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
  for (const label of monthLabels) {
    body += textTag(label.x, height - 18, label.label, { fill: theme.muted, size: 10.5, anchor: "middle" });
  }
  return card(frame, body);
}

module.exports = { renderActivityCard, smoothPath };
