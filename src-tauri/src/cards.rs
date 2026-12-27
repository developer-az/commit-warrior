//! SVG card renderers: the Rust twin of src/cards/*.js. Both must draw the same
//! cards; `matches_the_javascript_cards` compares them with shared golden files.

use chrono::{Datelike, NaiveDate};
use serde_json::Value;

const FONT_FAMILY: &str =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Ubuntu, 'Helvetica Neue', sans-serif";
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

#[derive(Clone, Copy)]
struct Theme {
    title: &'static str,
    text: &'static str,
    muted: &'static str,
    bg: &'static str,
    bg2: &'static str,
    border: &'static str,
    grid: &'static str,
    track: &'static str,
    ring: &'static str,
    /// An empty day, then three strengths (see `heat_level`).
    heat: [&'static str; 4],
}

const DEFAULT: Theme = Theme {
    title: "#f3f5f7",
    text: "#f3f5f7",
    muted: "#a3abb5",
    bg: "#1d2025",
    bg2: "#17191d",
    border: "#ffffff26",
    grid: "#ffffff1a",
    track: "#ffffff1f",
    ring: "#4cc968",
    heat: ["#282c32", "#2c7d43", "#43b862", "#97f0aa"],
};
const DARK: Theme = Theme {
    title: "#f3f5f7",
    text: "#f3f5f7",
    muted: "#a3abb5",
    bg: "#1b1f27",
    bg2: "#14171e",
    border: "#ffffff26",
    grid: "#ffffff1a",
    track: "#ffffff1f",
    ring: "#5aa9ff",
    heat: ["#272c35", "#2c7d43", "#43b862", "#97f0aa"],
};
const RADICAL: Theme = Theme {
    title: "#ff5c9e",
    text: "#a9fef7",
    muted: "#83bfc0",
    bg: "#1e1a2f",
    bg2: "#151322",
    border: "#fe428e55",
    grid: "#ffffff1a",
    track: "#ffffff1f",
    ring: "#fe428e",
    heat: ["#2b2643", "#94296a", "#fe5a9b", "#f8d847"],
};
const TOKYO: Theme = Theme {
    title: "#8fb1fa",
    text: "#c8d2f7",
    muted: "#959dc6",
    bg: "#20222f",
    bg2: "#1a1b27",
    border: "#70a5fd44",
    grid: "#ffffff1a",
    track: "#ffffff1f",
    ring: "#7aa2f7",
    heat: ["#2b2e42", "#4a66ad", "#7aa2f7", "#d2c1ff"],
};
const TRANSPARENT: Theme = Theme {
    title: "#768390",
    text: "#768390",
    muted: "#768390",
    bg: "#00000000",
    bg2: "#00000000",
    border: "#00000000",
    grid: "#8080803d",
    track: "#80808038",
    ring: "#2da44e",
    heat: ["#80808029", "#2da44e80", "#2da44ec0", "#2da44e"],
};
const PROFESSIONAL: Theme = Theme {
    title: "#eef3f9",
    text: "#eef3f9",
    muted: "#9dabbd",
    bg: "#18222e",
    bg2: "#111923",
    border: "#ffffff26",
    grid: "#ffffff1a",
    track: "#ffffff1f",
    ring: "#8db9ee",
    heat: ["#243140", "#5c8a67", "#c9aa78", "#f8ebc6"],
};
const LIGHT: Theme = Theme {
    title: "#1d1d20",
    text: "#1d1d20",
    muted: "#5f6570",
    bg: "#ffffff",
    bg2: "#f6f7f9",
    border: "#00000024",
    grid: "#00000014",
    track: "#00000014",
    ring: "#0a6ddb",
    heat: ["#ebedf0", "#79cd8d", "#2b9649", "#0f5427"],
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
    let r = (v * 100.0 + 0.5).floor() / 100.0; // like Math.round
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

struct Text<'a> {
    fill: &'a str,
    size: f64,
    weight: u16,
    anchor: &'a str,
}

const fn style(fill: &str, size: f64) -> Text<'_> {
    Text {
        fill,
        size,
        weight: 400,
        anchor: "",
    }
}

impl Text<'_> {
    const fn weight(mut self, weight: u16) -> Self {
        self.weight = weight;
        self
    }
    fn end(mut self) -> Self {
        self.anchor = "end";
        self
    }
    fn middle(mut self) -> Self {
        self.anchor = "middle";
        self
    }
    fn at(&self, x: f64, y: f64, content: &str) -> String {
        let anchor = if self.anchor.is_empty() {
            String::new()
        } else {
            format!(" text-anchor=\"{}\"", self.anchor)
        };
        format!(
            "<text x=\"{}\" y=\"{}\"{} fill=\"{}\" font-size=\"{}\" font-weight=\"{}\">{}</text>",
            num(x),
            num(y),
            anchor,
            self.fill,
            num(self.size),
            self.weight,
            escape(content)
        )
    }
}

fn hairline(x1: f64, y1: f64, x2: f64, y2: f64, t: Theme) -> String {
    format!(
        "<path d=\"M{} {}L{} {}\" stroke=\"{}\"/>",
        num(x1),
        num(y1),
        num(x2),
        num(y2),
        t.grid
    )
}

