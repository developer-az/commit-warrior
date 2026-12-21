//! SVG card renderers — Rust port of src/cards/*.js.

use chrono::{Datelike, NaiveDate};
use serde_json::Value;

const FONT_FAMILY: &str = "'Segoe UI', Ubuntu, -apple-system, sans-serif";
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

#[derive(Clone, Copy)]
struct Theme {
    title: &'static str,
    text: &'static str,
    icon: &'static str,
    bg: &'static str,
    bg2: &'static str,
    surface: &'static str,
    surface2: &'static str,
    border: &'static str,
    grid: &'static str,
    ring: &'static str,
    accent: &'static str,
    accent2: &'static str,
    muted: &'static str,
    glow: &'static str,
}

const DEFAULT: Theme = Theme {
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
};
const DARK: Theme = Theme {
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
};
const RADICAL: Theme = Theme {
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
};
const TOKYO: Theme = Theme {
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
};
const TRANSPARENT: Theme = Theme {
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
};
const PROFESSIONAL: Theme = Theme {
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
};
const LIGHT: Theme = Theme {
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
};

fn theme(options: &Value) -> Theme {
    match str_opt(options, "theme") {
        "default" => DEFAULT,
        "dark" => DARK,
        "radical" => RADICAL,
        "tokyonight" => TOKYO,
        "transparent" => TRANSPARENT,
        "professional" => PROFESSIONAL,
        "light" => LIGHT,
        _ => DEFAULT,
    }
}

fn fallback_theme(options: &Value) -> Theme {
    if options.get("theme").is_some() {
        theme(options)
    } else {
        PROFESSIONAL
    }
}

fn str_opt<'a>(options: &'a Value, key: &str) -> &'a str {
    options.get(key).and_then(Value::as_str).unwrap_or("")
}

