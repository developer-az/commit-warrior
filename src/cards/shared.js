/**
 * Shared visual system for README SVG cards. src-tauri/src/cards.rs is its Rust
 * twin: change both, then run `node scripts/update-card-goldens.mjs` and both suites.
 *
 * GitHub shows these as images: no web fonts, no blur. So the look is a calm solid
 * surface, system type, hairlines instead of boxes, and one accent (`ring`).
 */

const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Ubuntu, 'Helvetica Neue', sans-serif";

// heat: an empty day, then three clearly separate strengths (see public/heat.js).
const THEMES = {
  default: {
    title: "#f3f5f7", text: "#f3f5f7", muted: "#a3abb5", bg: "#1d2025", bg2: "#17191d",
    border: "#ffffff26", grid: "#ffffff1a", track: "#ffffff1f", ring: "#4cc968",
    heat: ["#282c32", "#2c7d43", "#43b862", "#97f0aa"],
  },
  dark: {
    title: "#f3f5f7", text: "#f3f5f7", muted: "#a3abb5", bg: "#1b1f27", bg2: "#14171e",
    border: "#ffffff26", grid: "#ffffff1a", track: "#ffffff1f", ring: "#5aa9ff",
    heat: ["#272c35", "#2c7d43", "#43b862", "#97f0aa"],
  },
  radical: {
    title: "#ff5c9e", text: "#a9fef7", muted: "#83bfc0", bg: "#1e1a2f", bg2: "#151322",
    border: "#fe428e55", grid: "#ffffff1a", track: "#ffffff1f", ring: "#fe428e",
    heat: ["#2b2643", "#94296a", "#fe5a9b", "#f8d847"],
  },
  tokyonight: {
    title: "#8fb1fa", text: "#c8d2f7", muted: "#959dc6", bg: "#20222f", bg2: "#1a1b27",
    border: "#70a5fd44", grid: "#ffffff1a", track: "#ffffff1f", ring: "#7aa2f7",
    heat: ["#2b2e42", "#4a66ad", "#7aa2f7", "#d2c1ff"],
  },
  // No surface of its own, so every tone has to read on white and on dark pages.
  transparent: {
    title: "#768390", text: "#768390", muted: "#768390", bg: "#00000000", bg2: "#00000000",
    border: "#00000000", grid: "#8080803d", track: "#80808038", ring: "#2da44e",
    heat: ["#80808029", "#2da44e80", "#2da44ec0", "#2da44e"],
  },
  professional: {
    title: "#eef3f9", text: "#eef3f9", muted: "#9dabbd", bg: "#18222e", bg2: "#111923",
    border: "#ffffff26", grid: "#ffffff1a", track: "#ffffff1f", ring: "#8db9ee",
    heat: ["#243140", "#5c8a67", "#c9aa78", "#f8ebc6"],
  },
  light: {
    title: "#1d1d20", text: "#1d1d20", muted: "#5f6570", bg: "#ffffff", bg2: "#f6f7f9",
    border: "#00000024", grid: "#00000014", track: "#00000014", ring: "#0a6ddb",
    heat: ["#ebedf0", "#79cd8d", "#2b9649", "#0f5427"],
  },
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatNumber(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 10_000) return `${(num / 1_000).toFixed(1)}k`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

function formatCount(n) {
  return new Intl.NumberFormat("en-US").format(Number(n) || 0);
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return formatNumber(num);
}

function formatDateRange(start, end) {
  if (!start || !end) return "—";
  const parts = (iso) => {
    const [y, m, d] = String(iso).split("-");
    const month = Number(m);
    if (!y || !month || !d) return String(iso);
    return { y, m: month, d: Number(d), label: `${MONTHS[month - 1] || "Jan"} ${Number(d)}` };
  };
  const a = parts(start);
  const b = parts(end);
  if (typeof a === "string" || typeof b === "string") return `${start} – ${end}`;
  if (a.y === b.y && a.m === b.m && a.d === b.d) {
    return `${a.label}, ${a.y}`;
  }
  if (a.y === b.y) {
    return `${a.label} – ${b.label}, ${a.y}`;
  }
  return `${a.label}, ${a.y} – ${b.label}, ${b.y}`;
}

function getTheme(options = {}, fallback = "default") {
  return THEMES[options.theme] || THEMES[fallback] || THEMES.default;
}

function isTrue(value) {
  return value === true || value === "true";
}

function num(value) {
  return Math.round(Number(value) * 100) / 100;
}

function fitFontSize(text, maxWidth, baseSize, minSize = 14) {
  const len = Math.max(1, String(text).length);
  const byWidth = maxWidth / (len * 0.6);
  return Math.max(minSize, Math.min(baseSize, Math.round(byWidth * 10) / 10));
}

function truncateText(text, maxWidth, fontSize) {
  const s = String(text);
  const maxChars = Math.max(1, Math.floor(maxWidth / (fontSize * 0.55)));
  if (s.length <= maxChars) return s;
  if (maxChars <= 1) return "…";
  return `${s.slice(0, maxChars - 1)}…`;
}

function textTag(x, y, content, { fill, size, weight = 400, anchor }) {
  const end = anchor ? ` text-anchor="${anchor}"` : "";
  return `<text x="${num(x)}" y="${num(y)}"${end} fill="${fill}" font-size="${num(size)}" font-weight="${weight}">${escapeXml(content)}</text>`;
}

const hairline = (x1, y1, x2, y2, theme) =>
  `<path d="M${num(x1)} ${num(y1)}L${num(x2)} ${num(y2)}" stroke="${theme.grid}"/>`;

/** A ring filled clockwise from the top; `ratio` is 0 to 1. */
function ringMeter(cx, cy, r, ratio, theme) {
  const length = 2 * Math.PI * r;
  const track = `<circle cx="${num(cx)}" cy="${num(cy)}" r="${r}" fill="none" stroke="${theme.track}" stroke-width="6"/>`;
  if (!(ratio > 0)) return track;
  return `${track}<circle cx="${num(cx)}" cy="${num(cy)}" r="${r}" fill="none" stroke="${theme.ring}" stroke-width="6" stroke-dasharray="${num(ratio * length)} ${num(length)}" stroke-linecap="round" transform="rotate(-90 ${num(cx)} ${num(cy)})"/>`;
}

/** Card title on the left, a quiet note (login, count) on the right. */
function header(width, title, note, theme) {
  const noteW = note ? note.length * 6 + 16 : 0;
  const tag = textTag(22, 34, truncateText(title, width - 44 - noteW, 15), {
    fill: theme.title, size: 15, weight: 600,
  });
  return note ? tag + textTag(width - 22, 34, note, { fill: theme.muted, size: 11, anchor: "end" }) : tag;
}

/** The surface every card sits on: soft vertical shade, hairline rim, round corners. */
function card({ id, width, height, title, ariaLabel, theme, hideBorder }, body) {
  const [w, h] = [num(width), num(height)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeXml(ariaLabel || title)}" font-family="${FONT_FAMILY}">
<title>${escapeXml(title)}</title>
<defs><linearGradient id="${id}-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${theme.bg}"/><stop offset="1" stop-color="${theme.bg2}"/></linearGradient></defs>
<rect width="${w}" height="${h}" rx="22" fill="url(#${id}-bg)"/>
<rect x="0.5" y="0.5" width="${num(width - 1)}" height="${num(height - 1)}" rx="21.5" fill="none" stroke="${hideBorder ? "none" : theme.border}" stroke-width="1"/>
${body}
</svg>`;
}

function emptyCard({ message, ...frame }) {
  const { width, height, title, theme } = frame;
  return card(
    frame,
    header(width, title, "", theme) +
      textTag(width / 2, height / 2 + 16, message, { fill: theme.muted, size: 12, anchor: "middle" })
  );
}

module.exports = {
  MONTHS,
  THEMES,
  escapeXml,
  formatCount,
  formatValue,
  formatDateRange,
  getTheme,
  isTrue,
  num,
  fitFontSize,
  truncateText,
  textTag,
  hairline,
  ringMeter,
  header,
  card,
  emptyCard,
};
