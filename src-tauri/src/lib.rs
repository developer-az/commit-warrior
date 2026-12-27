mod cache;
mod cards;
mod commands;
mod github;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod pet;
mod signals;

#[cfg(not(target_os = "macos"))]
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};
#[cfg(not(target_os = "macos"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};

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
            // No DWM corner preference here: on this frameless popup it made
            // DWM draw its own border arc outside the card's CSS curve.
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

/// When a window gains or loses focus, Windows paints its title bar, even over a window
/// that has none: a white bar above the pet as soon as the widget opened. An lparam of
/// -1 is the documented way to say that there is nothing to paint.
#[cfg(target_os = "windows")]
fn never_paint_title_bar(window: &tauri::Window) {
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::{
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::WM_NCACTIVATE,
    };
    unsafe extern "system" fn handle(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _: usize,
        _: usize,
    ) -> LRESULT {
        let lparam = if message == WM_NCACTIVATE { LPARAM(-1) } else { lparam };
        unsafe { DefSubclassProc(window, message, wparam, lparam) }
    }
    if let Ok(hwnd) = window.hwnd() {
        let _ = unsafe { SetWindowSubclass(hwnd, Some(handle), 1, 0) };
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn apply_widget_region(window: &tauri::Window) {
    if let Ok(hwnd) = window.hwnd() {
        let size = window.outer_size().unwrap_or_default();
        let scale = window.scale_factor().unwrap_or(1.0);
        // Must match --radius in widget.html: clamp(28px, 9vw, 52px), where the
        // vw unit is the *child webview's* viewport. Deriving the radius from
        // the window's outer size instead produced a second, tighter arc at
        // every corner (window scale ≠ webview scale under mixed DPI).
        let mut css_width = size.width as f64 / scale;
        if let Some(webview) = window.app_handle().get_webview("widget-view") {
            if let Ok(bounds) = webview.bounds() {
                css_width = match bounds.size {
                    tauri::Size::Physical(size) => size.width as f64 / scale,
                    tauri::Size::Logical(size) => size.width,
                };
            }
        }
        let radius_css = (css_width * 0.09).clamp(28.0, 52.0);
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
    #[cfg(target_os = "windows")]
    {
        strip_caption(window);
        apply_widget_material(window);
        apply_widget_region(window);
    }
    #[cfg(not(target_os = "macos"))]
    pin_webview(window, "widget-view");
}

/// The child webview has explicit bounds and does not follow the window.
/// Re-pin it to the window's outer size every time the shell is polished so a
/// resize/focus cycle cannot leave it offset (which reads as square corners
/// and a caption strip along the top of the card).
#[cfg(not(target_os = "macos"))]
fn pin_webview(window: &tauri::Window, view: &str) {
    if let Ok(size) = window.outer_size() {
        if let Some(webview) = window.app_handle().get_webview(view) {
            let _ = webview.set_size(size);
            let _ = webview.set_position(tauri::PhysicalPosition::new(0, 0));
        }
    }
}

#[cfg(target_os = "windows")]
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

/// Bring the main window back, building it again from tauri.conf.json when it
/// was closed.
pub(crate) fn show_main_window(app: &AppHandle) {
    let window = app.get_webview_window("main").or_else(|| {
        let config = app.config().app.windows.first()?;
        let built = tauri::WebviewWindowBuilder::from_config(app, config).ok()?.build().ok()?;
        #[cfg(target_os = "macos")]
        if let Some(window) = app.get_window("main") {
            macos::restore_frame(&window);
        }
        Some(built)
    });
    if let Some(window) = window {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The widget's page. On macOS it is only loaded while the widget is in use.
pub(crate) fn add_widget_view(widget: &tauri::Window) -> tauri::Result<()> {
    if widget.app_handle().get_webview("widget-view").is_some() {
        return Ok(());
    }
    let widget_query = std::env::var("CW_WIDGET_QUERY").unwrap_or_default();
    let widget_url = if widget_query.is_empty() {
        "widget.html".to_string()
    } else {
        format!("widget.html?{}", widget_query)
    };
    let widget_view = tauri::webview::WebviewBuilder::new(
        "widget-view",
        tauri::WebviewUrl::App(widget_url.into()),
    );
    #[cfg(target_os = "macos")]
    let widget_view = widget_view
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .initialization_script("window.__CW_MAC_WIDGET__ = true;")
        .auto_resize();
    let size = widget
        .inner_size()?
        .to_logical::<f64>(widget.scale_factor()?);
    #[cfg(not(target_os = "macos"))]
    let size = {
        let _ = size;
        tauri::LogicalSize::new(380.0, 380.0)
    };
    widget.add_child(widget_view, tauri::LogicalPosition::new(0.0, 0.0), size)?;
    Ok(())
}

/// Hide the widget. On macOS its page is let go when it stays hidden.
pub(crate) fn hide_widget(widget: &tauri::Window) -> tauri::Result<()> {
    widget.hide()?;
    #[cfg(target_os = "macos")]
    {
        let widget = widget.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(180)).await;
            let window = widget.clone();
            let _ = widget.run_on_main_thread(move || {
                if !window.is_visible().unwrap_or(true) {
                    if let Some(view) = window.app_handle().get_webview("widget-view") {
                        let _ = view.close();
                    }
                }
            });
        });
    }
    Ok(())
}

/// Show the floating mini window, or hide it when already visible.
pub fn toggle_widget_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_window("widget") {
        if window.is_visible()? {
            hide_widget(&window)?;
        } else {
            #[cfg(target_os = "macos")]
            add_widget_view(&window)?;
            #[cfg(target_os = "windows")]
            style_widget(&window);
            window.show()?;
            window.set_focus()?;
        }
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub(crate) fn set_pet_visible(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    pet::set_on(app, visible);
    Ok(())
}
#[cfg(target_os = "macos")]
pub fn toggle_pet_window(app: &AppHandle) -> tauri::Result<()> {
    set_pet_visible(app, !pet::is_on())
}

/// The pet lives or dies by transparency: force the window background fully
/// transparent (WebView2 paints an opaque backing otherwise — a visible box
/// behind the sprite) and keep the frameless popup style, mirroring the widget.
#[cfg(not(target_os = "macos"))]
pub(crate) fn style_pet(window: &tauri::Window) {
    let _ = window.set_decorations(false);
    let _ = window.set_shadow(false);
    let _ = window.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    #[cfg(target_os = "windows")]
    strip_caption(window);
    pin_webview(window, "pet-view");
}

#[cfg(not(target_os = "macos"))]
#[derive(Clone, Copy, PartialEq, Eq)]
enum PetStartup {
    Pending,
    Revealed,
    Finished,
}

#[cfg(not(target_os = "macos"))]
impl PetStartup {
    fn accept(&mut self, visible: bool) -> bool {
        if *self == Self::Finished || (visible && *self == Self::Revealed) {
            return false;
        }
        *self = if visible { Self::Revealed } else { Self::Finished };
        true
    }
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn set_initial_pet_visibility(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let accepted = app
        .state::<Mutex<PetStartup>>()
        .lock()
        .unwrap()
        .accept(visible);
    if accepted {
        apply_pet_visibility(app, visible)?;
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn set_pet_visible(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    *app.state::<Mutex<PetStartup>>().lock().unwrap() = PetStartup::Finished;
    apply_pet_visibility(app, visible)
}

#[cfg(not(target_os = "macos"))]
fn apply_pet_visibility(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    if let (Some(window), Some(webview)) = (app.get_window("pet"), app.get_webview("pet-view")) {
        if visible {
            let _ = window.set_ignore_cursor_events(false);
            webview.show()?;
            window.show()?;
            // Windows drops its non-client frame after the window is visible.
            style_pet(&window);
        } else {
            webview.hide()?;
            window.hide()?;
        }
    }
    Ok(())
}

/// Show or hide the desktop pet and its renderer together.
#[cfg(not(target_os = "macos"))]
pub fn toggle_pet_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_window("pet") {
        set_pet_visible(app, !window.is_visible()?)?;
    }
    Ok(())
}

pub fn run() {
    #[cfg(target_os = "macos")]
    {
        let mut frames_saved = false;
        builder()
            .build(tauri::generate_context!())
            .expect("error building Commit Warrior")
            .run(move |app, event| macos::app_event(app, event, &mut frames_saved));
    }

    #[cfg(not(target_os = "macos"))]
    builder()
        .run(tauri::generate_context!())
        .expect("error while running Commit Warrior");
}

fn builder() -> tauri::Builder<tauri::Wry> {
    #[cfg(not(target_os = "macos"))]
    let pet_startup = if std::env::var("CW_PET").as_deref() == Ok("off") {
        PetStartup::Finished
    } else {
        PetStartup::Pending
    };
    let builder = tauri::Builder::default();
    #[cfg(not(target_os = "macos"))]
    let builder = builder.manage(Mutex::new(pet_startup));
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|window, event| {
            // Closing the main window leaves the app in the tray, and "Show
            // Commit Warrior" brings it back. On macOS it really closes, which
            // frees its web page (about 100 MB) until it is wanted again; on
            // Windows it is only hidden.
            #[cfg(target_os = "macos")]
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    macos::save_frame(window);
                }
                return;
            }
            // macOS's Close Window menu also reaches the floating windows.
            if window.label() == "main" || cfg!(target_os = "macos") {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    match window.label() {
                        "pet" => drop(set_pet_visible(window.app_handle(), false)),
                        "widget" => drop(hide_widget(window)),
                        _ => drop(window.hide()),
                    }
                }
            }
            // Windows reattaches non-client chrome on resize/scale changes,
            // silently dropping our rounded region. Re-polish the widget
            // shell whenever its bounds change underneath us.
            #[cfg(not(target_os = "macos"))]
            if window.label() == "widget"
                && matches!(
                    event,
                    tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. }
                )
            {
                style_widget(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::api_json,
            commands::api_svg,
            commands::public_base_url,
            commands::open_external,
            commands::toggle_widget,
            commands::close_widget,
            commands::toggle_pet,
            commands::show_pet,
            commands::hide_pet,
            #[cfg(not(target_os = "macos"))]
            commands::reveal_pet,
            #[cfg(not(target_os = "macos"))]
            commands::move_pet,
            #[cfg(not(target_os = "macos"))]
            commands::pet_shelves,
            commands::open_widget_from_pet,
            commands::check_update,
            commands::install_update,
            commands::fit_widget,
            commands::resize_widget,
            commands::polish_widget,
            commands::set_widget_appearance,
            commands::set_widget_always_on_top,
            commands::start_widget_drag,
            #[cfg(not(target_os = "macos"))]
            commands::pet_primary_button_down,
            #[cfg(target_os = "macos")]
            pet::pet_sync,
            #[cfg(target_os = "macos")]
            pet::pet_clip,
            #[cfg(target_os = "macos")]
            pet::pet_baked,
        ])
        .setup(move |app| {
            if let Ok(dir) = app.path().app_data_dir() {
                github::keep_profiles_in(dir.join("profiles"));
            }
            let widget_builder = tauri::window::WindowBuilder::new(app, "widget")
                .title("Commit Warrior Widget")
                .inner_size(380.0, 380.0)
                .resizable(false)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false);
            #[cfg(not(target_os = "macos"))]
            let widget_builder = widget_builder.min_inner_size(260.0, 260.0);
            #[cfg(target_os = "macos")]
            let widget_builder = widget_builder
                .min_inner_size(200.0, 200.0)
                .visible_on_all_workspaces(true);
            let widget = widget_builder.build()?;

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

            #[cfg(not(target_os = "macos"))]
            add_widget_view(&widget)?;
            #[cfg(target_os = "macos")]
            {
                macos::prepare_float(&widget);
                if let Some(main) = app.get_window("main") {
                    macos::restore_frame(&main);
                }
                pet::setup(app.handle());
            }

            #[cfg(not(target_os = "macos"))]
            build_web_pet(app, pet_startup)?;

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
            let pet_item =
                MenuItem::with_id(app, "toggle-pet", "Desktop pet", true, None::<&str>)?;
            let main_item = MenuItem::with_id(
                app,
                "show-main",
                "Show Commit Warrior",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[&widget_item, &pet_item, &main_item, &quit_item],
            )?;

            let tray = TrayIconBuilder::with_id("cw-tray");
            // The macOS menu bar wants a one-colour template it can tint itself.
            #[cfg(target_os = "macos")]
            let tray = tray.icon_templated(tauri::include_image!("icons/tray-template.png"));
            #[cfg(not(target_os = "macos"))]
            let tray = tray.icon(app.default_window_icon().unwrap().clone());
            let tray = tray
                .tooltip("Commit Warrior")
                .menu(&menu)
                .show_menu_on_left_click(cfg!(target_os = "macos"))
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle-widget" => {
                        let _ = toggle_widget_window(app);
                    }
                    "toggle-pet" => {
                        let _ = toggle_pet_window(app);
                    }
                    "show-main" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                });
            #[cfg(not(target_os = "macos"))]
            let tray = tray.on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    let app = tray.app_handle();
                    let _ = toggle_widget_window(app);
                }
            });
            let _tray = tray.build(app)?;

            Ok(())
        })
}