fn bool_opt(options: &Value, key: &str) -> bool {
    match options.get(key) {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s == "true",
        _ => false,
    }
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn s_of(value: Option<&Value>) -> String {
    value
        .map(|v| match v {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            Value::Bool(b) => b.to_string(),
            _ => String::new(),
        })
        .unwrap_or_default()
}

fn n_of(value: Option<&Value>) -> f64 {
    match value {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.parse::<f64>().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn u_of(value: Option<&Value>) -> u64 {
    n_of(value).max(0.0) as u64
}

fn count_separated(value: u64) -> String {
    let digits = value.to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn compact_number(value: f64) -> String {
    if value >= 1_000_000.0 {
        format!("{:.1}M", value / 1_000_000.0)
    } else if value >= 10_000.0 {
        format!("{:.1}k", value / 1_000.0)
    } else if value >= 1_000.0 {
        format!("{:.1}k", value / 1_000.0)
    } else {
        format!("{}", value)
    }
}

fn format_value(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => "—".to_string(),
        Some(Value::String(s)) if s.is_empty() => "—".to_string(),
        Some(v) => compact_number(n_of(Some(v))),
    }
}

fn num(v: f64) -> String {
    let r = (v * 100.0).round() / 100.0;
    if (r - r.round()).abs() < 0.0001 {
        format!("{}", r.round() as i64)
    } else {
        let s = format!("{:.2}", r);
        s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

fn fit_font_size(text: &str, max_width: f64, base: f64, min: f64) -> f64 {
    let len = text.chars().count().max(1) as f64;
    let by_width = max_width / (len * 0.6);
    let rounded = (by_width * 10.0).round() / 10.0;
    rounded.min(base).max(min)
}

fn truncate_text(text: &str, max_width: f64, font_size: f64) -> String {
    let max_chars = ((max_width / (font_size * 0.55)).floor() as usize).max(1);
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= max_chars {
        return text.to_string();
    }
    if max_chars <= 1 {
        return "…".to_string();
    }
    let mut out: String = chars[..max_chars - 1].iter().collect();
    out.push('…');
    out
}

fn text_full(
    x: f64,
    y: f64,
    content: &str,
    fill: &str,
    size: &str,
    weight: &str,
    anchor: Option<&str>,
    spacing: Option<&str>,
) -> String {
    let mut attrs = format!("x=\"{}\" y=\"{}\"", num(x), num(y));
    if let Some(a) = anchor {
        attrs.push_str(&format!(" text-anchor=\"{}\"", a));
    }
    attrs.push_str(&format!(
        " fill=\"{}\" font-size=\"{}\" font-weight=\"{}\"",
        fill, size, weight
    ));
    if let Some(sp) = spacing {
        attrs.push_str(&format!(" letter-spacing=\"{}\"", sp));
    }
    format!("<text {}>{}</text>", attrs, escape(content))
}

fn text_tag(x: f64, y: f64, content: &str, fill: &str, size: &str, weight: &str) -> String {
    text_full(x, y, content, fill, size, weight, None, None)
}

fn text_anchor(
    x: f64,
    y: f64,
    content: &str,
    fill: &str,
    size: &str,
    weight: &str,
    anchor: &str,
) -> String {
    text_full(x, y, content, fill, size, weight, Some(anchor), None)
}

fn frame_defs(id: &str, t: Theme) -> String {
    format!(
        "<defs>\n    <linearGradient id=\"{}-bg\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">\n      <stop offset=\"0%\" stop-color=\"{}\"/>\n      <stop offset=\"100%\" stop-color=\"{}\"/>\n    </linearGradient>\n    <radialGradient id=\"{}-glow\" cx=\"18%\" cy=\"0%\" r=\"85%\">\n      <stop offset=\"0%\" stop-color=\"{}\" stop-opacity=\"{}\"/>\n      <stop offset=\"100%\" stop-color=\"{}\" stop-opacity=\"0\"/>\n    </radialGradient>\n  </defs>",
        id, t.bg, t.bg2, id, t.accent, t.glow, t.accent
    )
}

fn frame_rects(id: &str, width: f64, height: f64, hide_border: bool, t: Theme) -> String {
    let border = if hide_border { "none" } else { t.border };
    format!(
        "<rect x=\"0.5\" y=\"0.5\" width=\"{}\" height=\"{}\" rx=\"14\" fill=\"url(#{}-bg)\"/>\n  <rect x=\"1\" y=\"1\" width=\"{}\" height=\"{}\" rx=\"13\" fill=\"url(#{}-glow)\"/>\n  <rect x=\"0.5\" y=\"0.5\" width=\"{}\" height=\"{}\" rx=\"14\" fill=\"none\" stroke=\"{}\" stroke-width=\"1\"/>\n  <rect x=\"18\" y=\"1\" width=\"{}\" height=\"1\" fill=\"#ffffff\" fill-opacity=\"0.08\"/>",
        num(width - 1.0),
        num(height - 1.0),
        id,
        num(width - 2.0),
        num(height - 2.0),
        id,
        num(width - 1.0),
        num(height - 1.0),
        border,
        num((width - 36.0).max(0.0))
    )
}

fn brand_mark(x: f64, y: f64, t: Theme, size: f64) -> String {
    let c = size / 2.0;
    format!(
        "<g transform=\"translate({},{})\">\n    <rect x=\"0.5\" y=\"0.5\" width=\"{}\" height=\"{}\" rx=\"{}\" fill=\"{}\" stroke=\"{}\"/>\n    <line x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\" stroke=\"{}\" stroke-opacity=\"0.55\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>\n    <circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"{}\"/>\n    <circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"{}\"/>\n  </g>",
        num(x),
        num(y),
        num(size - 1.0),
        num(size - 1.0),
        num(size * 0.28),
        t.surface,
        t.border,
        num(size * 0.22),
        num(c),
        num(size * 0.78),
        num(c),
        t.accent,
        num(c),
        num(c),
        num(size * 0.17),
        t.icon,
        num(c),
        num(c),
        num(size * 0.06),
        t.surface
    )
}

fn login_chip(right_x: f64, y: f64, login: &str, t: Theme) -> String {
    if login.is_empty() {
        return String::new();
    }
    let label = format!("@{}", login);
    let w = ((label.chars().count() as f64 * 5.4 + 18.0).round()).max(44.0);
    let h = 22.0;
    let x = right_x - w;
    format!(
        "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"11\" fill=\"{}\" stroke=\"{}\"/>\n    {}",
        num(x),
        num(y),
        num(w),
        num(h),
        t.surface,
        t.border,
        text_anchor(x + w / 2.0, y + 14.8, &label, t.muted, "9.5", "500", "middle")
    )
}

fn name_of(stats: &Value) -> &str {
    stats
        .get("name")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            stats
                .get("login")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
        })
        .unwrap_or("GitHub")
}

fn login_of(stats: &Value) -> &str {
    stats.get("login").and_then(Value::as_str).unwrap_or("")
}

fn empty_card(
    id: &str,
    width: f64,
    height: f64,
    title: &str,
    message: &str,
    t: Theme,
    hide_border: bool,
    aria: &str,
) -> String {
    let content_y = 52.0;
    let content_h = height - content_y - 16.0;
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n  <rect x=\"20\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"12\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.7\"/>\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(aria),
        FONT_FAMILY,
        escape(title),
        frame_defs(id, t),
        frame_rects(id, width, height, hide_border, t),
        brand_mark(20.0, 14.0, t, 26.0),
        text_tag(54.0, 33.0, title, t.title, "16", "600"),
        num(content_y),
        num(width - 40.0),
        num(content_h),
        t.surface,
        t.border,
        text_anchor(
            width / 2.0,
            content_y + content_h / 2.0 + 4.0,
            message,
            t.muted,
            "11.5",
            "400",
            "middle"
        )
    )
}

const ICON_STAR: &str = "<path fill=\"currentColor\" d=\"M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z\"/>";
const ICON_COMMITS: &str = "<path fill=\"currentColor\" d=\"M1.643 3.143 .75.75V0h.5v.75l.9 2.393A5.002 5.002 0 0 1 10.5 6.5a5 5 0 0 1-9.5 2.143A.75.75 0 0 1 2 8.5a3.5 3.5 0 1 0 5.5-2.857A.75.75 0 0 1 8 5.25 5.002 5.002 0 0 1 1.643 3.143Z\"/><path fill=\"currentColor\" d=\"M7.5 1.75a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-.75v8.5a.75.75 0 0 1-1.5 0V2.5h-.75a.75.75 0 0 1-.75-.75Z\"/>";
const ICON_PRS: &str = "<path fill=\"currentColor\" d=\"M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z\"/>";
const ICON_ISSUES: &str = "<path fill=\"currentColor\" d=\"M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm9-3a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM6.92 6.085a.75.75 0 0 1 .904.37l.001.002.002.004.007.016.026.058c.02.044.049.105.084.183a4.46 4.46 0 0 0 .268.538c.202.356.47.762.756 1.07.285.307.557.508.704.586A.75.75 0 0 1 9 9.25v.753a.75.75 0 0 1-1.5 0V9.15a3.66 3.66 0 0 1-.45-.372 5.08 5.08 0 0 1-.677-.95 5.3 5.3 0 0 1-.318-.652l-.025-.056-.008-.017-.002-.004v-.002A.75.75 0 0 1 6.92 6.085Z\"/>";
const ICON_MERGED: &str = "<path fill=\"currentColor\" d=\"M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.75 5.75 0 0 1 4 3.75v-.955a2.25 2.25 0 1 1 1.5 0V5.154ZM4.25 13a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-9.25a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5.078 15.25a.75.75 0 0 1 .75-.75h5.844a.75.75 0 0 1 0 1.5H5.828a.75.75 0 0 1-.75-.75Z\"/>";
const ICON_REVIEWS: &str = "<path fill=\"currentColor\" d=\"M1.679 7.932c.172-.174.4-.338.68-.486.55-.288 1.305-.493 2.141-.493s1.59.205 2.141.493c.28.148.508.312.68.487.163.166.276.338.276.568 0 .23-.113.402-.276.568-.172.174-.4.338-.68.486-.55.288-1.305.493-2.141.493s-1.59-.205-2.141-.493a2.8 2.8 0 0 1-.68-.487C1.516 8.902 1.4 8.73 1.4 8.5c0-.23.116-.402.279-.568ZM8 9.5a1 1 0 1 0 0-2 1 1 0 1 0 0 2Z\"/><path fill=\"currentColor\" d=\"M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z\"/>";
const ICON_CONTRIBS: &str = "<path fill=\"currentColor\" d=\"M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1V1.5h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z\"/>";
const ICON_FOLLOWERS: &str = "<path fill=\"currentColor\" d=\"M2 5.5a3.5 3.5 0 1 1 5.898 2.549 5.508 5.508 0 0 1 3.034 4.084.75.75 0 1 1-1.482.235 4.001 4.001 0 0 0-7.9 0 .75.75 0 0 1-1.482-.236A5.507 5.507 0 0 1 3.102 8.05 3.493 3.493 0 0 1 2 5.5ZM11 4a3.001 3.001 0 0 1 2.22 5.018 5.01 5.01 0 0 1 2.56 3.012.749.749 0 0 1-.885.954.752.752 0 0 1-.549-.514 3.507 3.507 0 0 0-2.522-2.372.75.75 0 0 1-.574-.73v-.352a.75.75 0 0 1 .416-.672A1.5 1.5 0 0 0 11 5.5.75.75 0 0 1 11 4Zm-5.5-.5a2 2 0 1 0-.001 3.999A2 2 0 0 0 5.5 3.5Z\"/>";
const ICON_BOLT: &str = "<path fill=\"currentColor\" d=\"M9.2 1 3 9.1h3.6L6.3 15 12.5 6.9H8.9L9.2 1Z\"/>";

fn icon_path_svg(path: &str, color: &str, x: f64, y: f64, size: f64) -> String {
    format!(
        "<g transform=\"translate({},{})\" style=\"color:{}\">\n    <svg width=\"{}\" height=\"{}\" viewBox=\"0 0 16 16\">{}</svg>\n  </g>",
        num(x),
        num(y),
        color,
        num(size),
        num(size),
        path
    )
}

fn stat_icon(name: &str, color: &str, x: f64, y: f64, size: f64) -> String {
    let path = match name {
        "commits" => ICON_COMMITS,
        "prs" => ICON_PRS,
        "issues" | "issues_closed" => ICON_ISSUES,
        "merged" => ICON_MERGED,
        "reviews" => ICON_REVIEWS,
        "contribs" => ICON_CONTRIBS,
        "followers" => ICON_FOLLOWERS,
        _ => ICON_STAR,
    };
    icon_path_svg(path, color, x, y, size)
}

pub fn render_stats(stats: &Value, options: &Value) -> String {
    let t = theme(options);
    let show_icons = match options.get("show_icons") {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s != "false",
        _ => true,
    };
    let hide_rank = bool_opt(options, "hide_rank");
    let hide_border = bool_opt(options, "hide_border");

    let hide: Vec<&str> = str_opt(options, "hide")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let show: Vec<&str> = str_opt(options, "show")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let defaults = [
        "stars",
        "commits",
        "prs",
        "prs_merged",
        "issues",
        "issues_closed",
        "reviews",
        "contribs",
    ];

    let rows: Vec<(&str, &str, String, &str)> = vec![
        ("stars", "Total Stars", format_value(stats.get("totalStars")), "star"),
        ("commits", "Total Commits", format_value(stats.get("totalCommits")), "commits"),
        ("prs", "Total PRs", format_value(stats.get("totalPRs")), "prs"),
        ("prs_merged", "PRs Merged", format_value(stats.get("mergedPRs")), "merged"),
        ("issues", "Total Issues", format_value(stats.get("totalIssues")), "issues"),
        ("issues_closed", "Issues Closed", format_value(stats.get("closedIssues")), "issues"),
        ("reviews", "Code Reviews", format_value(stats.get("totalReviews")), "reviews"),
        ("contribs", "Contributed to", format_value(stats.get("contributedTo")), "contribs"),
        ("followers", "Followers", format_value(stats.get("followers")), "followers"),
    ];
    let visible: Vec<_> = rows
        .into_iter()
        .filter(|(key, _, _, _)| !hide.contains(key))
        .filter(|(key, _, _, _)| defaults.contains(key) || show.contains(key))
        .collect();

    let name = name_of(stats);
    let title = format!("{}'s GitHub Stats", name);
    let width = 420.0;

    if visible.is_empty() {
        return empty_card(
            "cw-stats",
            width,
            208.0,
            &title,
            "No stats to display for this profile yet.",
            t,
            hide_border,
            &title,
        );
    }

    let mut height = 208.0;
    let mut body = String::new();

    if hide_rank {
        let pad_x = 20.0;
        let gap = 8.0;
        let cols = 4usize;
        let tile_w = (width - pad_x * 2.0 - gap * (cols as f64 - 1.0)) / cols as f64;
        let tile_h = 64.0;
        let start_y = 56.0;
        let row_count = ((visible.len() + cols - 1) / cols).max(2);
        if row_count > 2 {
            height = start_y + row_count as f64 * tile_h + (row_count as f64 - 1.0) * gap + 16.0;
        }
        for (i, (_, label, value, icon)) in visible.iter().enumerate() {
            let col = i % cols;
            let r = i / cols;
            let x = pad_x + col as f64 * (tile_w + gap);
            let y = start_y + r as f64 * (tile_h + gap);
            let value_size = fit_font_size(value, tile_w - 20.0, 18.0, 13.0);
            body.push_str(&format!(
                "\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"11\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.75\"/>\n      {}\n      {}\n      {}",
                num(x),
                num(y),
                num(tile_w),
                num(tile_h),
                t.surface,
                t.border,
                if show_icons {
                    stat_icon(icon, t.icon, x + 10.0, y + 9.0, 13.0)
                } else {
                    String::new()
                },
                text_tag(
                    x + 10.0,
                    if show_icons { y + 40.0 } else { y + 35.0 },
                    value,
                    t.text,
                    &num(value_size),
                    "700"
                ),
                text_tag(
                    x + 10.0,
                    if show_icons { y + 55.0 } else { y + 51.0 },
                    label,
                    t.muted,
                    "9.5",
                    "500"
                )
            ));
        }
    } else {
        let pad_x = 20.0;
        let gap = 6.0;
        let cols = 2usize;
        let tile_w = 133.0;
        let tile_h = 29.5;
        let start_y = 56.0;
        let row_count = ((visible.len() + 1) / 2).max(4);
        if row_count > 4 {
            height = start_y + row_count as f64 * tile_h + (row_count as f64 - 1.0) * gap + 16.0;
        }
        for (i, (_, label, value, icon)) in visible.iter().enumerate() {
            let col = i % cols;
            let r = i / cols;
            let x = pad_x + col as f64 * (tile_w + gap);
            let y = start_y + r as f64 * (tile_h + gap);
            let value_size = fit_font_size(value, 48.0, 12.5, 9.5);
            let label_x = if show_icons { x + 27.0 } else { x + 9.0 };
            body.push_str(&format!(
                "\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"9\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.75\"/>\n      {}\n      {}\n      {}",
                num(x),
                num(y),
                num(tile_w),
                num(tile_h),
                t.surface,
                t.border,
                if show_icons {
                    stat_icon(icon, t.icon, x + 9.0, y + 8.5, 13.0)
                } else {
                    String::new()
                },
                text_tag(label_x, y + 18.8, label, t.muted, "9.2", "500"),
                text_anchor(
                    x + tile_w - 9.0,
                    y + 19.2,
                    value,
                    t.text,
                    &num(value_size),
                    "700",
                    "end"
                )
            ));
        }

        let panel_x = 304.0;
        let panel_w = 96.0;
        let panel_y = 56.0;
        let panel_h = height - panel_y - 16.0;
        let cx = panel_x + panel_w / 2.0;
        let cy = panel_y + panel_h / 2.0 - 12.0;
        let r = 34.0;
        let circumference = 2.0 * std::f64::consts::PI * r;
        let rank = stats.get("rank");
        let level = rank
            .and_then(|v| v.get("level"))
            .map(|v| s_of(Some(v)))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "C".to_string());
        let score = rank
            .and_then(|v| v.get("score"))
            .map(|v| n_of(Some(v)))
            .unwrap_or(0.0)
            .clamp(0.0, 100.0);
        let dash = score / 100.0 * circumference;
        let letter_size = fit_font_size(&level, 48.0, 23.0, 16.0);
        body.push_str(&format!(
            "\n    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"12\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.85\"/>\n    <circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"5\"/>\n    {}\n    {}\n    {}\n    {}",
            num(panel_x),
            num(panel_y),
            num(panel_w),
            num(panel_h),
            t.surface,
            t.border,
            num(cx),
            num(cy),
            num(r),
            t.border,
            if dash > 0.0 {
                format!(
                    "<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"5\" stroke-dasharray=\"{} {}\" stroke-linecap=\"round\" transform=\"rotate(-90 {} {})\"/>",
                    num(cx),
                    num(cy),
                    num(r),
                    t.ring,
                    num(dash),
                    num(circumference),
                    num(cx),
                    num(cy)
                )
            } else {
                String::new()
            },
            text_anchor(cx, cy + 5.0, &level, t.accent2, &num(letter_size), "700", "middle"),
            text_anchor(
                cx,
                cy + 21.0,
                &format!("{}", score.round() as i64),
                t.muted,
                "8.5",
                "500",
                "middle"
            ),
            text_full(
                cx,
                panel_y + panel_h - 18.0,
                "Rank",
                t.muted,
                "10.5",
                "600",
                Some("middle"),
                Some("0.4")
            )
        ));
    }

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n  {}\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(&title),
        FONT_FAMILY,
        escape(&title),
        frame_defs("cw-stats", t),
        frame_rects("cw-stats", width, height, hide_border, t),
        brand_mark(20.0, 14.0, t, 26.0),
        text_tag(54.0, 33.0, &title, t.title, "16", "600"),
        login_chip(width - 20.0, 16.0, login_of(stats), t),
        body
    )
}