/// A ring filled clockwise from the top; `ratio` is 0 to 1.
fn ring_meter(cx: f64, cy: f64, r: f64, ratio: f64, t: Theme) -> String {
    let length = 2.0 * std::f64::consts::PI * r;
    let (cx, cy) = (num(cx), num(cy));
    let mut out = format!(
        "<circle cx=\"{cx}\" cy=\"{cy}\" r=\"{r}\" fill=\"none\" stroke=\"{}\" stroke-width=\"6\"/>",
        t.track
    );
    if ratio > 0.0 {
        out.push_str(&format!(
            "<circle cx=\"{cx}\" cy=\"{cy}\" r=\"{r}\" fill=\"none\" stroke=\"{}\" stroke-width=\"6\" stroke-dasharray=\"{} {}\" stroke-linecap=\"round\" transform=\"rotate(-90 {cx} {cy})\"/>",
            t.ring, num(ratio * length), num(length)
        ));
    }
    out
}

/// Card title on the left, a quiet note (login, count) on the right.
fn header(width: f64, title: &str, note: &str, t: Theme) -> String {
    let note_w = match note.chars().count() {
        0 => 0.0,
        n => n as f64 * 6.0 + 16.0,
    };
    let title = truncate_text(title, width - 44.0 - note_w, 15.0);
    let mut out = style(t.title, 15.0).weight(600).at(22.0, 34.0, &title);
    if !note.is_empty() {
        out.push_str(&style(t.muted, 11.0).end().at(width - 22.0, 34.0, note));
    }
    out
}

struct Frame<'a> {
    id: &'a str,
    width: f64,
    height: f64,
    title: &'a str,
    aria: &'a str,
    hide_border: bool,
    t: Theme,
}

impl Frame<'_> {
    /// The surface every card sits on: soft vertical shade, hairline rim, round corners.
    fn card(&self, body: &str) -> String {
        let (w, h, id, t) = (num(self.width), num(self.height), self.id, self.t);
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\" role=\"img\" aria-label=\"{}\" font-family=\"{FONT_FAMILY}\">\n<title>{}</title>\n<defs><linearGradient id=\"{id}-bg\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"{}\"/><stop offset=\"1\" stop-color=\"{}\"/></linearGradient></defs>\n<rect width=\"{w}\" height=\"{h}\" rx=\"22\" fill=\"url(#{id}-bg)\"/>\n<rect x=\"0.5\" y=\"0.5\" width=\"{}\" height=\"{}\" rx=\"21.5\" fill=\"none\" stroke=\"{}\" stroke-width=\"1\"/>\n{body}\n</svg>",
            escape(self.aria),
            escape(self.title),
            t.bg,
            t.bg2,
            num(self.width - 1.0),
            num(self.height - 1.0),
            if self.hide_border { "none" } else { t.border },
        )
    }

    fn empty(&self, message: &str) -> String {
        let text = style(self.t.muted, 12.0).middle();
        self.card(&format!(
            "{}{}",
            header(self.width, self.title, "", self.t),
            text.at(self.width / 2.0, self.height / 2.0 + 16.0, message)
        ))
    }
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

/// "@login", or nothing when it is unknown.
fn login_note(stats: &Value) -> String {
    match login_of(stats) {
        "" => String::new(),
        login => format!("@{login}"),
    }
}

const ICON_STAR: &str = "<path fill=\"currentColor\" d=\"M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z\"/>";
const ICON_COMMITS: &str = "<path fill=\"currentColor\" d=\"M11.93 8.5a4.002 4.002 0 0 1-7.86 0H.75a.75.75 0 0 1 0-1.5h3.32a4.002 4.002 0 0 1 7.86 0h3.32a.75.75 0 0 1 0 1.5Zm-1.43-.75a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Z\"/>";
const ICON_PRS: &str = "<path fill=\"currentColor\" d=\"M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z\"/>";
const ICON_ISSUES: &str = "<path fill=\"currentColor\" d=\"M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z\"/><path fill=\"currentColor\" d=\"M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z\"/>";
const ICON_MERGED: &str = "<path fill=\"currentColor\" d=\"M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z\"/>";
const ICON_REVIEWS: &str = "<path fill=\"currentColor\" d=\"M8 2c1.981 0 3.671.992 4.933 2.078 1.27 1.091 2.187 2.345 2.637 3.023a1.62 1.62 0 0 1 0 1.798c-.45.678-1.367 1.932-2.637 3.023C11.67 13.008 9.981 14 8 14c-1.981 0-3.671-.992-4.933-2.078C1.797 10.83.88 9.576.43 8.898a1.62 1.62 0 0 1 0-1.798c.45-.677 1.367-1.931 2.637-3.022C4.33 2.992 6.019 2 8 2ZM1.679 7.932a.12.12 0 0 0 0 .136c.411.622 1.241 1.75 2.366 2.717C5.176 11.758 6.527 12.5 8 12.5c1.473 0 2.825-.742 3.955-1.715 1.124-.967 1.954-2.096 2.366-2.717a.12.12 0 0 0 0-.136c-.412-.621-1.242-1.75-2.366-2.717C10.824 4.242 9.473 3.5 8 3.5c-1.473 0-2.825.742-3.955 1.715-1.124.967-1.954 2.096-2.366 2.717ZM8 10a2 2 0 1 1-.001-3.999A2 2 0 0 1 8 10Z\"/>";
const ICON_CONTRIBS: &str = "<path fill=\"currentColor\" d=\"M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1V1.5h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z\"/>";
const ICON_FOLLOWERS: &str = "<path fill=\"currentColor\" d=\"M2 5.5a3.5 3.5 0 1 1 5.898 2.549 5.508 5.508 0 0 1 3.034 4.084.75.75 0 1 1-1.482.235 4.001 4.001 0 0 0-7.9 0 .75.75 0 0 1-1.482-.236A5.507 5.507 0 0 1 3.102 8.05 3.493 3.493 0 0 1 2 5.5ZM11 4a3.001 3.001 0 0 1 2.22 5.018 5.01 5.01 0 0 1 2.56 3.012.749.749 0 0 1-.885.954.752.752 0 0 1-.549-.514 3.507 3.507 0 0 0-2.522-2.372.75.75 0 0 1-.574-.73v-.352a.75.75 0 0 1 .416-.672A1.5 1.5 0 0 0 11 5.5.75.75 0 0 1 11 4Zm-5.5-.5a2 2 0 1 0-.001 3.999A2 2 0 0 0 5.5 3.5Z\"/>";

