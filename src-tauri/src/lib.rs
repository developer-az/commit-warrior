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
pub(crate) fn strip_caption(window: &tauri::Window) {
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
pub(crate) fn apply_widget_region(window: &tauri::Window) {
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

pub(crate) fn style_widget(window: &tauri::Window) {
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

fn apply_widget_material(window: &tauri::Window) {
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
    if let Some(window) = app.get_window("widget") {
        if window.is_visible()? {
            window.hide()?;
        } else {
            #[cfg(target_os = "windows")]
            style_widget(&window);
            window.show()?;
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
            commands::start_widget_drag,
        ])
        .setup(|app| {
            let widget_query = std::env::var("CW_WIDGET_QUERY").unwrap_or_default();
            let widget_url = if widget_query.is_empty() {
                "widget.html".to_string()
            } else {
                format!("widget.html?{}", widget_query)
            };
            let widget = tauri::window::WindowBuilder::new(app, "widget")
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

            // Strip the caption *before* the webview exists. Tauri still
            // creates the window with WS_CAPTION even when decorations are
            // off, and the webview takes its first bounds from the client
            // rect — attaching it first leaves a permanent caption-height
            // offset at the top of the card.
            #[cfg(target_os = "windows")]
            {
                strip_caption(&widget);
                apply_widget_region(&widget);
            }
            style_widget(&widget);

            let _widget_webview = widget.add_child(
                tauri::webview::WebviewBuilder::new(
                    "widget-view",
                    tauri::WebviewUrl::App(widget_url.into()),
                ),
                tauri::LogicalPosition::new(0.0, 0.0),
                tauri::LogicalSize::new(380.0, 380.0),
            )?;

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
