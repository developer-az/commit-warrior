use crate::{cards, github, toggle_pet_window, toggle_widget_window};
use chrono::Utc;
use serde_json::{json, Value};
use tauri::Manager;

#[tauri::command]
pub async fn api_json(app: tauri::AppHandle, username: String) -> Result<Value, String> {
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
    #[cfg(target_os = "macos")]
    crate::pet::tell(&app, result.clone());
    #[cfg(not(target_os = "macos"))]
    let _ = app;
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
    if matches!(kind.as_str(), "streak" | "graph" | "activity") {
        if let Some(error) = stats["calendarError"].as_str() {
            return Err(error.to_string()); // as on the website; not a card full of zeros
        }
    }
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
    #[cfg(target_os = "macos")]
    return crate::macos::size_widget(window, width, height);

    #[cfg(not(target_os = "macos"))]
    {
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
    #[cfg(not(target_os = "windows"))]
    let _ = window;
    Ok(())
}

#[tauri::command]
pub async fn set_widget_appearance(
    window: tauri::Window,
    appearance: String,
) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        if window.label() != "widget" || !matches!(appearance.as_str(), "tinted" | "clear" | "color")
        {
            return Err("Invalid widget appearance".into());
        }
        let (sender, receiver) = tokio::sync::oneshot::channel();
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                let _ = sender.send(crate::macos::set_widget_material(&target, &appearance));
            })
            .map_err(|e| e.to_string())?;
        receiver.await.map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, appearance);
        Ok(false)
    }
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
    #[cfg(target_os = "macos")]
    {
        let target = window.clone();
        return window
            .run_on_main_thread(move || crate::macos::start_drag(&target))
            .map_err(|e| e.to_string());
    }
    #[cfg(not(target_os = "macos"))]
    window.start_dragging().map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn pet_primary_button_down(webview: tauri::Webview) -> Option<bool> {
    if webview.label() != "pet-view" {
        return None;
    }
    #[cfg(windows)]
    {
        use windows::Win32::UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON},
        };
        // GetAsyncKeyState reports physical buttons, regardless of Windows swaps.
        let primary = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
        let key = if primary { VK_RBUTTON } else { VK_LBUTTON };
        return Some(unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0);
    }
    #[cfg(not(windows))]
    None
}

