mod cache;
mod cards;
mod commands;
mod github;
mod signals;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};

/// Real desktop glass on Windows: blur the desktop behind the widget and clip
/// the window to the same rounded shape the card draws in CSS.
#[cfg(target_os = "windows")]
pub(crate) fn strip_caption(window: &tauri::WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, SetWindowTextW, GWL_STYLE,
        SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_CAPTION, WS_MAXIMIZEBOX,
        WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
    };
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            use windows::Win32::Graphics::Dwm::{
                DwmSetWindowAttribute, DWMNCRP_DISABLED, DWMWA_NCRENDERING_POLICY,
            };
            let policy = DWMNCRP_DISABLED;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_NCRENDERING_POLICY,
                &policy as *const _ as *const core::ffi::c_void,
                std::mem::size_of_val(&policy) as u32,
            );
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let mask = (WS_CAPTION.0
                | WS_THICKFRAME.0
                | WS_SYSMENU.0
                | WS_MINIMIZEBOX.0
                | WS_MAXIMIZEBOX.0) as isize;
            SetWindowLongPtrW(hwnd, GWL_STYLE, (style & !mask) | WS_POPUP.0 as isize);
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
            );
            // Force the non-client surface to repaint and leave no caption
            // text on the frameless widget.
            let _ = SetWindowTextW(hwnd, windows::core::w!(""));
        }
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn apply_widget_region(window: &tauri::WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        let size = window.outer_size().unwrap_or_default();
        let scale = window.scale_factor().unwrap_or(1.0);
        // Must match --radius in widget.html: clamp(24px, 7.2vw, 44px).
        let css_width = size.width as f64 / scale;
        let radius_css = (css_width * 0.072).clamp(24.0, 44.0);
        // CreateRoundRectRgn takes the width/height of the corner ellipse, so
        // the value is twice the radius the CSS card draws. Passing the radius
        // directly left four tinted wedges outside the card's rounded corners.
        let ellipse = (radius_css * scale * 2.0) as i32;
        unsafe {
            let region = windows::Win32::Graphics::Gdi::CreateRoundRectRgn(
                0,
                0,
                size.width as i32 + 1,
                size.height as i32 + 1,
                ellipse,
                ellipse,
            );
            if !region.is_invalid() {
                let _ =
                    windows::Win32::Graphics::Gdi::SetWindowRgn(hwnd, Some(region), true);
            }
        }
    }
}

pub(crate) fn style_widget(window: &tauri::WebviewWindow) {
    // Config is not enough on Windows once the window is transparent and
    // region-clipped; force the non-client frame off at runtime.
    let _ = window.set_decorations(false);
    let _ = window.set_shadow(false);
    let _ = window.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    strip_caption(window);
    apply_widget_material(window);
    #[cfg(target_os = "windows")]
    apply_widget_region(window);
}

/// Force a real resize so WebView2 recomputes its surface. Without it the
/// first frame keeps the bounds from window creation, leaving a band of stale
/// window chrome along the top edge until something resizes the window.
pub(crate) fn nudge_widget_bounds(window: &tauri::WebviewWindow) {
    if let Ok(size) = window.inner_size() {
        let width = size.width.max(2);
        let height = size.height.max(2);
        let _ = window.set_size(tauri::PhysicalSize::new(width + 1, height));
        let _ = window.set_size(tauri::PhysicalSize::new(width, height));
    }
}

/// The same nudge with the two steps spaced far enough apart to be separate
/// window messages. Back-to-back they are coalesced into no change at all,
/// which is why the synchronous version alone never fixed the band.
pub(crate) async fn nudge_widget_bounds_async(window: &tauri::WebviewWindow) {
    if let Ok(size) = window.inner_size() {
        let width = size.width.max(2);
        let height = size.height.max(2);
        let delta: u32 = std::env::var("CW_NUDGE_PX")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(8);
        let _ = window.set_size(tauri::PhysicalSize::new(width, height + delta));
        tokio::time::sleep(std::time::Duration::from_millis(40)).await;
        let _ = window.set_size(tauri::PhysicalSize::new(width, height));
    }
}

fn apply_widget_material(window: &tauri::WebviewWindow) {
    if std::env::var("CW_NO_BLUR").is_ok() {
        return;
    }
    let choice = std::env::var("CW_MATERIAL").unwrap_or_else(|_| "none".to_string());
    match choice.as_str() {
        "none" => {}
        "blur" => {
            let _ = window_vibrancy::apply_blur(window, Some((8, 14, 10, 54)));
        }
        "acrylic" => {
            let _ = window_vibrancy::apply_acrylic(window, Some((8, 14, 10, 74)));
        }
        "dwm" => {
            #[cfg(target_os = "windows")]
            if let Ok(hwnd) = window.hwnd() {
                use windows::Win32::Graphics::Dwm::{
                    DwmSetWindowAttribute, DWMWINDOWATTRIBUTE,
                };
                unsafe {
                    let dark: i32 = 1;
                    let _ = DwmSetWindowAttribute(
                        hwnd,
                        DWMWINDOWATTRIBUTE(20),
                        &dark as *const _ as *const core::ffi::c_void,
                        4,
                    );
                    let kind: i32 = 3;
                    let _ = DwmSetWindowAttribute(
                        hwnd,
                        DWMWINDOWATTRIBUTE(38),
                        &kind as *const _ as *const core::ffi::c_void,
                        4,
                    );
                }
            }
        }
        _ => {
            // Kept as an escape hatch. On current Windows 11 builds every one
            // of these materials resolves to a flat opaque sheet behind a
            // transparent, region-clipped window, which is why the widget
            // draws its own glass instead.
            let _ = window_vibrancy::apply_mica(window, Some(true));
        }
    }
}

