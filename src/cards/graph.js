/**
 * GitHub-style contribution heatmap SVG for README embeds.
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

const LEVEL_COLORS = {
  default: ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"],
  dark: ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"],
  light: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
  tokyonight: ["#1a1b27", "#283655", "#3d59a1", "#7aa2f7", "#bb9af7"],
  radical: ["#141321", "#4a1942", "#9b1d6a", "#fe428e", "#f8d847"],
  professional: ["#1e2633", "#3d4a3a", "#6b8f71", "#c4a574", "#e8d5a3"],
};

function weekday(iso) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 Sun
}

/**
 * @param {object} stats
 * @param {object} options
 */
function renderGraphCard(stats, options = {}) {
  const theme = getTheme(options, "default");
  const hideBorder = isTrue(options.hide_border);
  const palette = LEVEL_COLORS[options.theme] || LEVEL_COLORS.default;
  const days = [...(stats.calendar || [])].sort((a, b) =>
    a.date < b.date ? -1 : 1
  );
  const name = stats.name || stats.login || "GitHub";
  const total = stats.yearContributions ?? 0;

  if (!days.length) {
    return emptyCard({
      id: "cw-graph",
      width: 495,
      height: 140,
      title: `${name}'s Contribution Graph`,
      message: "Contribution calendar is unavailable for this profile right now.",
      theme,
      hideBorder,
      ariaLabel: `${name}'s Contribution Graph`,
    });
  }

  const cell = 11;
  const gap = 3;
  const pitch = cell + gap;
  const left = 38;
  const top = 64;
  const weeks = 53;
  const width = left + weeks * pitch + 14;
  const height = 190;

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
  const monthSvg = monthLabels
    .map((m) => {
      const x = Math.min(m.x, width - 28);
      return textTag(x, 55, m.label, {
        fill: theme.muted,
        size: "9.5",
        weight: "500",
      });
    })
    .join("\n  ");

  let cells = "";
  shown.forEach((week, wi) => {
    week.forEach((day) => {
      const row = weekday(day.date);
      const level = Math.max(0, Math.min(4, Number(day.level) || 0));
      const x = left + wi * pitch;
      const y = top + row * pitch;
      const count = day.count ?? level;
      cells += `<rect x="${num(x)}" y="${num(y)}" width="${cell}" height="${cell}" rx="2.5" fill="${palette[level]}">
        <title>${escapeXml(day.date)}: ${escapeXml(String(count))} contributions</title>
      </rect>\n  `;
    });
  });

  const weekdayLabels = ["Sun", "", "Tue", "", "Thu", "", "Sat"]
    .map((lab, i) =>
      lab
        ? textTag(left - 10, top + i * pitch + 8.5, lab, {
            anchor: "end",
            fill: theme.muted,
            size: "9",
            weight: "400",
          })
        : ""
    )
    .filter(Boolean)
    .join("");

  const legendY = 169;
  const legendBox = 10;
  const legendStep = 13;
  const moreX = width - 20;
  const boxesEnd = moreX - 34;
  const boxesStart = boxesEnd - (5 * legendBox + 4 * (legendStep - legendBox));
  const lessX = boxesStart - 8;
  const legend = [0, 1, 2, 3, 4]
    .map((lvl, i) => {
      const x = boxesStart + i * legendStep;
      return `<rect x="${num(x)}" y="${legendY}" width="${legendBox}" height="${legendBox}" rx="2.5" fill="${palette[lvl]}"/>`;
    })
    .join("");

  const headerTitle = `${name}'s Contributions`;
  const chipText = `${formatCount(total)} in the last year`;
  const chipW = Math.max(46, Math.round(chipText.length * 5.4 + 20));
  const chipX = width - 20 - chipW;
  const title = `${name}'s Contribution Graph`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(`${name}'s contribution graph`)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(title)}</title>
  ${frameDefs("cw-graph", theme)}
  ${frameRects("cw-graph", width, height, hideBorder, theme)}
  ${brandMark(20, 12, theme)}
  ${textTag(54, 31, headerTitle, { fill: theme.title, size: "16", weight: "600" })}
  <rect x="${num(chipX)}" y="12" width="${chipW}" height="26" rx="13" fill="${theme.surface}" stroke="${theme.border}"/>
  ${textTag(chipX + chipW / 2, 29, chipText, {
    anchor: "middle",
    fill: theme.muted,
    size: "9.5",
    weight: "500",
  })}
  ${monthSvg}
  ${weekdayLabels}
  ${cells}
  ${textTag(lessX, 177, "Less", {
    anchor: "end",
    fill: theme.muted,
    size: "9",
    weight: "400",
  })}
  ${legend}
  ${textTag(moreX, 177, "More", {
    anchor: "end",
    fill: theme.muted,
    size: "9",
    weight: "400",
  })}
</svg>`;
}

module.exports = { renderGraphCard };
