//! GitHub REST client, contribution-calendar parsing and stats assembly.

use crate::{
    cache::{self, now_ms},
    signals,
};
use chrono::Utc;
use regex::Regex;
use reqwest::Client;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
};
use tokio::sync::watch;

const API: &str = "https://api.github.com";
const WEB: &str = "https://github.com";
const COLORS: &[(&str, &str)] = &[
    ("JavaScript", "#f1e05a"),
    ("TypeScript", "#3178c6"),
    ("Python", "#3572A5"),
    ("Go", "#00ADD8"),
    ("Rust", "#dea584"),
    ("Java", "#b07219"),
    ("C++", "#f34b7d"),
    ("C", "#555555"),
    ("Ruby", "#701516"),
    ("PHP", "#4F5D95"),
    ("Swift", "#F05138"),
    ("Kotlin", "#A97BFF"),
    ("Shell", "#89e051"),
    ("HTML", "#e34c26"),
    ("CSS", "#563d7c"),
];

pub struct Github {
    client: Client,
    token: Option<String>,
    token_revoked: AtomicBool,
    api: String,
    web: String,
    /// Until when GitHub refuses, for searches and for everything else. Searches have
    /// a small limit of their own: 10 a minute without a token.
    search_until: Mutex<u64>,
    core_until: Mutex<u64>,
}

/// Test builds can be pointed at a stand-in for GitHub.
fn server(name: &str, usual: &str) -> String {
    let other = if cfg!(debug_assertions) { std::env::var(name).ok() } else { None };
    other.unwrap_or_else(|| usual.to_string())
}

/// What one round of requests brought.
struct Loaded {
    stats: Value,
    /// Lookups that failed. Their values are null, never 0.
    missing: Vec<&'static str>,
}

impl Github {
    pub fn new() -> Self {
        let token = std::env::var("GITHUB_TOKEN")
            .or_else(|_| std::env::var("GH_TOKEN"))
            .ok()
            .filter(|t| !t.trim().is_empty());
        Self {
            client: Client::builder()
                .user_agent("CommitWarrior-Desktop/2.0")
                .build()
                .unwrap_or_else(|_| Client::new()),
            token,
            token_revoked: AtomicBool::new(false),
            api: server("CW_GITHUB_API", API),
            web: server("CW_GITHUB_WEB", WEB),
            search_until: Mutex::new(0),
            core_until: Mutex::new(0),
        }
    }

    fn limit(&self, url: &str) -> &Mutex<u64> {
        if url.contains("/search/") { &self.search_until } else { &self.core_until }
    }

    /// When it makes sense to ask again after a failure.
    fn retry_at(&self) -> u64 {
        let until = (*self.search_until.lock().unwrap()).max(*self.core_until.lock().unwrap());
        until.max(now_ms() + 60_000)
    }

