/**
 * Shared visual system for README SVG cards.
 * Pure SVG, Camo-safe tokens and helpers.
 */

const FONT_FAMILY = "'Segoe UI', Ubuntu, -apple-system, sans-serif";

const THEMES = {
  default: {
    title: "#3fb950",
    text: "#e6edf3",
    icon: "#3fb950",
    bg: "#0d1117",
    bg2: "#090d13",
    surface: "#161b22",
    surface2: "#1c2430",
    border: "#30363d",
    grid: "#212832",
    ring: "#2ea043",
    accent: "#58a6ff",
    accent2: "#d29922",
    muted: "#8b949e",
    glow: "0.10",
  },
  dark: {
    title: "#58a6ff",
    text: "#e6edf3",
    icon: "#58a6ff",
    bg: "#0d1117",
    bg2: "#080c12",
    surface: "#141b24",
    surface2: "#1a2431",
    border: "#30363d",
    grid: "#202a36",
    ring: "#1f6feb",
    accent: "#58a6ff",
    accent2: "#bc8cff",
    muted: "#8b949e",
    glow: "0.10",
  },
  radical: {
    title: "#fe428e",
    text: "#a9fef7",
    icon: "#f8d847",
    bg: "#141321",
    bg2: "#0e0d18",
    surface: "#1c192c",
    surface2: "#25203a",
    border: "#fe428e55",
    grid: "#3a2a44",
    ring: "#fe428e",
    accent: "#fe428e",
    accent2: "#f8d847",
    muted: "#a9fef799",
    glow: "0.12",
  },
  tokyonight: {
    title: "#7aa2f7",
    text: "#c0caf5",
    icon: "#bb9af7",
    bg: "#1a1b27",
    bg2: "#14151f",
    surface: "#202233",
    surface2: "#282b40",
    border: "#70a5fd44",
    grid: "#2f3348",
    ring: "#7aa2f7",
    accent: "#7aa2f7",
    accent2: "#bb9af7",
    muted: "#8991b8",
    glow: "0.12",
  },
  transparent: {
    title: "#3fb950",
    text: "#e6edf3",
    icon: "#3fb950",
    bg: "#00000000",
    bg2: "#00000000",
    surface: "#ffffff0d",
    surface2: "#ffffff14",
    border: "#00000000",
    grid: "#ffffff1a",
    ring: "#2ea043",
    accent: "#58a6ff",
    accent2: "#d29922",
    muted: "#8b949e",
    glow: "0",
  },
  professional: {
    title: "#9bc0ec",
    text: "#e8eef6",
    icon: "#7fa9dd",
    bg: "#0e151f",
    bg2: "#0a1018",
    surface: "#16212e",
    surface2: "#1c2a3a",
    border: "#29394d",
    grid: "#223042",
    ring: "#7fa9dd",
    accent: "#9bc0ec",
    accent2: "#d4b27a",
    muted: "#8a99ad",
    glow: "0.14",
  },
  light: {
    title: "#0969da",
    text: "#1f2328",
    icon: "#1a7f37",
    bg: "#ffffff",
    bg2: "#f5f7fa",
    surface: "#f6f8fa",
    surface2: "#edf1f6",
    border: "#d0d7de",
    grid: "#e1e7ee",
    ring: "#0969da",
    accent: "#0969da",
    accent2: "#9a6700",
    muted: "#656d76",
    glow: "0.05",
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

function textTag(x, y, content, opts = {}) {
  const attrs = [
    `x="${num(x)}"`,
    `y="${num(y)}"`,
    opts.anchor ? `text-anchor="${opts.anchor}"` : "",
    opts.fill ? `fill="${opts.fill}"` : "",
    opts.size != null ? `font-size="${opts.size}"` : "",
    opts.weight != null ? `font-weight="${opts.weight}"` : "",
    opts.spacing != null ? `letter-spacing="${opts.spacing}"` : "",
    opts.opacity != null
      ? `${opts.fillOpacity ? "fill-opacity" : "stroke-opacity"}="${opts.opacity}"`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `<text ${attrs}>${escapeXml(content)}</text>`;
}

function frameDefs(id, theme) {
  return `<defs>
    <linearGradient id="${id}-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${theme.bg}"/>
      <stop offset="100%" stop-color="${theme.bg2 || theme.bg}"/>
    </linearGradient>
    <radialGradient id="${id}-glow" cx="18%" cy="0%" r="85%">
      <stop offset="0%" stop-color="${theme.accent}" stop-opacity="${theme.glow ?? "0.1"}"/>
      <stop offset="100%" stop-color="${theme.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>`;
}

function frameRects(id, width, height, hideBorder, theme) {
  const border = hideBorder ? "none" : theme.border;
  return `<rect x="0.5" y="0.5" width="${num(width - 1)}" height="${num(height - 1)}" rx="14" fill="url(#${id}-bg)"/>
  <rect x="1" y="1" width="${num(width - 2)}" height="${num(height - 2)}" rx="13" fill="url(#${id}-glow)"/>
  <rect x="0.5" y="0.5" width="${num(width - 1)}" height="${num(height - 1)}" rx="14" fill="none" stroke="${border}" stroke-width="1"/>
  <rect x="18" y="1" width="${num(Math.max(0, width - 36))}" height="1" fill="#ffffff" fill-opacity="0.08"/>`;
}

function brandMark(x, y, theme, size = 26) {
  const c = size / 2;
  return `<g transform="translate(${num(x)},${num(y)})">
    <rect x="0.5" y="0.5" width="${num(size - 1)}" height="${num(size - 1)}" rx="${num(size * 0.28)}" fill="${theme.surface}" stroke="${theme.border}"/>
    <line x1="${num(size * 0.22)}" y1="${num(c)}" x2="${num(size * 0.78)}" y2="${num(c)}" stroke="${theme.accent}" stroke-opacity="0.55" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="${num(c)}" cy="${num(c)}" r="${num(size * 0.17)}" fill="${theme.icon}"/>
    <circle cx="${num(c)}" cy="${num(c)}" r="${num(size * 0.06)}" fill="${theme.surface}"/>
  </g>`;
}

function loginChip(rightX, y, login, theme) {
  if (!login) return "";
  const label = `@${login}`;
  const w = Math.max(44, Math.round(label.length * 5.4 + 18));
  const h = 22;
  const x = rightX - w;
  return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="11" fill="${theme.surface}" stroke="${theme.border}"/>
    ${textTag(x + w / 2, y + 14.8, label, {
      anchor: "middle",
      fill: theme.muted,
      size: "9.5",
      weight: "500",
    })}`;
}

function pillChip(x, y, w, h, label, theme, valueFill) {
  return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(h / 2)}" fill="${theme.surface}" stroke="${theme.border}"/>
    ${textTag(x + w / 2, y + h / 2 + 3.4, label, {
      anchor: "middle",
      fill: valueFill || theme.muted,
      size: "9.5",
      weight: "500",
    })}`;
}

function emptyCard({
  id,
  width,
  height,
  title,
  message,
  theme,
  hideBorder,
  ariaLabel,
}) {
  const contentY = 52;
  const contentH = height - contentY - 16;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img" aria-label="${escapeXml(ariaLabel || title)}" font-family="${FONT_FAMILY}">
  <title>${escapeXml(title)}</title>
  ${frameDefs(id, theme)}
  ${frameRects(id, width, height, hideBorder, theme)}
  ${brandMark(20, 14, theme)}
  ${textTag(54, 33, title, { fill: theme.title, size: "16", weight: "600" })}
  <rect x="20" y="${num(contentY)}" width="${num(width - 40)}" height="${num(contentH)}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-opacity="0.7"/>
  ${textTag(width / 2, contentY + contentH / 2 + 4, message, {
    anchor: "middle",
    fill: theme.muted,
    size: "11.5",
    weight: "400",
  })}
</svg>`;
}

module.exports = {
  FONT_FAMILY,
  MONTHS,
  THEMES,
  escapeXml,
  formatNumber,
  formatCount,
  formatValue,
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
  pillChip,
  emptyCard,
};
