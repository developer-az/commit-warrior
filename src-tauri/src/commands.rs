use crate::{cards, github, toggle_widget_window};
use chrono::Utc;
use serde_json::{json, Value};
use tauri::Manager;

#[tauri::command]
pub async fn api_json(username: String) -> Result<Value, String> {
    let stats = github::fetch_user_stats(&username).await?;
    let has_calendar = stats
        .get("calendar")
        .and_then(Value::as_array)
        .map(|days| !days.is_empty())
        .unwrap_or(false);
    let mut result = stats;
    if let Value::Object(map) = &mut result {
        map.insert(
            "servedAt".to_string(),
            json!(Utc::now().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()),
        );
        map.insert("hasCalendar".to_string(), json!(has_calendar));
    }
    Ok(result)
}

#[tauri::command]
pub async fn api_svg(
    kind: String,
    username: String,
    options: Option<Value>,
) -> Result<String, String> {
    let stats = github::fetch_user_stats(&username).await?;
    let options = options.unwrap_or_else(|| json!({}));
    let svg = match kind.as_str() {
        "stats" => cards::render_stats(&stats, &options),
        "langs" | "top-langs" => cards::render_languages(&stats, &options),
        "streak" => cards::render_streak(&stats, &options),
        "graph" => cards::render_graph(&stats, &options),
        "activity" => cards::render_activity(&stats, &options),
        "milestones" => cards::render_milestones(&stats, &options),
        other => return Err(format!("Unknown card type: {}", other)),
    };
    Ok(svg)
}

#[tauri::command]
pub fn public_base_url() -> String {
    std::env::var("PUBLIC_BASE_URL")
        .unwrap_or_else(|_| "https://commit-warrior.vercel.app".to_string())
}

#[derive(serde::Serialize)]
pub struct UpdateStatus {
    pub available: bool,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub current: String,
}

#[tauri::command]
pub async fn check_update(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    use tauri_plugin_updater::UpdaterExt;
    let current = app.package_info().version.to_string();
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await {
        Ok(Some(update)) => Ok(UpdateStatus {
            available: true,
            version: Some(update.version.clone()),
            notes: update.body.clone(),
            current,
        }),
        Ok(None) => Ok(UpdateStatus {
            available: false,
            version: None,
            notes: None,
            current,
        }),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
pub async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|e| e.to_string())?;
    if let Some(update) = updater.check().await.map_err(|e| e.to_string())? {
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        app.restart();
    }
    Ok(())
}

#[tauri::command]
pub fn fit_widget(
    window: tauri::Window,
    width: f64,
    height: f64,
) -> Result<(), String> {
    apply_widget_size(&window, width, height)?;
    #[cfg(target_os = "windows")]
    crate::style_widget(&window);
    Ok(())
}

/// The webview is a child of the widget window with explicit bounds, so it does
/// not follow the window on its own; both have to be sized together.
fn apply_widget_size(
    window: &tauri::Window,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let w = width.max(1.0) as u32;
    let h = height.max(1.0) as u32;
    window
        .set_size(tauri::PhysicalSize::new(w, h))
        .map_err(|e| e.to_string())?;
    if let Some(webview) = window.app_handle().get_webview("widget-view") {
        let _ = webview.set_size(tauri::PhysicalSize::new(w, h));
    }
    Ok(())
}

/// Cheap resize used while a drag is in flight: only the rounded region needs
/// to follow the new bounds.
#[tauri::command]
pub fn resize_widget(
    window: tauri::Window,
    width: f64,
    height: f64,
) -> Result<(), String> {
    apply_widget_size(&window, width, height)?;
    #[cfg(target_os = "windows")]
    crate::apply_widget_region(&window);
    Ok(())
}

/// Restore the frameless, transparent, region-clipped presentation after a
/// resize.
#[tauri::command]
pub fn polish_widget(window: tauri::Window) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    crate::style_widget(&window);
    Ok(())
}

#[tauri::command]
pub fn set_widget_always_on_top(window: tauri::Window, on: bool) -> Result<(), String> {
    window
        .set_always_on_top(on)
        .map_err(|e| e.to_string())
}

/// Drag the widget from anywhere on the card. Going through a command avoids
/// relying on the window-permission path from inside a child webview.
#[tauri::command]
pub fn start_widget_drag(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_widget(app: tauri::AppHandle) -> Result<(), String> {
    toggle_widget_window(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn close_widget(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("widget") {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http(s) links are allowed".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