struct Lang {
    name: String,
    color: String,
    percent: f64,
    raw_percent: String,
}

pub fn render_languages(stats: &Value, options: &Value) -> String {
    let t = theme(options);
    let hide_border = bool_opt(options, "hide_border");
    let layout = str_opt(options, "layout");
    let all = stats
        .get("topLanguages")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let requested = str_opt(options, "langs_count")
        .parse::<f64>()
        .ok()
        .filter(|v| *v != 0.0)
        .unwrap_or(6.0);
    let count = (requested.floor().max(0.0) as usize).min(all.len());
    let langs: Vec<Lang> = all[..count]
        .iter()
        .map(|lang| {
            let mut name = s_of(lang.get("name"));
            if name.is_empty() {
                name = "Unknown".to_string();
            }
            let mut color = s_of(lang.get("color"));
            if color.is_empty() {
                color = "#8b949e".to_string();
            }
            let mut raw_percent = s_of(lang.get("percent"));
            if raw_percent.is_empty() {
                raw_percent = "0".to_string();
            }
            let percent = raw_percent.parse::<f64>().unwrap_or(0.0).clamp(0.0, 100.0);
            Lang {
                name,
                color,
                percent,
                raw_percent,
            }
        })
        .collect();
    let title = "Most Used Languages";
    let width = 420.0;

    if langs.is_empty() {
        return empty_card(
            "cw-langs",
            width,
            150.0,
            title,
            "No public language data for this profile.",
            t,
            hide_border,
            title,
        );
    }

    let chip_label = format!("{} langs", langs.len());
    let chip_w = ((chip_label.chars().count() as f64 * 5.4 + 18.0).round()).max(44.0);
    let header = format!(
        "{}\n  {}\n  <rect x=\"{}\" y=\"16\" width=\"{}\" height=\"22\" rx=\"11\" fill=\"{}\" stroke=\"{}\"/>\n  {}",
        brand_mark(20.0, 14.0, t, 26.0),
        text_tag(54.0, 33.0, title, t.title, "16", "600"),
        num(width - 20.0 - chip_w),
        num(chip_w),
        t.surface,
        t.border,
        text_anchor(
            width - 20.0 - chip_w / 2.0,
            30.8,
            &chip_label,
            t.muted,
            "9.5",
            "500",
            "middle"
        )
    );

    let top = &langs[0];

    if layout == "compact" {
        let rows = (langs.len() + 1) / 2;
        let tile_h = 38.0;
        let row_gap = 10.0;
        let total_h = rows as f64 * tile_h + (rows as f64 - 1.0) * row_gap;
        let height = (74.0 + total_h).max(208.0);
        let avail_h = height - 74.0;
        let start_y = 54.0 + (avail_h - total_h) / 2.0;
        let cx = 100.0;
        let cy = 54.0 + avail_h / 2.0;
        let r = 48.0;
        let stroke_w = 15.0;
        let circumference = 2.0 * std::f64::consts::PI * r;

        let mut segments = format!(
            "<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\"/>",
            num(cx),
            num(cy),
            num(r),
            t.surface2,
            num(stroke_w)
        );
        let mut offset = 0.0;
        for lang in &langs {
            let seg_len = lang.percent / 100.0 * circumference;
            if seg_len <= 0.0 {
                continue;
            }
            let gap = 1.5_f64.min(seg_len * 0.15);
            let dash = (seg_len - gap).max(0.0);
            segments.push_str(&format!(
                "\n      <circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\" stroke-dasharray=\"{} {}\" stroke-dashoffset=\"{}\" transform=\"rotate(-90 {} {})\"/>",
                num(cx),
                num(cy),
                num(r),
                lang.color,
                num(stroke_w),
                num(dash),
                num(circumference),
                num(-offset),
                num(cx),
                num(cy)
            ));
            offset += seg_len;
        }

        let center_pct = format!("{}%", top.percent.round() as i64);
        let center_name = truncate_text(&top.name, 72.0, 9.0);
        let donut = format!(
            "{}\n    {}\n    {}",
            segments,
            text_anchor(cx, cy + 2.0, &center_pct, t.accent2, "21", "700", "middle"),
            text_anchor(cx, cy + 17.0, &center_name, t.muted, "9", "500", "middle")
        );

        let left = 178.0;
        let right = 400.0;
        let col_gap = 8.0;
        let tile_w = (right - left - col_gap) / 2.0;
        let track_w = tile_w - 10.0 - 9.0 - 28.0 - 5.0;
        let mut legend = String::new();
        for (i, lang) in langs.iter().enumerate() {
            let col = i % 2;
            let row = i / 2;
            let x = left + col as f64 * (tile_w + col_gap);
            let y = start_y + row as f64 * (tile_h + row_gap);
            let is_top = i == 0;
            let name = truncate_text(&lang.name, tile_w - 29.0, 10.0);
            let bar_w: f64 = (if lang.percent > 0.0 { 2.0_f64 } else { 0.0_f64 })
                .max(track_w * lang.percent / 100.0);
            legend.push_str(&format!(
                "\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"9\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"{}\"/>\n      <circle cx=\"{}\" cy=\"{}\" r=\"3.5\" fill=\"{}\"/>\n      {}\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"4\" rx=\"2\" fill=\"{}\" fill-opacity=\"0.65\"/>\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"4\" rx=\"2\" fill=\"{}\"/>\n      {}",
                num(x),
                num(y),
                num(tile_w),
                num(tile_h),
                t.surface,
                if is_top { t.accent2 } else { t.border },
                if is_top { "0.55" } else { "0.7" },
                num(x + 11.0),
                num(y + 13.0),
                lang.color,
                text_tag(x + 20.0, y + 16.5, &name, t.text, "10", "600"),
                num(x + 10.0),
                num(y + 22.0),
                num(track_w),
                t.border,
                num(x + 10.0),
                num(y + 22.0),
                num(bar_w),
                lang.color,
                text_anchor(
                    x + tile_w - 9.0,
                    y + 27.2,
                    &format!("{}%", lang.raw_percent),
                    if is_top { t.accent2 } else { t.muted },
                    "8.5",
                    "500",
                    "end"
                )
            ));
        }

        return format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n  {}\n</svg>",
            num(width),
            num(height),
            num(width),
            num(height),
            escape(title),
            FONT_FAMILY,
            escape(title),
            frame_defs("cw-langs", t),
            frame_rects("cw-langs", width, height, hide_border, t),
            header,
            donut,
            legend
        );
    }

    let tile_h = 38.0;
    let gap = 8.0;
    let start_y = 54.0;
    let height = start_y + langs.len() as f64 * tile_h + (langs.len() as f64 - 1.0) * gap + 18.0;
    let tile_x = 20.0;
    let tile_w = 380.0;
    let track_x = 47.0;
    let track_w = 339.0;
    let mut body = String::new();
    for (i, lang) in langs.iter().enumerate() {
        let y = start_y + i as f64 * (tile_h + gap);
        let is_top = i == 0;
        let name = truncate_text(&lang.name, 280.0, 12.0);
        let bar_w: f64 = (if lang.percent > 0.0 { 3.0_f64 } else { 0.0_f64 })
            .max(track_w * lang.percent / 100.0);
        body.push_str(&format!(
            "\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"10\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"{}\"/>\n      <circle cx=\"34\" cy=\"{}\" r=\"4.5\" fill=\"{}\"/>\n      {}\n      {}\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"5\" rx=\"2.5\" fill=\"{}\" fill-opacity=\"0.65\"/>\n      <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"5\" rx=\"2.5\" fill=\"{}\"/>",
            num(tile_x),
            num(y),
            num(tile_w),
            num(tile_h),
            t.surface,
            if is_top { t.accent2 } else { t.border },
            if is_top { "0.5" } else { "0.7" },
            num(y + 13.0),
            lang.color,
            text_tag(track_x, y + 17.0, &name, t.text, "12", "600"),
            text_anchor(
                386.0,
                y + 17.0,
                &format!("{}%", lang.raw_percent),
                if is_top { t.accent2 } else { t.muted },
                "11",
                "500",
                "end"
            ),
            num(track_x),
            num(y + 24.0),
            num(track_w),
            t.border,
            num(track_x),
            num(y + 24.0),
            num(bar_w),
            lang.color
        ));
    }

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(title),
        FONT_FAMILY,
        escape(title),
        frame_defs("cw-langs", t),
        frame_rects("cw-langs", width, height, hide_border, t),
        header,
        body
    )
}