    async fn request(&self, url: &str, allow_auth: bool) -> Result<reqwest::Response, String> {
        let until = *self.limit(url).lock().unwrap();
        if until > now_ms() {
            let minutes = (until - now_ms()).div_ceil(60_000);
            return Err(format!("GitHub's request limit is reached. Try again in about {minutes} min."));
        }
        let mut req = self
            .client
            .get(url)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "CommitWarrior-Desktop/2.0")
            .header("X-GitHub-Api-Version", "2022-11-28");
        if allow_auth && !self.token_revoked.load(Ordering::Relaxed) {
            if let Some(token) = &self.token {
                req = req.bearer_auth(token);
            }
        }
        let res = req.send().await.map_err(|e| format!("GitHub request failed: {}", e))?;
        if let Some(until) = refused_until(res.status().as_u16(), res.headers(), now_ms()) {
            let mut limit = self.limit(url).lock().unwrap();
            *limit = until.max(*limit);
        }
        Ok(res)
    }

    async fn response_json<T: DeserializeOwned>(res: reqwest::Response) -> Result<T, String> {
        let status = res.status();
        if !status.is_success() {
            let body = res.text().await.unwrap_or_default();
            return Err(format!("GitHub API {}: {}", status.as_u16(), truncate(&body, 200)));
        }
        res.json::<T>()
            .await
            .map_err(|e| format!("Could not parse GitHub response: {}", e))
    }

    async fn get_json<T: DeserializeOwned>(&self, url: &str) -> Result<T, String> {
        let allow_auth = self.token.is_some() && !self.token_revoked.load(Ordering::Relaxed);
        let res = self.request(url, allow_auth).await?;
        if res.status().as_u16() == 401 && allow_auth {
            self.token_revoked.store(true, Ordering::Relaxed);
            let retry = self.request(url, false).await?;
            return Self::response_json(retry).await;
        }
        Self::response_json(res).await
    }

    async fn get_text(&self, url: &str) -> Result<String, String> {
        let res = self
            .client
            .get(url)
            .header("Accept", "text/html")
            .header("User-Agent", "CommitWarrior-Desktop/2.0")
            .send()
            .await
            .map_err(|e| format!("GitHub request failed: {}", e))?;
        if res.status().as_u16() == 404 {
            return Err("not found".to_string());
        }
        if !res.status().is_success() {
            return Err(format!("GitHub contributions page {}", res.status().as_u16()));
        }
        res.text().await.map_err(|e| e.to_string())
    }

    async fn fetch_user(&self, login: &str) -> Result<Value, String> {
        match self.get_json::<Value>(&format!("{}/users/{}", self.api, login)).await {
            Ok(user) => Ok(user),
            Err(err) if err.contains("404") => {
                Err(format!("User \"{}\" not found", login))
            }
            Err(err) => Err(err),
        }
    }

    async fn fetch_repos(&self, login: &str) -> Result<Vec<Value>, String> {
        let mut repos = Vec::new();
        for page in 1..=5 {
            let batch = self
                .get_json::<Vec<Value>>(&format!(
                    "{}/users/{}/repos?per_page=100&page={}&type=owner&sort=updated",
                    self.api, login, page
                ))
                .await?;
            let empty = batch.is_empty();
            repos.extend(batch);
            if empty || repos.len() % 100 != 0 {
                break;
            }
        }
        Ok(repos)
    }

    async fn search_count(&self, query: &str) -> Result<u64, String> {
        let url = format!(
            "{}/search/issues?q={}&per_page=1",
            self.api,
            urlencode(query)
        );
        let data = self.get_json::<Value>(&url).await?;
        total_count(&data)
    }

    async fn search_repo_names(&self, query: &str) -> Result<HashSet<String>, String> {
        let mut repos = HashSet::new();
        for page in 1..=2 {
            let data = self
                .get_json::<Value>(&format!(
                    "{}/search/issues?q={}&per_page=100&page={}",
                    self.api,
                    urlencode(query),
                    page
                ))
                .await?;
            let items = data.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
            for item in &items {
                if let Some(Some(name)) = item
                    .get("repository_url")
                    .and_then(Value::as_str)
                    .map(|url| url.rsplit('/').next())
                {
                    repos.insert(name.to_string());
                }
            }
            if items.len() < 100 {
                break;
            }
        }
        Ok(repos)
    }

    /// Repositories of other people he took part in. Anything he opened there is an
    /// issue or a pull request, so two searches cover it.
    async fn fetch_contributed(&self, login: &str) -> Result<u64, String> {
        let mut all = self.search_repo_names(&format!("author:{login} -user:{login}")).await?;
        all.extend(self.search_repo_names(&format!("commenter:{login} -user:{login}")).await?);
        Ok(all.len() as u64)
    }

    async fn fetch_commit_count(&self, login: &str) -> Result<u64, String> {
        let query = urlencode(&format!("author:{}", login));
        let url = format!("{}/search/commits?q={}&per_page=1", self.api, query);
        total_count(&self.get_json::<Value>(&url).await?)
    }

    async fn fetch_calendar(&self, login: &str) -> Result<(Vec<Value>, u64), String> {
        let today = Utc::now().format("%Y-%m-%d").to_string();
        let html = self
            .get_text(&format!(
                "{}/users/{}/contributions?to={}",
                self.web, login, today
            ))
            .await?;
        let calendar = parse_contributions_html(&html);
        if calendar.0.is_empty() {
            return Err("Could not read the contribution calendar".to_string());
        }
        Ok(calendar)
    }

    async fn load_stats(&self, login: &str) -> Result<Loaded, String> {
        let user = self.fetch_user(login).await?;
        let repos = self.fetch_repos(login).await?;
        let owned: Vec<&Value> = repos.iter().filter(|r| {
            r.get("fork").and_then(Value::as_bool) != Some(true)
        }).collect();

        let total_stars: u64 = owned
            .iter()
            .map(|r| r.get("stargazers_count").and_then(Value::as_u64).unwrap_or(0))
            .sum();
        let mut lang_count: std::collections::HashMap<String, u64> =
            std::collections::HashMap::new();
        for repo in &owned {
            if let Some(lang) = repo.get("language").and_then(Value::as_str) {
                if !lang.is_empty() {
                    *lang_count.entry(lang.to_string()).or_default() += 1;
                }
            }
        }
        let total_lang: u64 = lang_count.values().sum::<u64>().max(1);
        let mut languages: Vec<(String, u64)> = lang_count.into_iter().collect();
        languages.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        languages.truncate(8);
        let top_languages: Vec<Value> = languages
            .iter()
            .map(|(name, count)| {
                let color = COLORS
                    .iter()
                    .find(|(key, _)| *key == name.as_str())
                    .map(|(_, color)| *color)
                    .unwrap_or("#8b949e");
                json!({
                    "name": name,
                    "color": color,
                    "bytes": count,
                    "percent": ((*count as f64 / total_lang as f64) * 1000.0).round() / 10.0,
                })
            })
            .collect();

        // What the rank needs comes first. Then the rest of the figures, and last the one
        // that may be missing. After a refusal nothing more is asked.
        let count = |kind: &str| format!("author:{login} type:{kind}");
        let (q_prs, q_issues, q_reviews) = (count("pr"), count("issue"), format!("type:pr reviewed-by:{login}"));
        let (total_prs, total_issues, reviews, total_commits) = tokio::join!(
            self.search_count(&q_prs),
            self.search_count(&q_issues),
            self.search_count(&q_reviews),
            self.fetch_commit_count(login),
        );
        let mut missing = Vec::new();
        let mut known = |name, value: Result<u64, String>| {
            value.map_err(|error| {
                eprintln!("{name} lookup failed: {error}");
                missing.push(name);
            }).ok()
        };
        let total_prs = known("pull requests", total_prs);
        let total_issues = known("issues", total_issues);
        let reviews = known("reviews", reviews);
        let total_commits = known("commits", total_commits);
        let has_rank = [total_prs, total_issues, reviews, total_commits].iter().all(Option::is_some);
        let (mut merged_prs, mut closed_issues, mut contributed) = (None, None, None);
        if has_rank {
            let (q_merged, q_closed) = (count("pr is:merged"), count("issue is:closed"));
            let (merged, closed) = tokio::join!(self.search_count(&q_merged), self.search_count(&q_closed));
            merged_prs = known("merged pull requests", merged);
            closed_issues = known("closed issues", closed);
            contributed = self.fetch_contributed(login).await.ok();
        } else {
            missing.extend(["merged pull requests", "closed issues"]);
        }
        let less = |all: Option<u64>, part: Option<u64>| Some(all?.saturating_sub(part?));

        let mut stats = json!({
            "name": user.get("name").and_then(Value::as_str).filter(|s| !s.is_empty())
                .unwrap_or_else(|| login).to_string(),
            "login": user.get("login").and_then(Value::as_str).unwrap_or(login).to_string(),
            "avatarUrl": user.get("avatar_url").and_then(Value::as_str).unwrap_or(""),
            "url": user.get("html_url").and_then(Value::as_str).unwrap_or(""),
            "totalStars": total_stars,
            "totalCommits": total_commits,
            "totalPRs": total_prs,
            "mergedPRs": merged_prs,
            "closedPRs": less(total_prs, merged_prs),
            "openIssues": less(total_issues, closed_issues),
            "closedIssues": closed_issues,
            "totalIssues": total_issues,
            "totalReviews": reviews,
            "contributedTo": contributed,
            "followers": user.get("followers").and_then(Value::as_u64).unwrap_or(0),
            "publicRepos": user.get("public_repos").and_then(Value::as_u64).unwrap_or(owned.len() as u64),
            "topLanguages": top_languages,
            "commitsWindow": "all-time",
            "commitsSource": "search",
            "reviewsSource": "search",
            "contribSource": if contributed.is_some() { "search" } else { "unavailable" },
            "source": "rest",
            "partial": true,
            "note": "Public REST stats: commits/reviews/contributed-to use GitHub search (all-time, public/indexed).",
        });

        match self.fetch_calendar(login).await {
            Ok((days, total)) => {
                let streak = signals::compute_streaks(&days);
                stats["calendar"] = json!(days);
                stats["yearContributions"] = json!(total);
                stats["streak"] = streak;
                stats["calendarSource"] = json!("html");
            }
            Err(err) => {
                stats["calendar"] = json!([]);
                stats["yearContributions"] = Value::Null;
                stats["streak"] = json!({ "currentStreak": null, "longestStreak": null });
                stats["calendarError"] = json!(err);
                missing.push("calendar");
            }
        }

        stats["rank"] = if has_rank { signals::calculate_rank(&stats) } else { Value::Null };
        let calendar: Vec<Value> = stats["calendar"].as_array().cloned().unwrap_or_default();
        let viz = signals::build_visualizations(&calendar);
        let funnel = signals::build_funnel(&stats);
        let mut recent = signals::build_recent(&calendar);
        if calendar.is_empty() {
            for unknown in ["todayCount", "yesterdayCount", "delta", "last7Count", "last7ActiveDays"] {
                recent[unknown] = Value::Null;
            }
        }
        let signal_payload = signals::build_signals(&stats, &viz, &funnel);
        stats["recent"] = recent;
        stats["viz"] = viz;
        stats["funnel"] = funnel;
        stats["signals"] = signal_payload.clone();
        stats["milestones"] = signals::build_milestones(&stats);
        stats["highlights"] = json!(signal_payload
            .get("pillars")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .iter()
            .map(|p| json!({
                "label": p.get("title").cloned().unwrap_or(Value::Null),
                "value": p.get("metric").cloned().unwrap_or(Value::Null),
            }))
            .collect::<Vec<_>>());

        Ok(Loaded { stats, missing })
    }
}

