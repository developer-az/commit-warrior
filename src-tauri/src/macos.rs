use core_foundation::{
    base::TCFType, dictionary::CFDictionary, number::CFNumber, string::CFString,
};
use core_graphics::{geometry::CGRect, window as cg};
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSColor, NSEvent, NSEventModifierFlags, NSEventType, NSView, NSWindow,
    NSWindowCollectionBehavior,
};
use objc2_foundation::NSString;
use objc2_quartz_core::kCACornerCurveContinuous;
use tauri::{AppHandle, LogicalPosition, Manager, RunEvent, Window};
use window_vibrancy::{
    apply_liquid_glass, apply_vibrancy, clear_liquid_glass, clear_vibrancy, LiquidGlassOptions,
    NSGlassEffectViewStyle, NSVisualEffectMaterial, NSVisualEffectState,
};

const WIDGET_RADIUS: f64 = 32.0;

fn with_window<T>(window: &Window, f: impl FnOnce(&NSWindow) -> T) -> Option<T> {
    MainThreadMarker::new()?;
    let ptr = window.ns_window().ok()?;
    // AppKit access stays on the main thread while Tauri owns the window.
    Some(f(unsafe { &*ptr.cast() }))
}

pub(crate) fn prepare_float(window: &Window) {
    with_window(window, |native| {
        native.setCanHide(false);
        native.setHidesOnDeactivate(false);
        native.setCollectionBehavior(
            native.collectionBehavior()
                | NSWindowCollectionBehavior::IgnoresCycle
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
    });
    if window.label() == "widget" {
        clip_widget(window);
    }
    restore_frame(window);
}

fn clip_widget(window: &Window) {
    if let Ok(ptr) = window.ns_view() {
        // The material and webview share one continuous mask; two rounded
        // paths from different renderers can leave a bright fringe between them.
        let view = unsafe { &*ptr.cast::<NSView>() };
        view.setWantsLayer(true);
        if let Some(layer) = view.layer() {
            layer.setCornerRadius(WIDGET_RADIUS);
            layer.setCornerCurve(unsafe { kCACornerCurveContinuous });
            layer.setMasksToBounds(true);
            layer.setBorderWidth(0.5);
            let edge = NSColor::colorWithWhite_alpha(1.0, 0.3).CGColor();
            layer.setBorderColor(Some(&edge));
        }
    }
}

pub(crate) fn restore_frame(window: &Window) {
    with_window(window, |native| {
        native.setFrameUsingName(&NSString::from_str(window.label()))
    });
}

pub(crate) fn save_frame(window: &Window) {
    with_window(window, |native| {
        native.saveFrameUsingName(&NSString::from_str(window.label()))
    });
}

pub(crate) fn app_event(app: &AppHandle, event: RunEvent, frames_saved: &mut bool) {
    match event {
        RunEvent::Reopen { .. } => crate::show_main_window(app),
        // AppKit's Quit action sends Exit directly; Tauri's tray quit sends both.
        RunEvent::ExitRequested { .. } | RunEvent::Exit if !*frames_saved => {
            *frames_saved = true;
            crate::pet::remember();
            for window in app.windows().values() {
                save_frame(window);
            }
        }
        _ => {}
    }
}

pub(crate) fn start_drag(window: &Window) {
    with_window(window, |native| {
        // The webview sends this over IPC, after AppKit's original mouse-down.
        // A native drag needs a left-down event in this window's coordinates.
        if NSEvent::pressedMouseButtons() & 1 == 0 {
            return;
        }
        let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            NSEventType::LeftMouseDown,
            native.mouseLocationOutsideOfEventStream(),
            NSEventModifierFlags::empty(),
            0.0,
            native.windowNumber(),
            None,
            0,
            1,
            1.0,
        );
        if let Some(event) = event {
            native.performWindowDragWithEvent(&event);
        }
    });
}

pub(crate) fn set_widget_material(window: &Window, appearance: &str) -> bool {
    let _ = clear_liquid_glass(window);
    let _ = clear_vibrancy(window);
    if appearance == "color" || std::env::var_os("CW_NO_BLUR").is_some() {
        return false;
    }
    let style = if appearance == "clear" {
        NSGlassEffectViewStyle::Clear
    } else {
        NSGlassEffectViewStyle::Regular
    };
    apply_liquid_glass(window, LiquidGlassOptions::new(style).radius(WIDGET_RADIUS))
        .or_else(|_| {
            apply_vibrancy(
                window,
                NSVisualEffectMaterial::Popover,
                Some(NSVisualEffectState::Active),
                Some(WIDGET_RADIUS),
            )
        })
        .is_ok()
}