fn stat_icon(name: &str, color: &str, x: f64, y: f64) -> String {
    let path = match name {
        "commits" => ICON_COMMITS,
        "prs" => ICON_PRS,
        "issues" => ICON_ISSUES,
        "merged" => ICON_MERGED,
        "reviews" => ICON_REVIEWS,
        "contribs" => ICON_CONTRIBS,
        "followers" => ICON_FOLLOWERS,
        _ => ICON_STAR,
    };
    format!(
        "<g transform=\"translate({},{})\" style=\"color:{}\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 16 16\">{}</svg></g>",
        num(x), num(y), color, path
    )
}

pub fn render_stats(stats: &Value, options: &Value) -> String {
    let t = theme(options);
    let show_icons = match options.get("show_icons") {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s != "false",
        _ => true,
    };
    let hide_rank = bool_opt(options, "hide_rank");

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
        (
            "stars",
            "Total Stars",
            format_value(stats.get("totalStars")),
            "star",
        ),
        (
            "commits",
            "Total Commits",
            format_value(stats.get("totalCommits")),
            "commits",
        ),
        (
            "prs",
            "Total PRs",
            format_value(stats.get("totalPRs")),
            "prs",
        ),
        (
            "prs_merged",
            "PRs Merged",
            format_value(stats.get("mergedPRs")),
            "merged",
        ),
        (
            "issues",
            "Total Issues",
            format_value(stats.get("totalIssues")),
            "issues",
        ),
        (
            "issues_closed",
            "Issues Closed",
            format_value(stats.get("closedIssues")),
            "issues",
        ),
        (
            "reviews",
            "Code Reviews",
            format_value(stats.get("totalReviews")),
            "reviews",
        ),
        (
            "contribs",
            "Contributed to",
            format_value(stats.get("contributedTo")),
            "contribs",
        ),
        (
            "followers",
            "Followers",
            format_value(stats.get("followers")),
            "followers",
        ),
    ];
    let visible: Vec<_> = rows
        .into_iter()
        .filter(|(key, _, _, _)| !hide.contains(key))
        .filter(|(key, _, _, _)| defaults.contains(key) || show.contains(key))
        .collect();

    let name = name_of(stats);
    let title = format!("{}'s GitHub Stats", name);
    let width = 420.0;

    let mut frame = Frame {
        id: "cw-stats",
        width,
        height: 208.0,
        title: &title,
        aria: &title,
        hide_border: bool_opt(options, "hide_border"),
        t,
    };
    if visible.is_empty() {
        return frame.empty("No stats to display for this profile yet.");
    }

    let left = 22.0;
    let muted = style(t.muted, 10.5);
    let mut body = header(width, &title, &login_note(stats), t);

    if hide_rank {
        // Four columns of number over label, split by hairlines.
        let cols = 4;
        let col_w = (width - left * 2.0) / cols as f64;
        let row_h = 72.0;
        let start_y = 54.0;
        let row_count = visible.len().div_ceil(cols).max(2);
        frame.height = start_y + row_count as f64 * row_h + 10.0;
        for (i, (_, label, value, icon)) in visible.iter().enumerate() {
            let col = i % cols;
            let y = start_y + (i / cols) as f64 * row_h;
            let x = left + col as f64 * col_w + if col > 0 { 12.0 } else { 0.0 };
            let top = if show_icons { y + 6.0 } else { y - 4.0 };
            if col == 0 && i > 0 {
                body.push_str(&hairline(left, y, width - left, y, t));
            }
            if col > 0 {
                body.push_str(&hairline(x - 12.0, y + 12.0, x - 12.0, y + row_h - 12.0, t));
            }
            if show_icons {
                body.push_str(&stat_icon(icon, t.muted, x, y + 9.0));
            }
            let size = fit_font_size(value, col_w - 16.0, 20.0, 13.0);
            body.push_str(&style(t.text, size).weight(600).at(x, top + 36.0, value));
            body.push_str(&muted.at(x, top + 52.0, label));
        }
    } else {
        // Two columns of label and value, with the rank ring beside them.
        let col_w = 128.0;
        let gap = 20.0;
        let row_h = 35.5;
        let start_y = 50.0;
        let row_count = visible.len().div_ceil(2).max(4) as f64;
        frame.height = start_y + row_count * row_h + 16.0;
        for (i, (_, label, value, icon)) in visible.iter().enumerate() {
            let x = left + (i % 2) as f64 * (col_w + gap);
            let y = start_y + (i / 2) as f64 * row_h;
            if i > 1 {
                body.push_str(&hairline(x, y, x + col_w, y, t));
            }
            if show_icons {
                body.push_str(&stat_icon(icon, t.muted, x, y + 12.0));
            }
            let label_x = if show_icons { x + 18.0 } else { x };
            body.push_str(&muted.at(label_x, y + 22.0, label));
            let size = fit_font_size(value, 44.0, 13.0, 9.5);
            body.push_str(
                &style(t.text, size)
                    .weight(600)
                    .end()
                    .at(x + col_w, y + 22.5, value),
            );
        }

        let cx = 352.0;
        let cy = start_y + row_count * row_h / 2.0 - 8.0;
        let rank = stats.get("rank");
        let level = Some(s_of(rank.and_then(|v| v.get("level"))))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "—".to_string());
        let score = n_of(rank.and_then(|v| v.get("score"))).clamp(0.0, 100.0);
        let size = fit_font_size(&level, 52.0, 27.0, 16.0);
        body.push_str(&ring_meter(cx, cy, 38.0, score / 100.0, t));
        body.push_str(
            &style(t.text, size)
                .weight(500)
                .middle()
                .at(cx, cy + 6.0, &level),
        );
        if level != "—" {
            body.push_str(
                &style(t.muted, 10.0)
                    .middle()
                    .at(cx, cy + 21.0, &num(score.round())),
            );
        }
        body.push_str(&style(t.muted, 10.5).middle().at(cx, cy + 62.0, "Rank"));
    }

    frame.card(&body)
}