/// A search that gave up halfway reports what it had found by then. A 0 from such a
/// search says nothing.
fn total_count(data: &Value) -> Result<u64, String> {
    match data["total_count"].as_u64() {
        Some(0) | None if data["incomplete_results"] == true || data["total_count"].is_null() => {
            Err("GitHub search gave no answer".to_string())
        }
        count => Ok(count.unwrap_or(0)),
    }
}

/// Until when GitHub wants no more requests of this kind, from its answer.
fn refused_until(status: u16, headers: &reqwest::header::HeaderMap, now: u64) -> Option<u64> {
    let number = |name: &str| headers.get(name)?.to_str().ok()?.trim().parse::<u64>().ok();
    if let (403 | 429, Some(seconds)) = (status, number("retry-after")) {
        return Some(now + seconds * 1000);
    }
    let used_up = number("x-ratelimit-remaining") == Some(0);
    if used_up || status == 429 {
        // A second extra, because clocks differ a little.
        return Some(number("x-ratelimit-reset").map_or(now + 60_000, |at| at * 1000 + 1000).min(now + 3_700_000));
    }
    None
}

fn truncate(text: &str, max: usize) -> String {
    let clean: String = text.chars().take(max).collect();
    clean
}

fn urlencode(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{:02X}", byte)),
        }
    }
    out
}

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid static regex")
}