#[tauri::command]
pub fn toggle_widget(app: tauri::AppHandle) -> Result<(), String> {
    toggle_widget_window(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn close_widget(app: tauri::AppHandle) -> Result<(), String> {
    // get_window, not get_webview_window: the widget is a plain Window with
    // a child webview (like the pet), so the webview-window lookup returns
    // None and the close button silently did nothing while reporting Ok.
    if let Some(window) = app.get_window("widget") {
        crate::hide_widget(&window).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn toggle_pet(app: tauri::AppHandle) -> Result<(), String> {
    toggle_pet_window(&app).map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
/// Called by pet.js once its first frame is painted; showing earlier flashes
/// WebView2's opaque backing as a box behind the sprite.
#[tauri::command]
pub fn reveal_pet(app: tauri::AppHandle) -> Result<(), String> {
    crate::set_initial_pet_visibility(&app, true).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn hide_pet(app: tauri::AppHandle, webview: tauri::Webview) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let _ = webview;
    #[cfg(not(target_os = "macos"))]
    if webview.label() == "pet-view" {
        // A delayed storage event must not undo an explicit show from the tray or widget.
        return crate::set_initial_pet_visibility(&app, false).map_err(|e| e.to_string());
    }
    crate::set_pet_visible(&app, false).map_err(|e| e.to_string())
}

/// Explicit show (the widget's pet toggle used a blind toggle, which
/// desynced whenever the pet window's visibility and the stored setting
/// disagreed — e.g. shown from the tray while the setting said off).
#[tauri::command]
pub fn show_pet(app: tauri::AppHandle) -> Result<(), String> {
    crate::set_pet_visible(&app, true).map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
/// Roaming step: move the pet by a physical-pixel delta, clamped to his
/// monitor's work area. Returns the new geometry and whether he moved.
#[tauri::command]
pub fn move_pet(app: tauri::AppHandle, dx: i32, dy: i32) -> Result<Value, String> {
    let Some(window) = app.get_window("pet") else {
        return Ok(json!({ "moved": false, "x": 0, "y": 0, "w": 0, "h": 0 }));
    };
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let center = tauri::PhysicalPosition::new(
        pos.x + size.width as i32 / 2,
        pos.y + size.height as i32 / 2,
    );
    let monitor = app
        .monitor_from_point(center.x as f64, center.y as f64)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    let (mut x, mut y) = (pos.x.saturating_add(dx), pos.y.saturating_add(dy));
    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let min_x = area.position.x;
        let min_y = area.position.y;
        let max_x = area.position.x + area.size.width as i32 - size.width as i32;
        let max_y = area.position.y + area.size.height as i32 - size.height as i32;
        x = x.clamp(min_x, max_x.max(min_x));
        y = y.clamp(min_y, max_y.max(min_y));
    }
    let moved = x != pos.x || y != pos.y;
    if moved {
        window
            .set_position(tauri::PhysicalPosition::new(x, y))
            .map_err(|e| e.to_string())?;
    }
    Ok(json!({
        "moved": moved,
        "x": x,
        "y": y,
        "w": size.width,
        "h": size.height,
    }))
}

#[cfg(not(target_os = "macos"))]
/// Visible windows the pet can walk/climb on, as physical-screen
/// `[left, right, topY, bottomY]` quadruples, plus the work area as
/// `[x, y, w, h]`. Windows covering most of the screen (desktop, fullscreen
/// apps) and our own windows are excluded — he walks on tabs, not the sky.
#[tauri::command]
pub fn pet_shelves(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(windows)]
    let shelves;
    #[cfg(windows)]
    {
        use windows::core::BOOL;
        use windows::Win32::Foundation::{HWND, LPARAM};
        use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumWindows, GetWindowRect, GetWindowThreadProcessId, IsWindowVisible,
        };

        struct Ctx {
            own_pid: u32,
            screen_w: i32,
            screen_h: i32,
            out: Vec<(i32, i32, i32, i32)>,
        }
        unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut Ctx);
            unsafe {
                // GetWindowThreadProcessId with a NULL out-param returns the
                // THREAD id, never the process id — passing None here made
                // the own-window exclusion a no-op, so the pet's own window
                // showed up as a shelf and he spent his walks climbing
                // himself to the top of the screen. Pass a real out-param.
                let mut pid: u32 = 0;
                let _thread_id = GetWindowThreadProcessId(hwnd, Some(&mut pid as *mut u32));
                if !IsWindowVisible(hwnd).as_bool() || pid == ctx.own_pid {
                    return BOOL(1);
                }
                let mut rect = windows::Win32::Foundation::RECT::default();
                if GetWindowRect(hwnd, &mut rect).is_err() {
                    return BOOL(1);
                }
                let w = rect.right - rect.left;
                let h = rect.bottom - rect.top;
                if w < 140 || h < 36 || w > (ctx.screen_w as f64 * 0.92) as i32 || h > (ctx.screen_h as f64 * 0.92) as i32 {
                    return BOOL(1);
                }
                let mut cloaked: u32 = 0;
                if DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_CLOAKED,
                    &mut cloaked as *mut u32 as *mut core::ffi::c_void,
                    std::mem::size_of::<u32>() as u32,
                )
                .is_ok()
                    && cloaked != 0
                {
                    return BOOL(1);
                }
                ctx.out.push((rect.left, rect.right, rect.top, rect.bottom));
            }
            BOOL(1)
        }

        let (screen_w, screen_h) = app
            .primary_monitor()
            .ok()
            .flatten()
            .map(|m| (m.size().width as i32, m.size().height as i32))
            .unwrap_or((1920, 1080));
        let mut ctx = Ctx {
            own_pid: std::process::id(),
            screen_w,
            screen_h,
            out: Vec::new(),
        };
        let _ = unsafe {
            EnumWindows(
                Some(collect),
                LPARAM(&mut ctx as *mut Ctx as isize),
            )
        };
        shelves = ctx.out;
    }

    let monitor = app
        .primary_monitor()
        .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    let shelves: Vec<(i32, i32, i32, i32)> = Vec::new();
    let work = monitor
        .map(|m| {
            let wa = m.work_area();
            (
                wa.position.x,
                wa.position.y,
                wa.size.width as i32,
                wa.size.height as i32,
            )
        })
        .unwrap_or((0, 0, 1920, 1080));
    Ok(json!({ "shelves": shelves, "work": work }))
}

/// Clicking the pet toggles the widget, anchored above-right
/// whenever there is room, otherwise clamped inside his monitor's work area.
#[tauri::command]
pub fn open_widget_from_pet(app: tauri::AppHandle) -> Result<(), String> {
    let Some(widget) = app.get_window("widget") else {
        return Ok(());
    };
    if widget.is_visible().unwrap_or(false) {
        crate::hide_widget(&widget).map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        crate::macos::anchor_widget(&widget);
        crate::add_widget_view(&widget).map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let widget_size = widget.outer_size().unwrap_or_default();
        let mut x = 0i32;
        let mut y = 0i32;
        if let Some(pet) = app.get_window("pet") {
            if let (Ok(ppos), Ok(psize)) = (pet.outer_position(), pet.outer_size()) {
                // Right-align with the pet, sit 12px above him.
                x = ppos.x + psize.width as i32 - widget_size.width as i32;
                y = ppos.y - widget_size.height as i32 - 12;
                let anchor = tauri::PhysicalPosition::new(ppos.x, ppos.y);
                let monitor = app
                    .monitor_from_point(anchor.x as f64, anchor.y as f64)
                    .ok()
                    .flatten()
                    .or_else(|| app.primary_monitor().ok().flatten());
                if let Some(monitor) = monitor {
                    let mpos = monitor.position();
                    let msize = monitor.size();
                    let margin = 8i32;
                    x = x.clamp(
                        mpos.x + margin,
                        (mpos.x + msize.width as i32 - widget_size.width as i32 - margin)
                            .max(mpos.x + margin),
                    );
                    y = y.clamp(
                        mpos.y + margin,
                        (mpos.y + msize.height as i32 - widget_size.height as i32 - margin)
                            .max(mpos.y + margin),
                    );
                }
            }
        }
        let _ = widget.set_position(tauri::PhysicalPosition::new(x, y));
        crate::style_widget(&widget);
    }
    widget.show().map_err(|e| e.to_string())?;
    widget.set_focus().map_err(|e| e.to_string())?;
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