/// Show the floating mini window, or hide it when already visible.
pub fn toggle_widget_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("widget") {
        if window.is_visible()? {
            window.hide()?;
        } else {
            #[cfg(target_os = "windows")]
            {
                nudge_widget_bounds(&window);
                style_widget(&window);
                // Paint the card only once the surface is right; the page
                // fades it in when we say so.
                let _ = window.eval("window.__CW_WIDGET_HIDE__ && window.__CW_WIDGET_HIDE__()");
            }
            window.show()?;
            #[cfg(target_os = "windows")]
            {
                // WebView2 only recomputes the surface while it is actually
                // painting, so the resize has to land after the window is up.
                let handle = window.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    let delay = std::env::var("CW_REVEAL_DELAY_MS")
                        .ok()
                        .and_then(|value| value.parse().ok())
                        .unwrap_or(550u64);
                    tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                    if let Some(w) = handle.get_webview_window("widget") {
                        nudge_widget_bounds_async(&w).await;
                        style_widget(&w);
                        let _ = w.eval(
                            "window.__CW_WIDGET_REVEAL__ && window.__CW_WIDGET_REVEAL__()",
                        );
                    }
                    // A page that finished loading after that point is still
                    // safe to show: the surface is correct by now.
                    tokio::time::sleep(std::time::Duration::from_millis(900)).await;
                    if let Some(w) = handle.get_webview_window("widget") {
                        let _ = w.eval(
                            "window.__CW_WIDGET_REVEAL__ && window.__CW_WIDGET_REVEAL__()",
                        );
                    }
                });
            }
            window.set_focus()?;
        }
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::api_json,
            commands::api_svg,
            commands::public_base_url,
            commands::open_external,
            commands::toggle_widget,
            commands::close_widget,
            commands::check_update,
            commands::install_update,
            commands::fit_widget,
            commands::resize_widget,
            commands::polish_widget,
            commands::set_widget_always_on_top,
        ])
        .setup(|app| {
            let widget_query = std::env::var("CW_WIDGET_QUERY").unwrap_or_default();
            let widget_url = if widget_query.is_empty() {
                "widget.html".to_string()
            } else {
                format!("widget.html?{}", widget_query)
            };
            let widget = tauri::WebviewWindowBuilder::new(
                app,
                "widget",
                tauri::WebviewUrl::App(widget_url.into()),
            )
            .title("Commit Warrior Widget")
            .inner_size(380.0, 380.0)
            .min_inner_size(260.0, 260.0)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()?;

            #[cfg(target_os = "windows")]
            style_widget(&widget);

            // WebView2 restores the surface it created at window creation when
            // the window's activation changes, which brings the stale strip
            // back every time the widget loses or regains focus. Re-assert the
            // frameless presentation on any focus change.
            #[cfg(target_os = "windows")]
            {
                let handle = app.handle().clone();
                widget.on_window_event(move |event| {
                    if !matches!(event, tauri::WindowEvent::Focused(_)) {
                        return;
                    }
                    let handle = handle.clone();
                    tauri::async_runtime::spawn(async move {
                        let delay = std::env::var("CW_FOCUS_SETTLE_MS")
                            .ok()
                            .and_then(|value| value.parse().ok())
                            .unwrap_or(120u64);
                        tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                        if let Some(w) = handle.get_webview_window("widget") {
                            if w.is_visible().unwrap_or(false) {
                                nudge_widget_bounds_async(&w).await;
                                style_widget(&w);
                            }
                        }
                    });
                });
            }

            // Debug: CW_WIDGET_OPEN=1 opens at launch, or a number of
            // milliseconds to mimic opening the widget later from the tray.
            if let Ok(value) = std::env::var("CW_WIDGET_OPEN") {
                let delay: u64 = value.parse().unwrap_or(0);
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if delay > 0 {
                        tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                    }
                    let _ = toggle_widget_window(&handle);
                });
            }

            let widget_item =
                MenuItem::with_id(app, "toggle-widget", "Toggle widget", true, None::<&str>)?;
            let main_item = MenuItem::with_id(
                app,
                "show-main",
                "Show Commit Warrior",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&widget_item, &main_item, &quit_item])?;

            let _tray = TrayIconBuilder::with_id("cw-tray")
                .tooltip("Commit Warrior")
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle-widget" => {
                        let _ = toggle_widget_window(app);
                    }
                    "show-main" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        let _ = toggle_widget_window(app);
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Commit Warrior");
}