fn parse_tooltip(text: &str) -> Option<u64> {
    let stripped = re("<[^>]+>").replace_all(text, " ");
    let collapsed = re("\\s+").replace_all(&stripped, " ");
    let clean = collapsed.trim();
    if clean.to_lowercase().starts_with("no contributions") {
        return Some(0);
    }
    let caps = re("(?i)^([\\d,]+)\\s+contributions?").captures(clean)?;
    caps.get(1)?
        .as_str()
        .replace(',', "")
        .parse::<u64>()
        .ok()
}

fn unescape_entities(text: &str) -> String {
    text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

pub fn parse_contributions_html(html: &str) -> (Vec<Value>, u64) {
    let mut counts_by_id = std::collections::HashMap::new();
    let tip_re = re("(?is)<tool-tip\\b[^>]*\\bfor=\"([^\"]+)\"[^>]*>([\\s\\S]*?)<\\/tool-tip>");
    for caps in tip_re.captures_iter(html) {
        if let (Some(id), Some(body)) = (caps.get(1), caps.get(2)) {
            if let Some(count) = parse_tooltip(body.as_str()) {
                counts_by_id.insert(id.as_str().to_string(), count);
            }
        }
    }

    let cell_re = re("(?i)<td\\b([^>]*)>");
    let date_re = re("data-date=\"(\\d{4}-\\d{2}-\\d{2})\"");
    let level_re = re("data-level=\"(\\d)\"");
    let id_re = re("\\bid=\"([^\"]+)\"");
    let mut days = Vec::new();
    let mut seen = HashSet::new();

    for caps in cell_re.captures_iter(html) {
        let attrs = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let date = match date_re.captures(attrs).and_then(|c| c.get(1)) {
            Some(value) => value.as_str().to_string(),
            None => continue,
        };
        if !seen.insert(date.clone()) {
            continue;
        }
        let level = level_re
            .captures(attrs)
            .and_then(|c| c.get(1))
            .and_then(|m| m.as_str().parse::<u64>().ok())
            .unwrap_or(0);
        let tooltip_count = id_re
            .captures(attrs)
            .and_then(|c| c.get(1))
            .and_then(|m| counts_by_id.get(m.as_str()).copied());
        let count = tooltip_count.unwrap_or(if level > 0 { 1 } else { 0 });
        days.push(json!({ "date": date, "level": level, "count": count }));
    }
    days.sort_by(|a, b| {
        a.get("date")
            .and_then(Value::as_str)
            .unwrap_or("")
            .cmp(b.get("date").and_then(Value::as_str).unwrap_or(""))
    });

    let total = re("(?i)([\\d,]+)\\s+contributions?\\s+in the last year")
        .captures(html)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().replace(',', "").parse::<u64>().ok())
        .unwrap_or_else(|| {
            days.iter()
                .map(|d| d.get("count").and_then(Value::as_u64).unwrap_or(0))
                .sum()
        });

    let _ = unescape_entities(""); // keep helper available for future entities
    (days, total)
}