struct Lang {
    name: String,
    color: String,
    percent: f64,
    raw_percent: String,
}

pub fn render_languages(stats: &Value, options: &Value) -> String {
    let t = theme(options);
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

    let mut frame = Frame {
        id: "cw-langs",
        width,
        height: 150.0,
        title,
        aria: title,
        hide_border: bool_opt(options, "hide_border"),
        t,
    };
    if langs.is_empty() {
        return frame.empty("No public language data for this profile.");
    }
    let mut body = header(width, title, &format!("{} langs", langs.len()), t);

    if str_opt(options, "layout") == "compact" {
        // One donut for the split, a plain two-column key for the names.
        let row_h = 46.0;
        let rows = langs.len().div_ceil(2) as f64;
        frame.height = (64.0 + rows * 48.0).max(208.0);
        let cy = 52.0 + (frame.height - 70.0) / 2.0;
        let cx = 94.0;
        let r = 50.0;
        let length = 2.0 * std::f64::consts::PI * r;
        body.push_str(&format!(
            "<circle cx=\"{cx}\" cy=\"{}\" r=\"{r}\" fill=\"none\" stroke=\"{}\" stroke-width=\"12\"/>",
            num(cy), t.track
        ));
        let mut offset = 0.0;
        for lang in &langs {
            let part = lang.percent / 100.0 * length;
            if part <= 0.0 {
                continue;
            }
            let dash = part - (part * 0.15).min(2.0);
            body.push_str(&format!(
                "<circle cx=\"{cx}\" cy=\"{}\" r=\"{r}\" fill=\"none\" stroke=\"{}\" stroke-width=\"12\" stroke-dasharray=\"{} {}\" stroke-dashoffset=\"{}\" transform=\"rotate(-90 {cx} {})\"/>",
                num(cy), lang.color, num(dash), num(length), num(-offset), num(cy)
            ));
            offset += part;
        }
        let share = format!("{}%", num(langs[0].percent.round()));
        body.push_str(
            &style(t.text, 22.0)
                .weight(500)
                .middle()
                .at(cx, cy + 4.0, &share),
        );
        let name = truncate_text(&langs[0].name, 76.0, 10.0);
        body.push_str(&style(t.muted, 10.0).middle().at(cx, cy + 19.0, &name));

        let start_y = cy - rows * row_h / 2.0;
        for (i, lang) in langs.iter().enumerate() {
            let x = 180.0 + (i % 2) as f64 * 114.0;
            let y = start_y + (i / 2) as f64 * row_h;
            body.push_str(&format!(
                "<circle cx=\"{}\" cy=\"{}\" r=\"4\" fill=\"{}\"/>",
                num(x + 4.0),
                num(y + 15.0),
                lang.color
            ));
            let name = truncate_text(&lang.name, 89.0, 12.0);
            body.push_str(
                &style(t.text, 12.0)
                    .weight(500)
                    .at(x + 15.0, y + 19.0, &name),
            );
            let share = format!("{}%", lang.raw_percent);
            body.push_str(&style(t.muted, 11.0).at(x + 15.0, y + 34.0, &share));
        }
        return frame.card(&body);
    }

    // Normal layout: one bar per language.
    frame.height = 54.0 + langs.len() as f64 * 46.0 + 10.0;
    let track_w = width - 44.0;
    for (i, lang) in langs.iter().enumerate() {
        let y = 54.0 + i as f64 * 46.0;
        let min_w: f64 = if lang.percent > 0.0 { 6.0 } else { 0.0 };
        let name = truncate_text(&lang.name, 280.0, 12.5);
        body.push_str(&style(t.text, 12.5).weight(500).at(22.0, y + 17.0, &name));
        let share = format!("{}%", lang.raw_percent);
        body.push_str(
            &style(t.muted, 11.5)
                .end()
                .at(width - 22.0, y + 17.0, &share),
        );
        for (w, color) in [
            (track_w, t.track),
            (
                min_w.max(track_w * lang.percent / 100.0),
                lang.color.as_str(),
            ),
        ] {
            body.push_str(&format!(
                "<rect x=\"22\" y=\"{}\" width=\"{}\" height=\"6\" rx=\"3\" fill=\"{}\"/>",
                num(y + 25.0),
                num(w),
                color
            ));
        }
    }
    frame.card(&body)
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
        let label = format!("{} {}", MONTHS.get(month).copied().unwrap_or("Jan"), day);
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
    let streak = stats.get("streak");
    let field = |key: &str| streak.and_then(|s| s.get(key));
    let total = u_of(
        stats
            .get("yearContributions")
            .filter(|v| !v.is_null())
            .or_else(|| field("total")),
    );
    let current = u_of(field("currentStreak"));
    let longest = u_of(field("longestStreak"));
    let name = name_of(stats);
    let width = 495.0;
    let title = format!("{name}'s Streak");
    let columns = [
        (
            "Total Contributions",
            count_separated(total),
            "Last 12 months".to_string(),
        ),
        (
            "Current Streak",
            current.to_string(),
            format_date_range(field("currentStart"), field("currentEnd")),
        ),
        (
            "Longest Streak",
            longest.to_string(),
            format_date_range(field("longestStart"), field("longestEnd")),
        ),
    ];

    let mut body = header(width, &title, &login_note(stats), t);
    let col_w = (width - 44.0) / 3.0;
    for (i, (label, value, range)) in columns.iter().enumerate() {
        let x = 22.0 + i as f64 * col_w + if i > 0 { 16.0 } else { 0.0 };
        let room = col_w - if i > 0 { 20.0 } else { 8.0 };
        if i > 0 {
            body.push_str(&hairline(x - 16.0, 62.0, x - 16.0, 176.0, t));
        }
        body.push_str(&style(t.muted, 11.5).at(x, 74.0, label));
        if i == 1 {
            // How close the current streak is to the longest one.
            let cx = x + 32.0;
            let ratio = if longest > 0 {
                (current as f64 / longest as f64).min(1.0)
            } else {
                0.0
            };
            body.push_str(&ring_meter(cx, 118.0, 29.0, ratio, t));
            let size = fit_font_size(value, 44.0, 22.0, 14.0);
            let text = style(t.text, size).weight(600).middle();
            body.push_str(&text.at(cx, 118.0 + size * 0.35, value));
        } else {
            let size = fit_font_size(value, room, 34.0, 15.0);
            body.push_str(&style(t.text, size).weight(500).at(x, 130.0, value));
        }
        let size = if range.chars().count() > 23 {
            9.0
        } else {
            10.5
        };
        let range = truncate_text(range, room + 4.0, size);
        body.push_str(&style(t.muted, size).at(x, 172.0, &range));
    }

    Frame {
        id: "cw-streak",
        width,
        height: 200.0,
        title: &title,
        aria: &format!("{name}'s contribution streak"),
        hide_border: bool_opt(options, "hide_border"),
        t,
    }
    .card(&body)
}