fn format_date_range(start: Option<&Value>, end: Option<&Value>) -> String {
    let (start, end) = match (start.and_then(Value::as_str), end.and_then(Value::as_str)) {
        (Some(s), Some(e)) if !s.is_empty() && !e.is_empty() => (s, e),
        _ => return "—".to_string(),
    };
    let parse = |iso: &str| -> Option<(String, String, String, String)> {
        let parts: Vec<&str> = iso.split('-').collect();
        if parts.len() != 3 {
            return None;
        }
        let y = parts[0].to_string();
        let month = parts[1].parse::<usize>().unwrap_or(1).saturating_sub(1);
        let day = parts[2].trim_start_matches('0');
        let day = if day.is_empty() { "0" } else { day };
        let label = format!(
            "{} {}",
            MONTHS.get(month).copied().unwrap_or("Jan"),
            day
        );
        Some((y, month.to_string(), day.to_string(), label))
    };
    let (a, b) = match (parse(start), parse(end)) {
        (Some(a), Some(b)) => (a, b),
        _ => return format!("{} – {}", start, end),
    };
    if a.0 == b.0 && a.1 == b.1 && a.2 == b.2 {
        format!("{}, {}", a.3, a.0)
    } else if a.0 == b.0 {
        format!("{} – {}, {}", a.3, b.3, a.0)
    } else {
        format!("{}, {} – {}, {}", a.3, a.0, b.3, b.0)
    }
}