fn valid_login(login: &str) -> bool {
    if login.is_empty() || login.len() > 39 {
        return false;
    }
    let bytes = login.as_bytes();
    let alphanumeric = |b: u8| b.is_ascii_alphanumeric();
    if !alphanumeric(bytes[0]) || !alphanumeric(bytes[bytes.len() - 1]) {
        return false;
    }
    !login.contains("--") && bytes.iter().all(|b| b.is_ascii_alphanumeric() || *b == b'-')
}

type Answer = Option<Result<(), String>>;

/// One place for all windows and the pet: what is known, and what is being loaded.
struct Profiles {
    github: Github,
    store: cache::Store,
    loads: Mutex<HashMap<String, watch::Receiver<Answer>>>,
}

impl Profiles {
    fn new(github: Github) -> Arc<Self> {
        Arc::new(Self { github, store: cache::Store::default(), loads: Mutex::default() })
    }

    /// Starts loading a profile, or joins the load that is already under way.
    fn load(self: &Arc<Self>, login: &str) -> watch::Receiver<Answer> {
        let key = login.to_lowercase();
        let mut loads = self.loads.lock().unwrap();
        if let Some(running) = loads.get(&key) {
            // One that ended without an answer has crashed.
            if running.borrow().is_none() && running.has_changed().is_ok() {
                return running.clone();
            }
        }
        let (sender, receiver) = watch::channel(None);
        loads.insert(key.clone(), receiver.clone());
        let (all, login) = (self.clone(), login.to_string());
        tokio::spawn(async move {
            let result = match all.github.load_stats(&login).await {
                Ok(Loaded { mut stats, missing }) if missing.is_empty() => {
                    if stats["contributedTo"].is_null() {
                        if let Some(before) = all.store.get(&key).complete {
                            stats["contributedTo"] = before["contributedTo"].clone();
                        }
                    }
                    all.store.complete(&key, stats);
                    Ok(())
                }
                Ok(Loaded { mut stats, missing }) => {
                    stats["missing"] = json!(missing);
                    all.store.failed(&key, Some(stats), all.github.retry_at());
                    Ok(())
                }
                Err(error) => {
                    all.store.failed(&key, None, all.github.retry_at());
                    Err(error)
                }
            };
            all.loads.lock().unwrap().remove(&key);
            let _ = sender.send(Some(result));
        });
        receiver
    }