pub(crate) fn size_widget(window: &Window, width: f64, height: f64) -> Result<(), String> {
    if !width.is_finite() || !height.is_finite() {
        return Err("Invalid widget size".into());
    }
    with_window(window, |native| {
        let mut frame = native.frame();
        let (mut width, mut height) = (width.clamp(200.0, 760.0), height.clamp(200.0, 760.0));
        let screen = native.screen();
        if let Some(screen) = &screen {
            let work = screen.visibleFrame();
            width = width.min(work.size.width);
            height = height.min(work.size.height);
        }
        // Cocoa sizes from the bottom left; keep the grip's opposite corner fixed.
        frame.origin.y += frame.size.height - height;
        frame.size.width = width;
        frame.size.height = height;
        if let Some(screen) = &screen {
            let work = screen.visibleFrame();
            frame.origin.x = frame
                .origin
                .x
                .clamp(work.origin.x, work.origin.x + work.size.width - width);
            frame.origin.y = frame
                .origin
                .y
                .clamp(work.origin.y, work.origin.y + work.size.height - height);
        }
        native.setFrame_display(frame, true);
    })
    .ok_or_else(|| "Widget window is unavailable".to_string())
}

/// Puts the widget above the pet, inside the display he is on.
pub(crate) fn anchor_widget(widget: &Window) {
    let (Some((pet, work)), Ok(size), Ok(scale)) = (crate::pet::spot(), widget.outer_size(), widget.scale_factor()) else {
        return;
    };
    let size = size.to_logical::<f64>(scale);
    let margin = 8.0;
    let (left, top) = (work[0] + margin, work[1] + margin);
    let right = (work[0] + work[2] - size.width - margin).max(left);
    let bottom = (work[1] + work[3] - size.height - margin).max(top);
    let _ = widget.set_position(LogicalPosition::new(
        (pet[0] + pet[2] - size.width).clamp(left, right),
        (pet[1] - size.height - 12.0).clamp(top, bottom),
    ));
}

/// Windows on screen that the pet can walk on: left, right, top and bottom, cut to a
/// work area given in the same units (`scale` of them per point).
pub(crate) fn window_shelves(scale: f64, x: i32, y: i32, width: u32, height: u32) -> Vec<(i32, i32, i32, i32)> {
    // WindowServer geometry is available without Screen Recording or Accessibility.
    // Reading only layer, owner PID and bounds avoids any protected content.
    let Some(ids) = cg::create_window_list(
        cg::kCGWindowListOptionOnScreenOnly | cg::kCGWindowListExcludeDesktopElements,
        cg::kCGNullWindowID,
    ) else {
        return Vec::new();
    };
    let Some(windows) = cg::create_description_from_array(ids) else {
        return Vec::new();
    };
    let (layer, pid, bounds) = unsafe {
        (
            CFString::wrap_under_get_rule(cg::kCGWindowLayer),
            CFString::wrap_under_get_rule(cg::kCGWindowOwnerPID),
            CFString::wrap_under_get_rule(cg::kCGWindowBounds),
        )
    };
    windows
        .iter()
        .filter_map(|window| {
            let number = |key: &CFString| window.find(key)?.downcast::<CFNumber>()?.to_i32();
            if number(&layer)? != 0 || number(&pid)? == std::process::id() as i32 {
                return None;
            }
            let dictionary = window.find(&bounds)?.downcast::<CFDictionary>()?;
            shelf_in_work(CGRect::from_dict_representation(&dictionary)?, scale, x, y, width, height)
        })
        .collect()
}

fn shelf_in_work(
    rect: CGRect,
    scale: f64,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Option<(i32, i32, i32, i32)> {
    if rect.size.width < 140.0 || rect.size.height < 36.0 {
        return None;
    }
    let px = |points: f64| (points * scale).round() as i32;
    let left = px(rect.origin.x).max(x);
    let right = px(rect.origin.x + rect.size.width).min(x + width as i32);
    let top = px(rect.origin.y);
    let bottom = px(rect.origin.y + rect.size.height).min(y + height as i32);
    (left < right
        && top >= y
        && top < bottom
        && (right - left) as f64 <= width as f64 * 0.92
        && (bottom - top) as f64 <= height as f64 * 0.92)
        .then_some((left, right, top, bottom))
}

#[cfg(test)]
mod tests {
    use super::*;
    use core_graphics::geometry::{CGPoint, CGSize};

    #[test]
    fn scales_shelves_on_a_left_hand_retina_display_and_excludes_other_displays() {
        let frame = |x, y, w, h| CGRect::new(&CGPoint::new(x, y), &CGSize::new(w, h));
        let shelf = |rect| shelf_in_work(rect, 2.0, -2400, 50, 2400, 1500);
        assert_eq!(
            shelf(frame(-1000.0, 100.0, 800.0, 500.0)),
            Some((-2000, -400, 200, 1200))
        );
        assert_eq!(shelf(frame(100.0, 100.0, 800.0, 500.0)), None);
        assert_eq!(shelf(frame(-1200.0, 25.0, 1200.0, 750.0)), None);
    }
}