pub fn render_streak(stats: &Value, options: &Value) -> String {
    let t = theme(options);
    let hide_border = bool_opt(options, "hide_border");
    let streak = stats.get("streak");
    let total = stats
        .get("yearContributions")
        .filter(|v| !v.is_null())
        .or_else(|| {
            streak
                .and_then(|s| s.get("total"))
                .filter(|v| !v.is_null())
        })
        .map(|v| u_of(Some(v)))
        .unwrap_or(0);
    let name = name_of(stats);
    let width = 495.0;
    let height = 200.0;

    let current = streak
        .and_then(|s| s.get("currentStreak"))
        .map(|v| u_of(Some(v)))
        .unwrap_or(0);
    let longest = streak
        .and_then(|s| s.get("longestStreak"))
        .map(|v| u_of(Some(v)))
        .unwrap_or(0);

    let total_value = count_separated(total);
    let current_value = current.to_string();
    let longest_value = longest.to_string();
    let metrics: Vec<(&str, &str, &str, String, &str, String, bool)> = vec![
        (
            "Total Contributions",
            ICON_CONTRIBS,
            t.accent,
            total_value,
            t.text,
            "Last 12 months".to_string(),
            false,
        ),
        (
            "Current Streak",
            ICON_BOLT,
            t.ring,
            current_value,
            t.text,
            format_date_range(
                streak.and_then(|s| s.get("currentStart")),
                streak.and_then(|s| s.get("currentEnd")),
            ),
            true,
        ),
        (
            "Longest Streak",
            ICON_STAR,
            t.accent2,
            longest_value,
            t.accent2,
            format_date_range(
                streak.and_then(|s| s.get("longestStart")),
                streak.and_then(|s| s.get("longestEnd")),
            ),
            false,
        ),
    ];

    let tile_y = 52.0;
    let tile_h = 132.0;
    let pad_x = 20.0;
    let gap = 8.0;
    let tile_w = (width - pad_x * 2.0 - gap * 2.0) / 3.0;
    let mut body = String::new();

    for (i, (label, icon, accent, value, value_fill, sub, ring)) in metrics.iter().enumerate() {
        let x = pad_x + i as f64 * (tile_w + gap);
        let label_text = truncate_text(label, tile_w - 47.0, 9.2);
        let sub_text = truncate_text(sub, tile_w - 12.0, 9.0);
        body.push_str(&format!(
            "\n    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"12\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.78\"/>\n    <rect x=\"{}\" y=\"{}\" width=\"22\" height=\"22\" rx=\"6\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.8\"/>\n    {}\n    {}",
            num(x),
            num(tile_y),
            num(tile_w),
            num(tile_h),
            t.surface,
            t.border,
            num(x + 11.0),
            num(tile_y + 12.0),
            t.surface2,
            t.border,
            icon_path_svg(icon, accent, x + 16.0, tile_y + 17.0, 12.0),
            text_tag(x + 39.0, tile_y + 27.0, &label_text, t.muted, "9.2", "500")
        ));

        if *ring {
            let cx = x + tile_w / 2.0;
            let cy = tile_y + 68.0;
            let r = 26.0;
            let circumference = 2.0 * std::f64::consts::PI * r;
            let ratio = if longest > 0 {
                (current as f64 / longest as f64).min(1.0)
            } else if current > 0 {
                1.0
            } else {
                0.0
            };
            let dash = ratio * circumference;
            let value_size = fit_font_size(value, 44.0, 22.0, 14.0);
            body.push_str(&format!(
                "\n    <circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"5\"/>\n    {}\n    {}\n    {}",
                num(cx),
                num(cy),
                num(r),
                t.border,
                if dash > 0.0 {
                    format!(
                        "<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"5\" stroke-dasharray=\"{} {}\" stroke-linecap=\"round\" transform=\"rotate(-90 {} {})\"/>",
                        num(cx),
                        num(cy),
                        num(r),
                        t.ring,
                        num(dash),
                        num(circumference),
                        num(cx),
                        num(cy)
                    )
                } else {
                    String::new()
                },
                text_anchor(
                    cx,
                    cy + value_size * 0.34,
                    value,
                    value_fill,
                    &num(value_size),
                    "700",
                    "middle"
                ),
                text_anchor(
                    cx,
                    tile_y + 116.0,
                    &sub_text,
                    t.muted,
                    "9",
                    "400",
                    "middle"
                )
            ));
        } else {
            let value_size = fit_font_size(value, tile_w - 24.0, 29.0, 15.0);
            body.push_str(&format!(
                "\n    {}\n    {}",
                text_tag(
                    x + 12.0,
                    tile_y + 84.0,
                    value,
                    value_fill,
                    &num(value_size),
                    "700"
                ),
                text_tag(
                    x + 12.0,
                    tile_y + 116.0,
                    &sub_text,
                    t.muted,
                    "9",
                    "400"
                )
            ));
        }
    }

    let title = format!("{}'s Streak", name);
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n  {}\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(&format!("{}'s contribution streak", name)),
        FONT_FAMILY,
        escape(&title),
        frame_defs("cw-streak", t),
        frame_rects("cw-streak", width, height, hide_border, t),
        brand_mark(20.0, 14.0, t, 26.0),
        text_tag(54.0, 33.0, &title, t.title, "16", "600"),
        login_chip(width - 20.0, 16.0, login_of(stats), t),
        body
    )
}

fn weekday_of(iso: &str) -> u32 {
    NaiveDate::parse_from_str(iso, "%Y-%m-%d")
        .map(|d| d.weekday().num_days_from_sunday())
        .unwrap_or(0)
}

fn level_colors(options: &Value) -> [&'static str; 5] {
    match str_opt(options, "theme") {
        "light" => ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
        "tokyonight" => ["#1a1b27", "#283655", "#3d59a1", "#7aa2f7", "#bb9af7"],
        "radical" => ["#141321", "#4a1942", "#9b1d6a", "#fe428e", "#f8d847"],
        "professional" => ["#1e2633", "#3d4a3a", "#6b8f71", "#c4a574", "#e8d5a3"],
        _ => ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"],
    }
}

