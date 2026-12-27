//! What is known about each profile. The last complete result is kept in memory and on
//! disk (public profile data only), however old it is. A result with missing parts never
//! replaces it, and is only shown when there is nothing better.

use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

pub const FRESH_MS: u64 = 30 * 60 * 1000;
const FILES: usize = 20;

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

#[derive(Clone, Default)]
pub struct Entry {
    pub complete: Option<Value>,
    fetched_at: u64,
    /// Shown while there is no complete result.
    pub partial: Option<Value>,
    /// Not worth asking GitHub again before this moment.
    pub retry_at: u64,
}
impl Entry {
    pub fn is_fresh(&self) -> bool {
        // A clock that was set back must not keep a result fresh for ever.
        let now = now_ms();
        self.complete.is_some() && now >= self.fetched_at && now - self.fetched_at < FRESH_MS
    }
}

#[derive(Default)]
pub struct Store {
    entries: Mutex<HashMap<String, Entry>>,
    dir: Mutex<Option<PathBuf>>,
}

impl Store {
    pub fn keep_in(&self, dir: PathBuf) {
        *self.dir.lock().unwrap() = Some(dir);
    }

    /// `login` is a valid GitHub name in lower case, so it is safe in a file name.
    pub fn get(&self, login: &str) -> Entry {
        let mut entries = self.entries.lock().unwrap();
        if let Some(entry) = entries.get(login) {
            return entry.clone();
        }
        let dir = self.dir.lock().unwrap().clone();
        let entry = dir.and_then(|dir| read(&file(&dir, login))).unwrap_or_default();
        entries.insert(login.to_string(), entry.clone());
        entry
    }

    pub fn complete(&self, login: &str, stats: Value) {
        let entry = Entry { complete: Some(stats), fetched_at: now_ms(), ..Entry::default() };
        if let Some(dir) = self.dir.lock().unwrap().as_deref() {
            if let Err(error) = write(dir, login, &entry) {
                eprintln!("could not save the profile: {error}");
            }
        }
        self.entries.lock().unwrap().insert(login.to_string(), entry);
    }

    pub fn failed(&self, login: &str, partial: Option<Value>, retry_at: u64) {
        let mut entry = self.get(login);
        entry.partial = partial.or(entry.partial);
        entry.retry_at = retry_at;
        self.entries.lock().unwrap().insert(login.to_string(), entry);
    }
}

fn file(dir: &Path, login: &str) -> PathBuf {
    dir.join(format!("profile-{login}.json"))
}

fn read(path: &Path) -> Option<Entry> {
    let mut saved: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    let stats = saved["stats"].take();
    stats["rank"]["level"].as_str()?;
    Some(Entry { complete: Some(stats), fetched_at: saved["fetchedAt"].as_u64()?, ..Entry::default() })
}

fn write(dir: &Path, login: &str, entry: &Entry) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    // Written aside first, so a crash cannot leave half a file.
    let aside = dir.join(format!("profile-{login}.tmp"));
    let saved = json!({ "fetchedAt": entry.fetched_at, "stats": entry.complete });
    std::fs::write(&aside, serde_json::to_vec(&saved)?)?;
    std::fs::rename(&aside, file(dir, login))?;
    let mut files: Vec<_> = std::fs::read_dir(dir)?
        .flatten()
        .filter_map(|f| Some((f.metadata().ok()?.modified().ok()?, f.path())))
        .collect();
    files.sort();
    for (_, old) in files.iter().rev().skip(FILES) {
        let _ = std::fs::remove_file(old);
    }
    Ok(())
}