    async fn get(self: &Arc<Self>, login: &str) -> Result<Value, String> {
        let key = login.to_lowercase();
        let entry = self.store.get(&key);
        if entry.is_fresh() {
            return Ok(entry.complete.map(|stats| flagged(stats, true, None)).unwrap());
        }
        let may_ask = now_ms() >= entry.retry_at;
        // The last complete result is shown at once, with its own date, while a new one loads.
        if let Some(stats) = entry.complete {
            if may_ask {
                self.load(login);
            }
            return Ok(flagged(stats, true, Some(entry.retry_at)));
        }
        if may_ask || entry.partial.is_none() {
            let mut load = self.load(login);
            let answer = load.wait_for(Option::is_some).await.map(|a| a.clone());
            let failed = match answer {
                Ok(Some(Err(error))) => Some(error),
                Err(_) => Some("Could not load the profile".to_string()),
                _ => None,
            };
            let entry = self.store.get(&key);
            if let Some(stats) = entry.complete {
                return Ok(flagged(stats, false, None));
            }
            return match (failed, entry.partial) {
                (None, Some(stats)) => Ok(flagged(stats, false, Some(entry.retry_at))),
                (error, _) => Err(error.unwrap_or_default()),
            };
        }
        Ok(flagged(entry.partial.unwrap(), true, Some(entry.retry_at)))
    }
}

/// `retry_at` is given while something newer or more complete is on its way. The pages
/// then ask again after `retryInMs`.
fn flagged(mut stats: Value, cached: bool, retry_at: Option<u64>) -> Value {
    stats["cached"] = json!(cached);
    stats["stale"] = json!(retry_at.is_some());
    stats["updating"] = json!(retry_at.is_some());
    stats["retryInMs"] = json!(retry_at.map(|at| at.saturating_sub(now_ms())));
    stats
}

static PROFILES: OnceLock<Arc<Profiles>> = OnceLock::new();
fn profiles() -> &'static Arc<Profiles> {
    PROFILES.get_or_init(|| Profiles::new(Github::new()))
}

/// Where the last complete results are kept between starts.
pub fn keep_profiles_in(dir: PathBuf) {
    profiles().store.keep_in(dir);
}