pub fn render_graph(stats: &Value, options: &Value) -> String {
    let t = theme(options);
    let hide_border = bool_opt(options, "hide_border");
    let palette = level_colors(options);
    let name = name_of(stats);
    let mut days = stats
        .get("calendar")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    days.sort_by(|a, b| s_of(a.get("date")).cmp(&s_of(b.get("date"))));
    let total = u_of(stats.get("yearContributions"));

    if days.is_empty() {
        return empty_card(
            "cw-graph",
            495.0,
            140.0,
            &format!("{}'s Contribution Graph", name),
            "Contribution calendar is unavailable for this profile right now.",
            t,
            hide_border,
            &format!("{}'s Contribution Graph", name),
        );
    }

    let cell = 11.0;
    let gap = 3.0;
    let pitch = cell + gap;
    let left = 38.0;
    let top = 64.0;
    let weeks = 53usize;
    let width = left + weeks as f64 * pitch + 14.0;
    let height = 190.0;

    let mut columns: Vec<Vec<&Value>> = Vec::new();
    let mut col: Vec<&Value> = Vec::new();
    for day in &days {
        let wd = weekday_of(&s_of(day.get("date")));
        if wd == 0 && !col.is_empty() {
            columns.push(std::mem::take(&mut col));
        }
        col.push(day);
    }
    if !col.is_empty() {
        columns.push(col);
    }
    let start = columns.len().saturating_sub(weeks);
    let shown = &columns[start..];

    let mut month_labels: Vec<(f64, String)> = Vec::new();
    let mut prev_key = String::new();
    for (wi, week) in shown.iter().enumerate() {
        let date = week.first().map(|d| s_of(d.get("date"))).unwrap_or_default();
        if date.len() < 7 {
            continue;
        }
        let key: String = date.chars().take(7).collect();
        if key == prev_key {
            continue;
        }
        prev_key = key;
        let month_chars: String = date.chars().skip(5).take(2).collect();
        let month_idx = month_chars.parse::<usize>().unwrap_or(0);
        if month_idx == 0 || month_idx > 12 {
            continue;
        }
        let x = left + wi as f64 * pitch;
        if let Some(last) = month_labels.last_mut() {
            if x - last.0 < 26.0 {
                if wi > 0 {
                    *last = (x, MONTHS[month_idx - 1].to_string());
                }
                continue;
            }
        }
        month_labels.push((x, MONTHS[month_idx - 1].to_string()));
    }
    let month_svg: String = month_labels
        .iter()
        .map(|(mx, label)| {
            text_tag(
                mx.min(width - 28.0),
                55.0,
                label,
                t.muted,
                "9.5",
                "500",
            )
        })
        .collect::<Vec<_>>()
        .join("\n  ");

    let mut cells = String::new();
    for (wi, week) in shown.iter().enumerate() {
        for day in week {
            let date = s_of(day.get("date"));
            let row = weekday_of(&date);
            let level = u_of(day.get("level")).clamp(0, 4) as usize;
            let x = left + wi as f64 * pitch;
            let y = top + row as f64 * pitch;
            let count = match day.get("count") {
                Some(Value::Null) | None => level.to_string(),
                Some(v) => s_of(Some(v)),
            };
            cells.push_str(&format!(
                "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"2.5\" fill=\"{}\">\n        <title>{}: {} contributions</title>\n      </rect>\n  ",
                num(x),
                num(y),
                num(cell),
                num(cell),
                palette[level],
                escape(&date),
                escape(&count)
            ));
        }
    }

    let weekday_labels: String = ["Sun", "", "Tue", "", "Thu", "", "Sat"]
        .iter()
        .enumerate()
        .filter_map(|(i, lab)| {
            if lab.is_empty() {
                None
            } else {
                Some(text_anchor(
                    left - 10.0,
                    top + i as f64 * pitch + 8.5,
                    lab,
                    t.muted,
                    "9",
                    "400",
                    "end",
                ))
            }
        })
        .collect::<Vec<_>>()
        .join("");

    let legend_y = 169.0;
    let legend_box = 10.0;
    let legend_step = 13.0;
    let more_x = width - 20.0;
    let boxes_end = more_x - 34.0;
    let boxes_start = boxes_end - (5.0 * legend_box + 4.0 * (legend_step - legend_box));
    let less_x = boxes_start - 8.0;
    let legend: String = (0..5)
        .map(|i| {
            format!(
                "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"2.5\" fill=\"{}\"/>",
                num(boxes_start + i as f64 * legend_step),
                num(legend_y),
                num(legend_box),
                num(legend_box),
                palette[i]
            )
        })
        .collect();

    let header_title = format!("{}'s Contributions", name);
    let chip_text = format!("{} in the last year", count_separated(total));
    let chip_w = ((chip_text.chars().count() as f64 * 5.4 + 20.0).round()).max(46.0);
    let chip_x = width - 20.0 - chip_w;
    let title = format!("{}'s Contribution Graph", name);

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n  <rect x=\"{}\" y=\"12\" width=\"{}\" height=\"26\" rx=\"13\" fill=\"{}\" stroke=\"{}\"/>\n  {}\n  {}\n  {}\n  {}\n  {}\n  {}\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(&format!("{}'s contribution graph", name)),
        FONT_FAMILY,
        escape(&title),
        frame_defs("cw-graph", t),
        frame_rects("cw-graph", width, height, hide_border, t),
        brand_mark(20.0, 12.0, t, 26.0),
        text_tag(54.0, 31.0, &header_title, t.title, "16", "600"),
        num(chip_x),
        num(chip_w),
        t.surface,
        t.border,
        text_anchor(
            chip_x + chip_w / 2.0,
            29.0,
            &chip_text,
            t.muted,
            "9.5",
            "500",
            "middle"
        ),
        month_svg,
        weekday_labels,
        cells,
        text_anchor(less_x, 177.0, "Less", t.muted, "9", "400", "end"),
        legend,
        text_anchor(more_x, 177.0, "More", t.muted, "9", "400", "end")
    )
}

#[derive(Clone, Copy)]
struct Point {
    x: f64,
    y: f64,
}

fn smooth_path(points: &[Point]) -> String {
    if points.is_empty() {
        return String::new();
    }
    if points.len() == 1 {
        return format!("M {} {}", points[0].x, points[0].y);
    }
    let mut d = format!("M {} {}", points[0].x, points[0].y);
    for i in 0..points.len() - 1 {
        let p0 = points.get(i.wrapping_sub(1)).unwrap_or(&points[i]);
        let p1 = &points[i];
        let p2 = &points[i + 1];
        let p3 = points.get(i + 2).unwrap_or(p2);
        let cp1x = p1.x + (p2.x - p0.x) / 6.0;
        let cp1y = p1.y + (p2.y - p0.y) / 6.0;
        let cp2x = p2.x - (p3.x - p1.x) / 6.0;
        let cp2y = p2.y - (p3.y - p1.y) / 6.0;
        d.push_str(&format!(
            " C {} {}, {} {}, {} {}",
            cp1x, cp1y, cp2x, cp2y, p2.x, p2.y
        ));
    }
    d
}