fn weekday_of(iso: &str) -> u32 {
    NaiveDate::parse_from_str(iso, "%Y-%m-%d")
        .map(|d| d.weekday().num_days_from_sunday())
        .unwrap_or(0)
}

/// How strongly a day is drawn; the same steps as public/heat.js. They are fixed, not
/// a share of the busiest day, so one huge day cannot fade the ordinary ones.
fn heat_level(day: &Value) -> usize {
    match day.get("count") {
        None | Some(Value::Null) => usize::from(n_of(day.get("level")) > 0.0),
        count => [1.0, 4.0, 10.0]
            .iter()
            .filter(|min| n_of(count) >= **min)
            .count(),
    }
}

/// `months=3`: the contribution and activity graphs show the last 13 weeks.
fn three_months(options: &Value) -> bool {
    options["months"].as_str() == Some("3") || options["months"].as_f64() == Some(3.0)
}

pub fn render_graph(stats: &Value, options: &Value) -> String {
    let t = theme(options);
    let compact = three_months(options);
    let name = name_of(stats);
    let mut days = stats
        .get("calendar")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    // The image is the same for every reader, so its today is GitHub's (UTC) day. Empty
    // days ahead are not drawn (public/heat.js has the same rule).
    let today = stats["recent"]["today"]
        .as_str()
        .map_or_else(|| chrono::Utc::now().format("%Y-%m-%d").to_string(), String::from);
    days.retain(|d| s_of(d.get("date")) <= today || heat_level(d) > 0);
    days.sort_by(|a, b| s_of(a.get("date")).cmp(&s_of(b.get("date"))));
    let title = format!("{}'s Contribution Graph", name);

    let cell = 11.0;
    let gap = 3.0;
    let pitch = cell + gap;
    let left = 38.0;
    let top = 64.0;
    let weeks = if compact { 13 } else { 53 };
    let width = left + weeks as f64 * pitch + 14.0;
    let height = if compact { 226.0 } else { 190.0 };

    let mut frame = Frame {
        id: "cw-graph",
        width,
        height,
        title: &title,
        aria: &format!("{name}'s contribution graph"),
        hide_border: bool_opt(options, "hide_border"),
        t,
    };
    if days.is_empty() {
        if compact {
            frame.title = "Contribution Graph";
            return frame.empty("Calendar unavailable");
        }
        (frame.width, frame.height) = (495.0, 140.0);
        return frame.empty("Contribution calendar is unavailable for this profile right now.");
    }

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
        let date = week
            .first()
            .map(|d| s_of(d.get("date")))
            .unwrap_or_default();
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
    let mut body = String::new();
    for (x, label) in &month_labels {
        body.push_str(&style(t.muted, 10.0).at(x.min(width - 30.0), 56.0, label));
    }
    for (row, label) in [(0, "Sun"), (2, "Tue"), (4, "Thu"), (6, "Sat")] {
        let y = top + row as f64 * pitch + 9.0;
        body.push_str(&style(t.muted, 9.5).end().at(left - 8.0, y, label));
    }

    let mut window_total = 0;
    for (wi, week) in shown.iter().enumerate() {
        for day in week {
            let date = s_of(day.get("date"));
            let level = heat_level(day);
            let count = match day.get("count") {
                Some(Value::Null) | None => level.to_string(),
                count => s_of(count),
            };
            window_total += u_of(day.get("count"));
            body.push_str(&format!(
                "<rect x=\"{}\" y=\"{}\" width=\"{cell}\" height=\"{cell}\" rx=\"3\" fill=\"{}\"><title>{}: {} contributions</title></rect>",
                num(left + wi as f64 * pitch),
                num(top + weekday_of(&date) as f64 * pitch),
                t.heat[level],
                escape(&date),
                escape(&count)
            ));
        }
    }

    // Legend, right-aligned under the grid.
    let right = width - 22.0;
    let boxes = right - 32.0 - 4.0 * 14.0;
    let small = style(t.muted, 9.5).end();
    body.push_str(&small.at(boxes - 6.0, 178.5, "Less"));
    for (i, color) in t.heat.iter().enumerate() {
        body.push_str(&format!(
            "<rect x=\"{}\" y=\"169\" width=\"10\" height=\"10\" rx=\"3\" fill=\"{}\"/>",
            num(boxes + i as f64 * 14.0),
            color
        ));
    }
    body.push_str(&small.at(right, 178.5, "More"));

    if compact {
        let text = style(t.title, 14.0).weight(600);
        let owner = truncate_text(&format!("{name}'s"), width - 40.0, 14.0);
        body.push_str(&text.at(20.0, 24.0, &owner));
        body.push_str(&text.at(20.0, 40.0, "Contributions"));
        let total = format!("{} in the last 3 months", count_separated(window_total));
        body.push_str(&style(t.muted, 11.0).end().at(right, 206.0, &total));
    } else {
        let total = count_separated(u_of(stats.get("yearContributions")));
        let note = format!("{total} in the last year");
        body.push_str(&header(width, &format!("{name}'s Contributions"), &note, t));
    }
    frame.card(&body)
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
        return format!("M {} {}", num(points[0].x), num(points[0].y));
    }
    let mut d = format!("M {} {}", num(points[0].x), num(points[0].y));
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
            num(cp1x),
            num(cp1y),
            num(cp2x),
            num(cp2y),
            num(p2.x),
            num(p2.y)
        ));
    }
    d
}

