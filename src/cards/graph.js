/**
 * GitHub-style contribution heatmap SVG for README embeds.
 */

const { heatLevel, lastDay } = require("../../public/heat.js");
const { MONTHS, escapeXml, formatCount, getTheme, isTrue, num, truncateText, textTag, header, card, emptyCard } = require("./shared");

function weekday(iso) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 Sun
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderGraphCard(stats, options = {}) {
  const theme = getTheme(options, "default");
  const compact = options.months === "3" || options.months === 3;
  // The image is the same for every reader, so its today is GitHub's (UTC) day.
  const last = lastDay(stats.calendar, stats.recent?.today || new Date().toISOString().slice(0, 10));
  const days = (stats.calendar || []).filter((day) => day.date <= last).sort((a, b) =>
    a.date < b.date ? -1 : 1
  );
  const name = stats.name || stats.login || "GitHub";
  const title = `${name}'s Contribution Graph`;

  const cell = 11;
  const gap = 3;
  const pitch = cell + gap;
  const left = 38;
  const top = 64;
  const weeks = compact ? 13 : 53;
  const width = left + weeks * pitch + 14;
  const height = compact ? 226 : 190;

  const frame = {
    id: "cw-graph", width, height, title, ariaLabel: `${name}'s contribution graph`, theme, hideBorder: isTrue(options.hide_border),
  };
  if (!days.length) {
    return emptyCard({
      ...frame,
      width: compact ? width : 495,
      height: compact ? height : 140,
      title: compact ? "Contribution Graph" : title,
      message: compact ? "Calendar unavailable" : "Contribution calendar is unavailable for this profile right now.",
    });
  }

  // Bucket days into week columns (Sun-start, like GitHub)
  const columns = [];
  let col = [];
  for (const day of days) {
    const wd = weekday(day.date);
    if (wd === 0 && col.length) {
      columns.push(col);
      col = [];
    }
    col.push(day);
  }
  if (col.length) columns.push(col);
  const shown = columns.slice(-weeks);

  // Month labels from first day of columns, non-overlapping
  const monthLabels = [];
  let prevMonthKey = "";
  shown.forEach((week, wi) => {
    const first = week[0];
    const date = first ? String(first.date || "") : "";
    if (date.length < 7) return;
    const key = date.slice(0, 7);
    if (key === prevMonthKey) return;
    prevMonthKey = key;
    const monthIdx = Number(date.slice(5, 7)) - 1;
    if (!Number.isInteger(monthIdx) || monthIdx < 0 || monthIdx > 11) return;
    const x = left + wi * pitch;
    if (monthLabels.length && x - monthLabels[monthLabels.length - 1].x < 26) {
      if (wi > 0) monthLabels[monthLabels.length - 1] = { x, label: MONTHS[monthIdx] };
    } else {
      monthLabels.push({ x, label: MONTHS[monthIdx] });
    }
  });
  let body = "";
  for (const m of monthLabels) {
    body += textTag(Math.min(m.x, width - 30), 56, m.label, { fill: theme.muted, size: 10 });
  }
  ["Sun", "", "Tue", "", "Thu", "", "Sat"].forEach((label, i) => {
    if (label) body += textTag(left - 8, top + i * pitch + 9, label, { fill: theme.muted, size: 9.5, anchor: "end" });
  });

  let windowTotal = 0;
  shown.forEach((week, wi) => {
    for (const day of week) {
      const level = heatLevel(day);
      const count = day.count ?? level;
      windowTotal += Number(day.count) || 0;
      body += `<rect x="${num(left + wi * pitch)}" y="${num(top + weekday(day.date) * pitch)}" width="${cell}" height="${cell}" rx="3" fill="${theme.heat[level]}"><title>${escapeXml(day.date)}: ${escapeXml(String(count))} contributions</title></rect>`;
    }
  });

  // Legend, right-aligned under the grid.
  const right = width - 22;
  const boxes = right - 32 - 4 * 14;
  body += textTag(boxes - 6, 178.5, "Less", { fill: theme.muted, size: 9.5, anchor: "end" });
  theme.heat.forEach((color, i) => {
    body += `<rect x="${num(boxes + i * 14)}" y="169" width="10" height="10" rx="3" fill="${color}"/>`;
  });
  body += textTag(right, 178.5, "More", { fill: theme.muted, size: 9.5, anchor: "end" });

  if (compact) {
    const style = { fill: theme.title, size: 14, weight: 600 };
    body += textTag(20, 24, truncateText(`${name}'s`, width - 40, 14), style) + textTag(20, 40, "Contributions", style);
    body += textTag(right, 206, `${formatCount(windowTotal)} in the last 3 months`, { fill: theme.muted, size: 11, anchor: "end" });
  } else {
    body += header(width, `${name}'s Contributions`, `${formatCount(stats.yearContributions ?? 0)} in the last year`, theme);
  }
  return card(frame, body);
}

module.exports = { renderGraphCard };