pub fn render_activity(stats: &Value, options: &Value) -> String {
    let t = fallback_theme(options);
    let hide_border = bool_opt(options, "hide_border");
    let name = name_of(stats);
    let login = login_of(stats);
    let series = stats
        .get("viz")
        .and_then(|v| v.get("activity"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let width = 840.0;
    let height = 300.0;

    if series.is_empty() {
        return empty_card(
            "cw-activity",
            width,
            150.0,
            &format!("{}'s Activity", name),
            "Contribution activity is unavailable for this profile right now.",
            t,
            hide_border,
            &format!("{}'s Activity", name),
        );
    }

    let title = format!("{}'s Activity", name);
    let counts: Vec<f64> = series
        .iter()
        .map(|p| n_of(p.get("count")))
        .collect();
    let total: f64 = counts.iter().sum();
    let max = counts.iter().cloned().fold(1.0_f64, f64::max).max(1.0);
    let peak = counts.iter().cloned().fold(0.0_f64, f64::max);
    let peak_index = counts
        .iter()
        .position(|v| (*v - peak).abs() < 1e-9)
        .unwrap_or(0);
    let active_pct = stats
        .get("viz")
        .and_then(|v| v.get("consistency"))
        .and_then(|c| c.get("activePct"));
    let active_label = match active_pct {
        Some(Value::Null) | None => "—".to_string(),
        Some(Value::String(s)) if s.is_empty() => "—".to_string(),
        Some(v) => format!("{}%", s_of(Some(v))),
    };

    let pad_l = 54.0;
    let pad_r = 26.0;
    let chart_top = 86.0;
    let chart_bottom = 262.0;
    let chart_w = width - pad_l - pad_r;
    let chart_h = chart_bottom - chart_top;

    let points: Vec<Point> = series
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let count = n_of(p.get("count"));
            let x = pad_l
                + if series.len() == 1 {
                    chart_w / 2.0
                } else {
                    i as f64 / (series.len() - 1) as f64 * chart_w
                };
            let y = chart_bottom - (count / max) * chart_h;
            Point { x, y }
        })
        .collect();
    let line = smooth_path(&points);
    let area = format!(
        "{} L {} {} L {} {} Z",
        line,
        num(points.last().map(|p| p.x).unwrap_or(0.0)),
        num(chart_bottom),
        num(points.first().map(|p| p.x).unwrap_or(0.0)),
        num(chart_bottom)
    );

    let chip_specs: Vec<(&str, String, &str)> = vec![
        ("TOTAL CONTRIBUTIONS", count_separated(total.round() as u64), t.text),
        ("PEAK WEEK", count_separated(peak.round() as u64), t.accent2),
        ("ACTIVE DAYS", active_label, t.text),
    ];
    let chips: Vec<(String, f64, String, &str)> = chip_specs
        .into_iter()
        .map(|(label, value, fill)| {
            let w = (label.chars().count() as f64 * 5.5 + 22.0)
                .round()
                .max(96.0);
            (label.to_string(), w, value, fill)
        })
        .collect();
    let chip_gap = 8.0;
    let chips_total: f64 =
        chips.iter().map(|c| c.1).sum::<f64>() + chip_gap * (chips.len() as f64 - 1.0);
    let mut chip_x = width - 20.0 - chips_total;
    let chip_y = 12.0;
    let chip_h = 38.0;
    let mut chips_svg = String::new();
    for (label, w, value, fill) in &chips {
        chips_svg.push_str(&format!(
            "\n    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"10\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.85\"/>\n    {}\n    {}",
            num(chip_x),
            num(chip_y),
            num(*w),
            num(chip_h),
            t.surface,
            t.border,
            text_full(
                chip_x + 12.0,
                chip_y + 14.5,
                label,
                t.muted,
                "8",
                "600",
                None,
                Some("0.5")
            ),
            text_tag(
                chip_x + 12.0,
                chip_y + 31.0,
                value,
                fill,
                "13",
                "700"
            )
        ));
        chip_x += *w + chip_gap;
    }

    let mut grid = String::new();
    for i in 0..=3 {
        let y = chart_top + chart_h * i as f64 / 3.0;
        let val = (max * (1.0 - i as f64 / 3.0)).round() as u64;
        grid.push_str(&format!(
            "\n    <line x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\" stroke=\"{}\" stroke-width=\"1\"/>\n    {}",
            num(pad_l),
            num(y),
            num(width - pad_r),
            num(y),
            t.grid,
            text_anchor(
                pad_l - 12.0,
                y + 3.5,
                &count_separated(val),
                t.muted,
                "10",
                "400",
                "end"
            )
        ));
    }

    let spacing = if series.len() > 1 {
        chart_w / (series.len() - 1) as f64
    } else {
        chart_w
    };
    let bar_w = (spacing * 0.38).max(3.0).min(8.0);
    let mut bars = String::new();
    for (p, count) in points.iter().zip(counts.iter()) {
        let h = chart_bottom - p.y;
        if h <= 0.0 || *count <= 0.0 {
            continue;
        }
        bars.push_str(&format!(
            "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"1.5\" fill=\"{}\"/>",
            num(p.x - bar_w / 2.0),
            num(p.y),
            num(bar_w),
            num(h),
            t.surface2
        ));
    }

    let peak_point = points[peak_index];
    let peak_text = format!("Peak {}", count_separated(peak.round() as u64));
    let pill_w = (peak_text.chars().count() as f64 * 5.2 + 16.0)
        .round()
        .max(48.0);
    let pill_h = 18.0;
    let mut pill_x = peak_point.x - pill_w / 2.0;
    pill_x = pill_x
        .max(pad_l)
        .min(width - pad_r - pill_w);
    let mut pill_y = peak_point.y - 30.0;
    if pill_y < chart_top - 4.0 {
        pill_y = peak_point.y + 10.0;
    }
    if pill_y + pill_h > chart_bottom - 2.0 {
        pill_y = (peak_point.y - 30.0).max(chart_top + 2.0);
    }
    let peak_svg = format!(
        "\n    <line x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\" stroke=\"{}\" stroke-opacity=\"0.32\" stroke-width=\"1\" stroke-dasharray=\"3 4\"/>\n    <circle cx=\"{}\" cy=\"{}\" r=\"7\" fill=\"{}\" fill-opacity=\"0.16\"/>\n    <circle cx=\"{}\" cy=\"{}\" r=\"3.6\" fill=\"{}\"/>\n    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"6\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.45\"/>\n    {}",
        num(peak_point.x),
        num(peak_point.y),
        num(peak_point.x),
        num(chart_bottom),
        t.accent2,
        num(peak_point.x),
        num(peak_point.y),
        t.accent2,
        num(peak_point.x),
        num(peak_point.y),
        t.accent2,
        num(pill_x),
        num(pill_y),
        num(pill_w),
        num(pill_h),
        t.surface2,
        t.accent2,
        text_anchor(
            pill_x + pill_w / 2.0,
            pill_y + 12.5,
            &peak_text,
            t.accent2,
            "9",
            "600",
            "middle"
        )
    );

    let last = points.last().copied().unwrap_or(Point { x: 0.0, y: 0.0 });
    let last_svg = format!(
        "\n    <circle cx=\"{}\" cy=\"{}\" r=\"7\" fill=\"{}\" fill-opacity=\"0.16\"/>\n    <circle cx=\"{}\" cy=\"{}\" r=\"3.6\" fill=\"{}\"/>",
        num(last.x),
        num(last.y),
        t.icon,
        num(last.x),
        num(last.y),
        t.icon
    );

    let mut month_labels: Vec<(f64, String)> = Vec::new();
    let mut last_key = String::new();
    for (i, p) in series.iter().enumerate() {
        let start = s_of(p.get("start"));
        if start.len() < 7 {
            continue;
        }
        let month_chars: String = start.chars().skip(5).take(2).collect();
        let month_idx = month_chars.parse::<usize>().unwrap_or(0);
        if month_idx == 0 || month_idx > 12 {
            continue;
        }
        let key: String = start.chars().take(7).collect();
        if key == last_key {
            continue;
        }
        last_key = key;
        let x = points[i].x.max(pad_l).min(width - pad_r);
        if let Some(last) = month_labels.last_mut() {
            if x - last.0 < 28.0 {
                *last = (x, MONTHS[month_idx - 1].to_string());
                continue;
            }
        }
        month_labels.push((x, MONTHS[month_idx - 1].to_string()));
    }
    let x_labels: String = month_labels
        .iter()
        .map(|(x, label)| {
            text_anchor(*x, height - 15.0, label, t.muted, "10", "400", "middle")
        })
        .collect::<Vec<_>>()
        .join("\n    ");

    let subtitle = if login.is_empty() {
        "Weekly contributions".to_string()
    } else {
        format!("@{}", login)
    };

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  <defs>\n    <linearGradient id=\"cw-activity-fill\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">\n      <stop offset=\"0%\" stop-color=\"{}\" stop-opacity=\"0.38\"/>\n      <stop offset=\"100%\" stop-color=\"{}\" stop-opacity=\"0.02\"/>\n    </linearGradient>\n  </defs>\n  {}\n  {}\n  {}\n  {}\n  {}\n  {}\n  {}\n  <path d=\"{}\" fill=\"url(#cw-activity-fill)\"/>\n  <path d=\"{}\" fill=\"none\" stroke=\"{}\" stroke-opacity=\"0.18\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n  <path d=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n  {}\n  {}\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(&format!("{}'s contribution activity", name)),
        FONT_FAMILY,
        escape(&format!("{}'s GitHub Activity", name)),
        frame_defs("cw-activity", t),
        t.ring,
        t.ring,
        frame_rects("cw-activity", width, height, hide_border, t),
        brand_mark(20.0, 14.0, t, 26.0),
        text_tag(54.0, 32.0, &title, t.title, "16", "600"),
        text_tag(54.0, 47.0, &subtitle, t.muted, "10", "400"),
        chips_svg,
        grid,
        bars,
        area,
        line,
        t.ring,
        line,
        t.ring,
        peak_svg,
        last_svg,
        x_labels
    )
}