pub fn render_activity(stats: &Value, options: &Value) -> String {
    let t = fallback_theme(options);
    let name = name_of(stats);
    let viz = stats.get("viz");
    let compact = three_months(options);
    let mut series = viz
        .and_then(|v| v.get("activity"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if compact {
        series.drain(..series.len().saturating_sub(13));
    }
    let (width, height) = if compact { (420.0, 208.0) } else { (840.0, 300.0) };
    let title = format!("{name}'s Activity");
    let mut frame = Frame {
        id: "cw-activity",
        width,
        height,
        title: &title,
        aria: &format!("{name}'s contribution activity"),
        hide_border: bool_opt(options, "hide_border"),
        t,
    };
    if series.is_empty() {
        if compact {
            return frame.empty("Activity unavailable");
        }
        frame.height = 150.0;
        return frame.empty("Contribution activity is unavailable for this profile right now.");
    }

    let counts: Vec<f64> = series.iter().map(|p| n_of(p.get("count"))).collect();
    let total: f64 = counts.iter().sum();
    let peak = counts.iter().copied().fold(0.0, f64::max);
    let max = peak.max(1.0);
    let active = s_of(
        viz.and_then(|v| v.get("consistency"))
            .and_then(|c| c.get("activePct")),
    );
    let active = if active.is_empty() {
        "—".to_string()
    } else {
        format!("{active}%")
    };
    let separated = |v: f64| count_separated(v.round() as u64);

    let mut body = if compact {
        let note = format!("{} in the last 3 months", separated(total));
        header(width, &title, &note, t)
    } else {
        let heading = truncate_text(&title, 440.0, 17.0);
        style(t.title, 17.0).weight(600).at(22.0, 36.0, &heading)
    };
    let subtitle = match login_note(stats) {
        login if login.is_empty() => "Weekly contributions".to_string(),
        login => login,
    };
    let figures = if compact {
        Vec::new()
    } else {
        body.push_str(&style(t.muted, 11.5).at(22.0, 54.0, &subtitle));
        vec![
            ("Active days", active),
            ("Peak week", separated(peak)),
            ("Contributions", separated(total)),
        ]
    };
    for (i, (label, value)) in figures.iter().enumerate() {
        let x = width - 26.0 - i as f64 * 100.0;
        body.push_str(&style(t.text, 17.0).weight(600).end().at(x, 36.0, value));
        body.push_str(&style(t.muted, 11.0).end().at(x, 54.0, label));
    }

    let pad_l = 54.0;
    let pad_r = 26.0;
    let (chart_top, chart_bottom) = if compact { (72.0, 166.0) } else { (90.0, 258.0) };
    let chart_w = width - pad_l - pad_r;
    let chart_h = chart_bottom - chart_top;
    let points: Vec<Point> = counts
        .iter()
        .enumerate()
        .map(|(i, count)| Point {
            x: pad_l
                + if counts.len() == 1 {
                    chart_w / 2.0
                } else {
                    i as f64 / (counts.len() - 1) as f64 * chart_w
                },
            y: chart_bottom - (count / max) * chart_h,
        })
        .collect();

    for i in 0..=3 {
        let y = chart_top + chart_h * i as f64 / 3.0;
        body.push_str(&hairline(pad_l, y, width - pad_r, y, t));
        let value = separated(max * (1.0 - i as f64 / 3.0));
        body.push_str(&style(t.muted, 10.5).end().at(pad_l - 12.0, y + 3.5, &value));
    }

    let line = smooth_path(&points);
    let first = points[0];
    let last = points[points.len() - 1];
    let peak_point = points[counts.iter().position(|v| *v == peak).unwrap_or(0)];
    let ring = t.ring;
    body.push_str(&format!(
        "<defs><linearGradient id=\"cw-activity-fill\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"{ring}\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"{ring}\" stop-opacity=\"0\"/></linearGradient></defs>"
    ));
    body.push_str(&format!(
        "<path d=\"{line} L {} {chart_bottom} L {} {chart_bottom} Z\" fill=\"url(#cw-activity-fill)\"/>",
        num(last.x), num(first.x)
    ));
    body.push_str(&format!(
        "<path d=\"{line}\" fill=\"none\" stroke=\"{ring}\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"
    ));
    for p in [peak_point, last] {
        body.push_str(&format!(
            "<circle cx=\"{}\" cy=\"{}\" r=\"4\" fill=\"{ring}\"/>",
            num(p.x),
            num(p.y)
        ));
    }
    let label_x = peak_point.x.min(width - pad_r - 30.0).max(pad_l + 30.0);
    let text = style(t.text, 11.0).weight(600).middle();
    body.push_str(&text.at(
        label_x,
        peak_point.y - 11.0,
        &format!("Peak {}", separated(peak)),
    ));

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
    for (x, label) in &month_labels {
        body.push_str(&style(t.muted, 10.5).middle().at(*x, height - 18.0, label));
    }
    frame.card(&body)
}

pub fn render_milestones(stats: &Value, options: &Value) -> String {
    let t = fallback_theme(options);
    let name = name_of(stats);
    let items: Vec<String> = stats
        .get("milestones")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .take(6)
                .map(|item| s_of(item.get("label")))
                .collect()
        })
        .unwrap_or_default();
    let width = 495.0;
    let title = "Activity thresholds";
    let mut frame = Frame {
        id: "cw-milestones",
        width,
        height: 130.0,
        title,
        aria: &format!("{name} activity thresholds"),
        hide_border: bool_opt(options, "hide_border"),
        t,
    };
    if items.is_empty() {
        return frame.empty("No qualifying thresholds for this profile yet.");
    }

    let row_h = 42.0;
    let col_w = (width - 44.0 - 26.0) / 2.0;
    frame.height = 52.0 + items.len().div_ceil(2) as f64 * row_h + 8.0;
    let mut body = header(width, title, "", t);
    for (i, label) in items.iter().enumerate() {
        let x = 22.0 + (i % 2) as f64 * (col_w + 26.0);
        let y = 52.0 + (i / 2) as f64 * row_h;
        if i > 1 {
            body.push_str(&hairline(x, y, x + col_w, y, t));
        }
        body.push_str(&format!(
            "<path d=\"M{} {}l3.6 3.7l7 -8\" fill=\"none\" stroke=\"{}\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
            num(x + 1.0), num(y + 21.5), t.ring
        ));
        let label = truncate_text(label, col_w - 24.0, 12.5);
        body.push_str(
            &style(t.text, 12.5)
                .weight(500)
                .at(x + 22.0, y + 25.5, &label),
        );
    }
    frame.card(&body)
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
        assert!(
            svg.contains("Anthony&#39;s GitHub Stats") || svg.contains("Anthony's GitHub Stats")
        );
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
    fn graph_card_renders_last_13_weeks_and_their_total() {
        let start = NaiveDate::from_ymd_opt(2026, 8, 2).unwrap();
        let calendar: Vec<_> = (0..(13 * 7 + 3))
            .map(|i| {
                json!({
                    "date": (start + chrono::Duration::days(i)).to_string(),
                    "count": if i < 7 { 100 } else { 12 },
                    "level": 4,
                })
            })
            .collect();
        let mut stats =
            json!({ "name": "Ada Lovelace", "calendar": calendar, "yearContributions": 1744 });
        let svg = render_graph(&stats, &json!({ "months": "3" }));
        assert!(svg.contains("width=\"234\" height=\"226\" viewBox=\"0 0 234 226\""));
        assert!(svg.contains(">Ada Lovelace's</text>"));
        assert!(svg.contains("1,044 in the last 3 months"));
        assert!(!svg.contains("2026-08-02:"));
        assert_eq!(svg.matches("width=\"11\" height=\"11\"").count(), 87);
        assert!(svg.contains("x=\"206\" y=\"92\" width=\"11\" height=\"11\""));
        assert_eq!(svg, render_graph(&stats, &json!({ "months": 3 })));

        stats["name"] = json!("developer-az");
        let svg = render_graph(&stats, &json!({ "months": 3 }));
        assert!(svg.contains(">developer-az's</text>"));

        stats["name"] = json!("Alexandria-Cassandra Montgomery");
        let svg = render_graph(&stats, &json!({ "months": 3 }));
        assert!(svg.contains(">Alexandria-Cassandra Mon…</text>"));
    }

    #[test]
    fn graph_card_ends_today() {
        let squares = |today: &str, filled: &str| {
            let calendar: Vec<_> = (20..=31)
                .map(|d| format!("2026-12-{d}"))
                .map(|d| json!({ "date": d, "count": u8::from(d == filled), "level": 0 }))
                .collect();
            let stats = json!({ "calendar": calendar, "recent": { "today": today } });
            let svg = render_graph(&stats, &json!({ "months": "3" }));
            assert!(svg.contains("width=\"234\" height=\"226\""));
            svg.matches(" contributions</title>").count()
        };
        assert_eq!(squares("2026-12-27", ""), 8); // the week starts today
        assert_eq!(squares("2026-12-26", ""), 7); // the week ends today
        assert_eq!(squares("2026-12-26", "2026-12-27"), 8); // tomorrow already has one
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

    #[test]
    fn one_heavy_day_does_not_fade_ordinary_days() {
        let level = |count: u64| heat_level(&json!({ "count": count, "level": 1 }));
        assert_eq!([0, 1, 3, 4, 9, 10, 250].map(level), [0, 1, 1, 2, 2, 3, 3]);
        assert_eq!(heat_level(&json!({ "count": null, "level": 4 })), 1);
        assert_eq!(heat_level(&json!({})), 0);
    }

    #[test]
    fn matches_the_javascript_cards() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/fixtures/cards");
        let read = |name: &str| std::fs::read_to_string(dir.join(name)).unwrap();
        let cases: Vec<Value> = serde_json::from_str(&read("cases.json")).unwrap();
        let stats: Value = serde_json::from_str(&read("stats.json")).unwrap();
        assert!(!cases.is_empty());
        for case in &cases {
            let options = &case["options"];
            let empty = json!({ "login": "ada" });
            let stats = if case["empty"] == json!(true) {
                &empty
            } else {
                &stats
            };
            let svg = match case["card"].as_str().unwrap() {
                "stats" => render_stats(stats, options),
                "languages" => render_languages(stats, options),
                "streak" => render_streak(stats, options),
                "graph" => render_graph(stats, options),
                "activity" => render_activity(stats, options),
                "milestones" => render_milestones(stats, options),
                other => panic!("unknown card {other}"),
            };
            let name = case["file"].as_str().unwrap();
            assert!(
                svg == read(name),
                "{name} differs from the JavaScript card:\n{svg}"
            );
        }
    }
}