/// The pet as a web page in a small window of its own (Windows). macOS plays
/// ready-made frames instead, see pet.rs.
#[cfg(not(target_os = "macos"))]
fn build_web_pet(app: &tauri::App, pet_startup: PetStartup) -> tauri::Result<()> {
    // The desktop pet: a small transparent always-on-top
    // window riding above the user's tabs/apps. Clicking him opens the
    // widget anchored to his position (see open_widget_from_pet).
    // Taller than wide: the top ~88px strip is reserved for the
    // cartoon speech bubble so it never renders on top of the
    // sprite. 160 CSS px wide lets the bubble sit beside/above his
    // head without covering the plume.
    let pet_w = 160.0;
    let pet_h = 228.0;
    let (pet_x, pet_y) = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| {
            // Spawn standing on the work-area floor (just above the
            // taskbar), bottom-right — never floating mid-air.
            let area = monitor.work_area();
            let scale = monitor.scale_factor();
            let right = (area.position.x + area.size.width as i32) as f64 / scale;
            let bottom = (area.position.y + area.size.height as i32) as f64 / scale;
            (right - pet_w - 24.0, bottom - pet_h)
        })
        .unwrap_or((24.0, 24.0));
    let pet_builder = tauri::window::WindowBuilder::new(app, "pet")
        .title("Desktop pet")
        .inner_size(pet_w, pet_h)
        .position(pet_x, pet_y)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false);
    let pet = pet_builder.build()?;
    #[cfg(target_os = "windows")]
    never_paint_title_bar(&pet);

    style_pet(&pet);
    let mut pet_webview = tauri::webview::WebviewBuilder::new(
        "pet-view",
        tauri::WebviewUrl::App("pet.html".into()),
    )
    .background_color(tauri::window::Color(0, 0, 0, 0));
    // CW_PET_TEST=1: showcase mode — pet.js cycles every state and
    // phrase on a loop so movement/animation/bubble behavior can be
    // eyeballed live (never auto-opens anything).
    if std::env::var("CW_PET_TEST").map(|v| v == "1").unwrap_or(false) {
        pet_webview =
            pet_webview.initialization_script("window.__CW_PET_TEST__ = true;");
    }
    let _pet_webview = pet.add_child(
        pet_webview,
        tauri::LogicalPosition::new(0.0, 0.0),
        tauri::LogicalSize::new(pet_w, pet_h),
    )?;

    // Click-through outside the sprite: poll the cursor position and
    // ignore events over the window's transparent margins (inset
    // ellipse-ish rect) so clicks fall through to the tabs/apps below.
    // 20Hz GetCursorPos is negligible next to a WebView.
    #[cfg(target_os = "windows")]
    {
        let handle = app.handle().clone();
        std::thread::spawn(move || {
            let mut ignoring = false;
            loop {
                std::thread::sleep(std::time::Duration::from_millis(50));
                // Self-heal the caption frame: something in the
                // show/focus path intermittently reattaches WS_CAPTION/
                // WS_THICKFRAME to this window. Check the live style
                // bits every tick and re-strip the moment they return.
                if let Some(window) = handle.get_window("pet") {
                    if window.is_visible().unwrap_or(false) {
                        if let Ok(hwnd) = window.hwnd() {
                            let style = unsafe {
                                windows::Win32::UI::WindowsAndMessaging::GetWindowLongPtrW(
                                    hwnd,
                                    windows::Win32::UI::WindowsAndMessaging::GWL_STYLE,
                                )
                            };
                            if style & 0x00C4_0000 != 0 {
                                strip_caption(&window);
                                pin_webview(&window, "pet-view");
                            }
                        }
                    }
                }
                let Some(window) = handle.get_window("pet") else {
                    continue;
                };
                if !window.is_visible().unwrap_or(false) {
                    continue;
                }
                let (Ok(pos), Ok(size)) =
                    (window.outer_position(), window.outer_size())
                else {
                    continue;
                };
                let mut point = windows::Win32::Foundation::POINT::default();
                let ok = unsafe {
                    windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut point)
                        .is_ok()
                };
                if !ok {
                    continue;
                }
                // 10% side margins: the old 20% trimmed clicks off
                // the visible sprite's shield/paws (the 144px cell
                // sits in a 160px window with the cat near its
                // edges), which read as "he can't be clicked".
                let ix = (size.width as f64 * 0.1) as i32;
                // Top ~88px (about 0.39 of the 228px window) holds
                // the speech bubble: clicks pass through there; the
                // sprite body starts lower.
                let iy_top = (size.height as f64 * 0.39) as i32;
                let iy_bot = (size.height as f64 * 0.04) as i32;
                let inside = point.x >= pos.x + ix
                    && point.x <= pos.x + size.width as i32 - ix
                    && point.y >= pos.y + iy_top
                    && point.y <= pos.y + size.height as i32 - iy_bot;
                if inside == ignoring {
                    let _ = window.set_ignore_cursor_events(!inside);
                    ignoring = !inside;
                }
            }
        });
    }

    // pet.js reveals the window itself after its first painted frame
    // (see reveal_pet); this fallback covers a webview that never calls.
    // Showing a transparent window before first paint flashes an
    // opaque black rect on Windows — the visible box behind the pet.
    if pet_startup == PetStartup::Pending {
        let handle = app.handle().clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(1800)).await;
            let app = handle.clone();
            let _ = handle.run_on_main_thread(move || {
                let _ = set_initial_pet_visibility(&app, true);
            });
        });
    }
    Ok(())
}

#[cfg(all(test, not(target_os = "macos")))]
mod tests {
    use super::PetStartup;

    #[test]
    fn startup_hide_can_follow_the_fallback_reveal_but_not_an_explicit_show() {
        let mut state = PetStartup::Pending;
        assert!(state.accept(true));
        assert!(!state.accept(true));
        assert!(state.accept(false));
        assert!(!state.accept(true));

        let mut explicitly_shown = PetStartup::Finished;
        assert!(!explicitly_shown.accept(false));
    }
}