pub fn render_milestones(stats: &Value, options: &Value) -> String {
    let t = fallback_theme(options);
    let hide_border = bool_opt(options, "hide_border");
    let name = name_of(stats);
    let items = stats
        .get("milestones")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let items: Vec<Value> = items.into_iter().take(6).collect();
    let width = 495.0;

    if items.is_empty() {
        return empty_card(
            "cw-milestones",
            width,
            130.0,
            "Activity thresholds",
            "No qualifying thresholds for this profile yet.",
            t,
            hide_border,
            &format!("{} activity thresholds", name),
        );
    }

    let rows = (items.len() + 1) / 2;
    let tile_h = 34.0;
    let row_gap = 8.0;
    let col_gap = 10.0;
    let start_y = 52.0;
    let height = start_y + rows as f64 * tile_h + (rows as f64 - 1.0) * row_gap + 16.0;
    let tile_w = (width - 40.0 - col_gap) / 2.0;

    let mut body = String::new();
    for (i, item) in items.iter().enumerate() {
        let col = i % 2;
        let row = i / 2;
        let x = 20.0 + col as f64 * (tile_w + col_gap);
        let y = start_y + row as f64 * (tile_h + row_gap);
        let label = truncate_text(&s_of(item.get("label")), tile_w - 51.0, 11.0);
        let bx = x + 20.0;
        let by = y + 17.0;
        body.push_str(&format!(
            "\n    <rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"10\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.78\"/>\n    <rect x=\"{}\" y=\"{}\" width=\"20\" height=\"20\" rx=\"6\" fill=\"{}\" stroke=\"{}\" stroke-opacity=\"0.8\"/>\n    <path d=\"M {} {} L {} {} L {} {} L {} {} Z\" fill=\"{}\"/>\n    {}",
            num(x),
            num(y),
            num(tile_w),
            num(tile_h),
            t.surface,
            t.border,
            num(x + 10.0),
            num(y + 7.0),
            t.surface2,
            t.border,
            num(bx),
            num(by - 4.5),
            num(bx + 4.5),
            num(by),
            num(bx),
            num(by + 4.5),
            num(bx - 4.5),
            num(by),
            t.accent2,
            text_tag(x + 39.0, y + 21.5, &label, t.text, "11", "600")
        ));
    }

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" role=\"img\" aria-label=\"{}\" font-family=\"{}\">\n  <title>{}</title>\n  {}\n  {}\n  {}\n  {}\n  {}\n</svg>",
        num(width),
        num(height),
        num(width),
        num(height),
        escape(&format!("{} activity thresholds", name)),
        FONT_FAMILY,
        escape(&format!("{} — activity thresholds", name)),
        frame_defs("cw-milestones", t),
        frame_rects("cw-milestones", width, height, hide_border, t),
        brand_mark(20.0, 14.0, t, 26.0),
        text_tag(54.0, 33.0, "Activity thresholds", t.title, "16", "600"),
        body
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_stats() -> Value {
        json!({
            "name": "Anthony",
            "login": "developer-az",
            "totalStars": 32,
            "totalCommits": 1100,
            "totalPRs": 148,
            "mergedPRs": 133,
            "totalIssues": 51,
            "closedIssues": 45,
            "totalReviews": 36,
            "contributedTo": 3,
            "rank": { "level": "A", "score": 80 },
            "topLanguages": [
                { "name": "Python", "color": "#3572A5", "percent": 62.2 },
                { "name": "TypeScript", "color": "#3178c6", "percent": 24.2 }
            ],
            "calendar": [
                { "date": "2026-01-05", "count": 3, "level": 2 }
            ],
            "yearContributions": 42,
            "streak": { "currentStreak": 4, "longestStreak": 9, "currentStart": "2026-01-02", "currentEnd": "2026-01-05" },
            "viz": { "activity": [{ "start": "2026-01-05", "count": 3 }] },
            "milestones": [{ "id": "commits-1k", "label": "1K commits" }]
        })
    }

    #[test]
    fn stats_card_renders_title_and_values() {
        let svg = render_stats(&sample_stats(), &json!({ "theme": "professional" }));
        assert!(svg.contains("Anthony&#39;s GitHub Stats") || svg.contains("Anthony's GitHub Stats"));
        assert!(svg.contains("1.1k"));
        assert!(svg.contains("Rank"));
        assert!(svg.contains("width=\"420\""));
        assert!(svg.contains("height=\"208\""));
    }

    #[test]
    fn stats_card_can_hide_rank() {
        let svg = render_stats(&sample_stats(), &json!({ "hide_rank": "true" }));
        assert!(svg.contains("width=\"420\""));
        assert!(svg.contains("height=\"208\""));
        assert!(!svg.contains(">Rank<"));
    }

    #[test]
    fn stats_card_renders_dash_for_null_values() {
        let mut stats = sample_stats();
        stats["contributedTo"] = Value::Null;
        let svg = render_stats(&stats, &json!({ "hide_rank": "true" }));
        assert!(svg.contains(">—<"));
    }

    #[test]
    fn languages_card_compact_has_labels() {
        let svg = render_languages(&sample_stats(), &json!({ "layout": "compact" }));
        assert!(svg.contains("Python"));
        assert!(svg.contains("62.2%"));
        assert!(svg.contains("width=\"420\""));
        assert!(svg.contains("height=\"208\""));
    }

    #[test]
    fn graph_card_handles_missing_calendar() {
        let svg = render_graph(&json!({ "name": "Ada" }), &json!({}));
        assert!(svg.contains("unavailable"));
    }

    #[test]
    fn graph_card_uses_new_frame_size() {
        let svg = render_graph(&sample_stats(), &json!({ "theme": "professional" }));
        assert!(svg.contains("width=\"794\""));
        assert!(svg.contains("height=\"190\""));
    }

    #[test]
    fn activity_card_renders_chart() {
        let svg = render_activity(&sample_stats(), &json!({}));
        assert!(svg.contains("Anthony&#39;s Activity") || svg.contains("Anthony's Activity"));
        assert!(svg.contains("<path"));
        assert!(svg.contains("cw-activity-fill"));
        assert!(svg.contains("width=\"840\""));
        assert!(svg.contains("height=\"300\""));
    }

    #[test]
    fn streak_card_uses_new_frame_size() {
        let svg = render_streak(&sample_stats(), &json!({ "theme": "professional" }));
        assert!(svg.contains("width=\"495\""));
        assert!(svg.contains("height=\"200\""));
        assert!(svg.contains("Current Streak"));
    }

    #[test]
    fn milestones_card_lists_earned_badges() {
        let svg = render_milestones(&sample_stats(), &json!({}));
        assert!(svg.contains("1K commits"));
        assert!(svg.contains("Activity thresholds"));
    }
}