pub async fn fetch_user_stats(username: &str) -> Result<Value, String> {
    let login = username.trim().trim_start_matches('@');
    if !valid_login(login) {
        return Err("Invalid GitHub username".to_string());
    }
    profiles().get(login).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// GitHub on this machine. `refuse` is the part of a search that gets a 403.
    struct Mock {
        refuse: Mutex<&'static str>,
        asked: AtomicUsize,
        searches: AtomicUsize,
    }

    async fn mock() -> (Arc<Mock>, Github) {
        let mock = Arc::new(Mock { refuse: Mutex::new(""), asked: AtomicUsize::new(0), searches: AtomicUsize::new(0) });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let shared = mock.clone();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mock = shared.clone();
                tokio::spawn(async move {
                    let mut bytes = vec![0; 8192];
                    let size = socket.read(&mut bytes).await.unwrap_or(0);
                    let text = String::from_utf8_lossy(&bytes[..size]).to_string();
                    let path = text.split(' ').nth(1).unwrap_or("").to_string();
                    mock.asked.fetch_add(1, Ordering::SeqCst);
                    let has = |part: &str| path.contains(part);
                    let refuse = *mock.refuse.lock().unwrap();
                    let (mut status, mut extra) = ("200 OK", String::new());
                    let body = if has("/search/") {
                        mock.searches.fetch_add(1, Ordering::SeqCst);
                        if !refuse.is_empty() && has(refuse) {
                            status = "403 Forbidden";
                            extra = format!("x-ratelimit-remaining: 0\r\nx-ratelimit-reset: {}\r\n", now_ms() / 1000 + 40);
                        }
                        let count = if has("commits") { 1103 } else if has("is%3Amerged") { 200 } else if has("is%3Aclosed") { 45 }
                            else if has("reviewed-by") { 12 } else if has("type%3Aissue") { 51 } else if has("type%3Apr") { 236 } else { 3 };
                        json!({ "total_count": count, "incomplete_results": false, "items": [{ "repository_url": "x/repos/a/one" }] }).to_string()
                    } else if has("/contributions") {
                        let today = Utc::now().format("%Y-%m-%d");
                        format!("<td data-date=\"{today}\" data-level=\"2\" id=\"d\"></td>5 contributions in the last year")
                    } else if has("/repos") {
                        json!([{ "stargazers_count": 30, "language": "Rust" }]).to_string()
                    } else {
                        json!({ "login": "Ada", "followers": 6 }).to_string()
                    };
                    let answer = format!("HTTP/1.1 {status}\r\ncontent-length: {}\r\n{extra}connection: close\r\n\r\n{body}", body.len());
                    let _ = socket.write_all(answer.as_bytes()).await;
                });
            }
        });
        let mut github = Github::new();
        (github.token, github.api, github.web) = (None, base.clone(), base);
        (mock, github)
    }

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cw-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// Makes the saved result two hours old, and lets a new app read it.
    fn aged(dir: &PathBuf, github: Github) -> Arc<Profiles> {
        let file = dir.join("profile-ada.json");
        let mut saved: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        saved["fetchedAt"] = json!(now_ms() - 2 * 3_600_000);
        std::fs::write(&file, saved.to_string()).unwrap();
        let profiles = Profiles::new(github);
        profiles.store.keep_in(dir.clone());
        profiles
    }

    #[tokio::test]
    async fn a_refused_search_keeps_the_old_rank_even_after_a_restart() {
        let dir = dir("keep");
        let (mock, github) = mock().await;
        let api = github.api.clone();
        let profiles = Profiles::new(github);
        profiles.store.keep_in(dir.clone());
        let good = profiles.get("Ada").await.unwrap();
        assert_eq!((&good["totalPRs"], &good["openIssues"], &good["closedPRs"]), (&json!(236), &json!(6), &json!(36)));
        assert_eq!(good["updating"], false);
        assert!(mock.searches.load(Ordering::SeqCst) <= 8);

        *mock.refuse.lock().unwrap() = "type%3Apr";
        let mut github = Github::new();
        (github.token, github.api, github.web) = (None, api.clone(), api);
        let profiles = aged(&dir, github);
        for _ in 0..2 {
            let old = profiles.get("ada").await.unwrap();
            assert_eq!((&old["rank"], &old["updating"]), (&good["rank"], &json!(true)));
            assert_eq!(old["recent"]["generatedAt"], good["recent"]["generatedAt"], "keeps its real age");
            let _ = profiles.load("ada").wait_for(Option::is_some).await;
        }
        let old = profiles.get("ada").await.unwrap();
        assert_eq!(old["rank"], good["rank"]);
        // GitHub said 40 seconds; nothing is asked before that.
        assert!(old["retryInMs"].as_u64().unwrap() > 30_000);
        let asked = mock.asked.load(Ordering::SeqCst);
        profiles.get("ada").await.unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        assert_eq!(mock.asked.load(Ordering::SeqCst), asked);
        assert!(!std::fs::read_to_string(dir.join("profile-ada.json")).unwrap().contains("missing"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn a_refused_search_without_history_shows_no_grade() {
        for part in ["type%3Apr", "type%3Aissue", "reviewed-by", "search/commits"] {
            let (mock, github) = mock().await;
            *mock.refuse.lock().unwrap() = part;
            let dir = dir("none");
            let profiles = Profiles::new(github);
            profiles.store.keep_in(dir.clone());
            for _ in 0..2 {
                let stats = profiles.get("Ada").await.unwrap();
                assert!(stats["rank"].is_null(), "{part}: {}", stats["rank"]);
                assert_eq!(stats["updating"], true);
            }
            assert_eq!(mock.searches.load(Ordering::SeqCst), 4, "no more searches after a refusal");
            assert!(!dir.exists(), "an incomplete result is not saved");
        }
    }

    #[tokio::test]
    async fn only_the_contributed_lookup_may_fail() {
        let (mock, github) = mock().await;
        *mock.refuse.lock().unwrap() = "commenter";
        let stats = Profiles::new(github).get("Ada").await.unwrap();
        assert_eq!((&stats["updating"], &stats["contributedTo"]), (&json!(false), &Value::Null));
        assert!(stats["rank"]["level"].is_string());
    }

    #[tokio::test]
    async fn concurrent_loads_make_one_set_of_requests() {
        let (mock, github) = mock().await;
        let profiles = Profiles::new(github);
        let (a, b, c) = tokio::join!(profiles.get("Ada"), profiles.get("ada"), profiles.get("ADA"));
        assert_eq!(a.unwrap()["rank"], b.unwrap()["rank"]);
        assert!(c.is_ok());
        // Profile, repositories, calendar, and 4 + 2 + 2 searches.
        assert_eq!(mock.asked.load(Ordering::SeqCst), 11);
    }

    #[test]
    fn reads_when_github_wants_to_be_asked_again() {
        let headers = |pairs: &[(&'static str, &'static str)]| {
            pairs.iter().map(|(k, v)| (reqwest::header::HeaderName::from_static(k), reqwest::header::HeaderValue::from_static(v))).collect()
        };
        assert_eq!(refused_until(403, &headers(&[("retry-after", "30")]), 1000), Some(31_000));
        assert_eq!(refused_until(403, &headers(&[("x-ratelimit-remaining", "0"), ("x-ratelimit-reset", "90")]), 1000), Some(91_000));
        assert_eq!(refused_until(429, &headers(&[]), 1000), Some(61_000));
        assert_eq!(refused_until(200, &headers(&[("x-ratelimit-remaining", "7")]), 1000), None);
        assert!(total_count(&json!({ "total_count": 0, "incomplete_results": true })).is_err());
        assert_eq!(total_count(&json!({ "total_count": 0, "incomplete_results": false })), Ok(0));
    }
}
