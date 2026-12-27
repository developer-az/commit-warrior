//! The desktop pet on macOS. There is no web page behind him: a hidden page renders
//! his 3D model once into short clips (public/pet3d/bake.mjs), and this file plays
//! those frames in one Core Animation layer. A clip is handed to the window server as
//! a whole, so while he walks or breathes this process does nothing at all. The window
//! server also only sends clicks for pixels he covers, so nobody follows the cursor.
//!
//! Everything here runs on the main thread. Lengths are points with the origin at the
//! top left of the main display; `feet` is the ground line he stands on.
use block2::RcBlock;
use core_foundation::{base::TCFType, string::CFString};
use core_graphics::{
    base::{kCGBitmapByteOrder32Little, kCGImageAlphaPremultipliedFirst, kCGRenderingIntentDefault},
    color_space::{kCGColorSpaceSRGB, CGColorSpace},
    data_provider::CGDataProvider,
    image::CGImage,
};
use objc2::{
    define_class, msg_send,
    rc::Retained,
    runtime::AnyObject,
    AnyThread, MainThreadMarker, MainThreadOnly, Message,
};
use objc2_app_kit::*;
use objc2_core_graphics::{CGColor, CGMutablePath};
use objc2_foundation::*;
use objc2_quartz_core::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    collections::{HashMap, VecDeque},
    hash::{Hash, Hasher},
    io::Write,
    path::{Path, PathBuf},
    ptr::NonNull,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

/// The space he needs: the same box as the web pet's window.
const BOX_W: f64 = 160.0;
const BOX_H: f64 = 228.0;
/// The bubble's lower edge, above his ears.
const BUBBLE_AT: f64 = 148.0;
/// His window is this much larger on each side, for tails, jumps and paws.
const SIDE: f64 = 140.0;
const BELOW: f64 = 26.0;
const STEP: f64 = 1.0; // points per walk frame: two Retina pixels
const FALL: f64 = 45.0; // points per second while he walks up or down
const SLEEP_AFTER: Duration = Duration::from_secs(75);
const SLEEP_FOR: Duration = Duration::from_secs(150);

// --- settings -----------------------------------------------------------------
/// What the app remembers about him. The pages used to keep this in localStorage,
/// which nothing can read once no page is open.
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    on: bool,
    roam: bool,
    id: String,
    username: String,
    x: Option<f64>,
    feet: Option<f64>,
}
impl Default for Settings {
    fn default() -> Self {
        Self { on: true, roam: true, id: String::new(), username: String::new(), x: None, feet: None }
    }
}

struct Stored {
    settings: Settings,
    known: bool, // false until a page or a file has told us
    file: PathBuf,
}
static STORED: Mutex<Option<Stored>> = Mutex::new(None);

pub(crate) fn settings() -> Settings {
    STORED.lock().unwrap().as_ref().map(|s| s.settings.clone()).unwrap_or_default()
}
fn change(edit: impl FnOnce(&mut Settings)) {
    if let Some(stored) = STORED.lock().unwrap().as_mut() {
        edit(&mut stored.settings);
        stored.known = true;
        if let Ok(text) = serde_json::to_vec_pretty(&stored.settings) {
            let _ = std::fs::create_dir_all(stored.file.parent().unwrap_or(Path::new("/")));
            let _ = std::fs::write(&stored.file, text);
        }
    }
}

// --- clips --------------------------------------------------------------------
#[derive(Clone, Serialize, Deserialize)]
pub struct Clip {
    #[serde(default)]
    job: u64,
    name: String,
    fps: f64,
    /// Named parts of the clip: first frame and the one after the last.
    ranges: HashMap<String, [usize; 2]>,
    w: usize,
    h: usize,
    cols: usize,
    /// Lower left corner in pixels, from the point where he stands.
    x: f64,
    y: f64,
    #[serde(default)]
    rows: usize,
}

#[link(name = "compression")]
extern "C" {
    fn compression_encode_buffer(dst: *mut u8, dst_len: usize, src: *const u8, src_len: usize, scratch: *mut u8, algorithm: u32) -> usize;
    fn compression_decode_buffer(dst: *mut u8, dst_len: usize, src: *const u8, src_len: usize, scratch: *mut u8, algorithm: u32) -> usize;
}
const LZFSE: u32 = 0x801;

fn write_clip(dir: &Path, clip: &Clip, pixels: &[u8]) -> std::io::Result<()> {
    let mut packed = vec![0u8; pixels.len() + 4096];
    let size = unsafe {
        compression_encode_buffer(packed.as_mut_ptr(), packed.len(), pixels.as_ptr(), pixels.len(), std::ptr::null_mut(), LZFSE)
    };
    if size == 0 {
        return Err(std::io::Error::other("could not compress a pet clip"));
    }
    let mut file = std::fs::File::create(dir.join(format!("{}.clip", clip.name)))?;
    serde_json::to_writer(&mut file, clip)?;
    file.write_all(b"\n")?;
    file.write_all(&packed[..size])
}

fn read_clip(path: &Path) -> Option<(Clip, CGImage)> {
    let bytes = std::fs::read(path).ok()?;
    let split = bytes.iter().position(|b| *b == b'\n')?;
    let clip: Clip = serde_json::from_slice(&bytes[..split]).ok()?;
    let packed = &bytes[split + 1..];
    let (width, height) = (clip.w * clip.cols, clip.h * clip.rows);
    let mut pixels = vec![0u8; width * height * 4];
    let size = unsafe {
        compression_decode_buffer(pixels.as_mut_ptr(), pixels.len(), packed.as_ptr(), packed.len(), std::ptr::null_mut(), LZFSE)
    };
    if size != pixels.len() {
        return None;
    }
    let space = CGColorSpace::create_with_name(unsafe { kCGColorSpaceSRGB })?;
    let image = CGImage::new(
        width, height, 8, 32, width * 4, &space,
        kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Little,
        &CGDataProvider::from_buffer(Arc::new(pixels)), false, kCGRenderingIntentDefault,
    );
    Some((clip, image))
}

// --- where he can go ------------------------------------------------------------
/// The top edge of a window he can stand on: left, right, top, bottom.
pub(crate) type Shelf = (f64, f64, f64, f64);
#[derive(Clone, Copy, Debug)]
struct Area {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

const fn above(shelf: &Shelf, x: f64) -> bool {
    x >= shelf.0 - BOX_W / 2.0 && x <= shelf.1 + BOX_W / 2.0
}

/// The nearest ground at or below his feet.
fn ground_below(x: f64, feet: f64, shelves: &[Shelf], area: Area) -> f64 {
    shelves
        .iter()
        .filter(|s| above(s, x) && s.2 >= feet - 2.0)
        .map(|s| s.2)
        .fold(area.bottom, f64::min)
        .max(area.top + BOX_H)
}

/// Up to `cycles` whole walk cycles of `stride` frames. He follows window tops,
/// climbs a window whose lower edge is within reach and drops where nothing is under
/// him. Returns where he stands in each frame, and whether the screen edge stopped him.
#[allow(clippy::too_many_arguments)]
fn plan_walk(start: (f64, f64), dir: f64, cycles: usize, stride: usize, step: f64, fps: f64, shelves: &[Shelf], area: Area) -> (Vec<(f64, f64)>, bool) {
    let (mut x, mut feet) = start;
    let (min, max) = (area.left + BOX_W / 2.0, area.right - BOX_W / 2.0);
    let room = if dir > 0.0 { max - x } else { x - min };
    let fits = (room / (step * stride as f64)).floor().max(0.0) as usize;
    let cap = FALL / fps;
    let path = (0..cycles.min(fits) * stride)
        .map(|_| {
            let near = shelves
                .iter()
                .filter(|s| above(s, x))
                .min_by(|a, b| (a.2 - feet).abs().total_cmp(&(b.2 - feet).abs()));
            let climb = shelves.iter().find(|s| above(s, x) && s.3 >= feet - 70.0 && s.3 <= feet + 18.0 && s.2 < feet - 20.0);
            let goal = climb.or(near).map_or(area.bottom, |s| s.2).clamp(area.top + BOX_H, area.bottom);
            feet += (goal - feet).clamp(-cap, cap);
            x += dir * step;
            (x, (feet * 2.0).round() / 2.0)
        })
        .collect();
    (path, fits < cycles)
}

/// Splits a message into balanced lines at its spaces, never inside a word, so
/// "24-day" always stays together.
fn wrap(text: &str, max: f64, width: impl Fn(&str) -> f64) -> Vec<String> {
    let fill = |limit: f64| {
        let mut lines: Vec<String> = Vec::new();
        for word in text.split_whitespace() {
            match lines.last_mut() {
                Some(line) if width(&format!("{line} {word}")) <= limit => {
                    line.push(' ');
                    line.push_str(word);
                }
                _ => lines.push(word.to_string()),
            }
        }
        lines
    };
    let best = fill(max);
    let mut limit = max;
    while limit > 20.0 && fill(limit - 4.0).len() == best.len() && fill(limit - 4.0).iter().all(|l| width(l) <= max) {
        limit -= 4.0;
    }
    fill(limit)
}

// --- the pet ----------------------------------------------------------------------
#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode {
    Rest,
    Walk,
    Act,
    Sleep,
    Carry,
}

/// What comes when the current clip ends.
#[derive(Clone, Debug)]
enum Step {
    Clip { name: &'static str, part: &'static str, back: bool, speed: f64 },
    Hold(f64),
    /// Waits in the last frame of a clip.
    Keep(f64),
    Turn(f64),
    Walk(usize),
    /// Out of the walk; true when the screen edge stopped him.
    Sit(bool),
    Settle,
    Asleep,
    Awake,
    Say(String, f64),
}
const fn clip(name: &'static str) -> Step {
    Step::Clip { name, part: "all", back: false, speed: 1.0 }
}
const fn back(name: &'static str, speed: f64) -> Step {
    Step::Clip { name, part: "all", back: true, speed }
}
const fn part(part: &'static str) -> Step {
    Step::Clip { name: "rest", part, back: false, speed: 1.0 }
}

#[derive(Clone, Copy)]
enum Play {
    Once,
    Loop,
    /// From a moment on Core Animation's clock, under its own key.
    /// `true` when nothing plays until then.
    At(f64, &'static str, bool),
}

struct Pet {
    app: AppHandle,
    panel: Retained<PetPanel>,
    view: Retained<PetView>,
    root: Retained<CALayer>,
    sprite: Retained<CALayer>,
    ghost: Retained<CALayer>,
    zzz: Retained<CALayer>,
    bubble: Retained<CALayer>,
    timer: Option<Retained<NSTimer>>,
    bubble_timer: Option<Retained<NSTimer>>,
    dir: PathBuf,
    /// Kept in memory: the sitting clip and the one that is playing.
    rest: Option<(Clip, CGImage)>,
    playing: Option<(Clip, CGImage)>,
    x: f64,
    feet: f64,
    /// Bottom edge of the main display, to turn our coordinates into AppKit's.
    main_h: f64,
    /// Lower left corner of the window. It fits him tightly, except while he walks:
    /// then it covers the whole stretch and only the layer moves.
    origin: NSPoint,
    wide: bool,
    reach: (f64, f64), // highest and lowest ground the wide window has room for
    piece: bool, // walk pieces take turns between two animation keys
    area: Area,
    facing: f64,
    mode: Mode,
    queue: VecDeque<Step>,
    /// When the running walk segment ends, on Core Animation's clock.
    walk_until: f64,
    press: Option<Press>,
    awake_since: Instant,
    slept_at: Instant,
    roam_at: Instant,
    talk_at: Instant,
    waved_at: Instant,
    visible: bool,
    seen: Option<(u64, String)>, // commits today and rank, from the last stats
    rng: u64,
    /// Checks: repeat one state (CW_PET_HOLD).
    hold: Option<String>,
}
struct Press {
    at: NSPoint,
    from: (f64, f64),
    time: Instant,
}

thread_local! {
    static PET: RefCell<Option<Pet>> = const { RefCell::new(None) };
}
/// AppKit can call back while we are inside; such a nested call is skipped.
fn with<T>(f: impl FnOnce(&mut Pet) -> T) -> Option<T> {
    PET.with(|pet| pet.try_borrow_mut().ok()?.as_mut().map(f))
}

define_class!(
    // SAFETY: a plain view; every method only forwards to the pet.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "CWPetView"]
    struct PetView;

    impl PetView {
        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }
        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, _event: &NSEvent) {
            with(Pet::press);
        }
        #[unsafe(method(mouseDragged:))]
        fn mouse_dragged(&self, _event: &NSEvent) {
            with(Pet::drag);
        }
        #[unsafe(method(mouseUp:))]
        fn mouse_up(&self, _event: &NSEvent) {
            if with(Pet::release) == Some(true) {
                open_widget();
            }
        }
        #[unsafe(method(rightMouseDown:))]
        fn right_mouse_down(&self, _event: &NSEvent) {
            with(|pet| {
                pet.wake();
                pet.act(&[clip("wave")]);
            });
            open_widget();
        }
        #[unsafe(method(mouseEntered:))]
        fn mouse_entered(&self, _event: &NSEvent) {
            with(Pet::hover);
        }
    }
);

define_class!(
    // SAFETY: a panel that stays exactly where it is put.
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[name = "CWPetPanel"]
    struct PetPanel;

    impl PetPanel {
        // AppKit moves windows clear of the menu bar, which would shift his ground line.
        #[unsafe(method(constrainFrameRect:toScreen:))]
        fn constrain(&self, frame: NSRect, _screen: Option<&NSScreen>) -> NSRect {
            frame
        }
    }
);

fn open_widget() {
    if let Some(app) = with(|pet| pet.app.clone()) {
        let _ = crate::commands::open_widget_from_pet(app);
    }
}

fn color(white: f64, alpha: f64) -> Retained<CGColor> {
    NSColor::colorWithWhite_alpha(white, alpha).CGColor()
}
fn as_object(image: &CGImage) -> &AnyObject {
    // SAFETY: a CGImage is one CGImageRef, and every CoreFoundation object is also an
    // Objective-C object, which is what a layer takes as its contents.
    unsafe { *(image as *const CGImage).cast::<&AnyObject>() }
}

/// Changes layers without Core Animation adding its own fades.
fn quietly<T>(f: impl FnOnce() -> T) -> T {
    CATransaction::begin();
    CATransaction::setDisableActions(true);
    let out = f();
    CATransaction::commit();
    out
}

fn frames(path: &str, values: Vec<Retained<NSValue>>, fps: f64) -> Retained<CAKeyframeAnimation> {
    let animation = CAKeyframeAnimation::animationWithKeyPath(Some(&NSString::from_str(path)));
    animation.setDuration(values.len() as f64 / fps);
    let values = NSArray::from_retained_slice(&values);
    unsafe { animation.setValues(Some(values.cast_unchecked::<AnyObject>())) };
    animation.setCalculationMode(unsafe { kCAAnimationDiscrete });
    // The window server may skip every display frame that changes nothing.
    let rate = fps as f32;
    animation.setPreferredFrameRateRange(CAFrameRateRange { minimum: rate, maximum: rate, preferred: rate });
    animation
}

fn fade(layer: &CALayer, from: f32, to: f32, seconds: f64) {
    let animation = CABasicAnimation::animationWithKeyPath(Some(&NSString::from_str("opacity")));
    unsafe {
        animation.setFromValue(Some(&NSNumber::new_f32(from)));
        animation.setToValue(Some(&NSNumber::new_f32(to)));
    }
    animation.setDuration(if reduced_motion() { 0.001 } else { seconds });
    layer.addAnimation_forKey(&animation, Some(&NSString::from_str("fade")));
    layer.setOpacity(to);
}

fn after(seconds: f64, slack: f64, f: impl Fn() + 'static) -> Retained<NSTimer> {
    let block = RcBlock::new(move |_: NonNull<NSTimer>| f());
    let timer = unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(seconds.max(0.001), false, &block) };
    // Lets macOS bundle the wake-up with others.
    timer.setTolerance(slack);
    timer
}

fn reduced_motion() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

#[derive(Clone, Copy, PartialEq)]
enum Power {
    Full,
    Battery,
    Low,
}
fn power() -> Power {
    #[link(name = "IOKit", kind = "framework")]
    extern "C" {
        fn IOPSCopyPowerSourcesInfo() -> core_foundation::base::CFTypeRef;
        fn IOPSGetProvidingPowerSourceType(info: core_foundation::base::CFTypeRef) -> core_foundation::string::CFStringRef;
    }
    if NSProcessInfo::processInfo().isLowPowerModeEnabled() {
        return Power::Low;
    }
    unsafe {
        let info = IOPSCopyPowerSourcesInfo();
        if info.is_null() {
            return Power::Full;
        }
        let info = core_foundation::base::CFType::wrap_under_create_rule(info);
        let source = IOPSGetProvidingPowerSourceType(info.as_CFTypeRef());
        if !source.is_null() && CFString::wrap_under_get_rule(source) == "Battery Power" {
            return Power::Battery;
        }
    }
    Power::Full
}

impl Pet {
    fn new(app: &AppHandle, mtm: MainThreadMarker, dir: PathBuf) -> Self {
        let start = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(100.0, 100.0));
        let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
        let panel: Retained<PetPanel> = unsafe {
            msg_send![super(PetPanel::alloc(mtm).set_ivars(())), initWithContentRect: start, styleMask: style, backing: NSBackingStoreType::Buffered, defer: false]
        };
        unsafe { panel.setReleasedWhenClosed(false) };
        panel.setTitle(&NSString::from_str("Desktop pet"));
        panel.setOpaque(false);
        panel.setHasShadow(false);
        panel.setBackgroundColor(Some(&NSColor::clearColor()));
        panel.setLevel(NSFloatingWindowLevel);
        panel.setCanHide(false);
        panel.setHidesOnDeactivate(false);
        panel.setMovable(false);
        panel.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
        let view: Retained<PetView> = unsafe { msg_send![super(PetView::alloc(mtm).set_ivars(())), initWithFrame: start] };
        view.setWantsLayer(true);
        panel.setContentView(Some(&view));

        let root = CALayer::new();
        let sprite = CALayer::new();
        let ghost = CALayer::new();
        let zzz = CALayer::new();
        let bubble = CALayer::new();
        for layer in [&sprite, &ghost] {
            layer.setAnchorPoint(NSPoint::new(0.0, 0.0));
            layer.setContentsScale(2.0);
        }
        for (i, size) in [9.0, 11.0, 14.0].into_iter().enumerate() {
            let z = text_layer("z", size, 0.0, 1.0);
            z.setFrame(NSRect::new(NSPoint::new(i as f64 * 8.0, i as f64 * 5.0), NSSize::new(12.0, 18.0)));
            z.setShadowOpacity(0.55);
            z.setShadowRadius(1.0);
            z.setShadowOffset(NSSize::new(0.0, -0.5));
            zzz.addSublayer(&z);
        }
        zzz.setOpacity(0.0);
        bubble.setOpacity(0.0);
        for layer in [&sprite, &ghost, &zzz, &bubble] {
            root.addSublayer(layer);
        }
        if let Some(layer) = view.layer() {
            layer.addSublayer(&root);
        }
        let now = Instant::now();
        let saved = settings();
        let mut pet = Self {
            app: app.clone(), panel, view, root, sprite, ghost, zzz, bubble,
            timer: None, bubble_timer: None, dir, rest: None, playing: None,
            x: 0.0, feet: 0.0, main_h: 0.0, origin: start.origin, wide: false, piece: false, reach: (0.0, 0.0), area: Area { left: 0.0, top: 0.0, right: 0.0, bottom: 0.0 },
            facing: -1.0, mode: Mode::Rest, queue: VecDeque::new(), walk_until: 0.0, press: None,
            awake_since: now, slept_at: now, roam_at: now + Duration::from_millis(2500),
            talk_at: now + Duration::from_secs(30), waved_at: now, visible: true, seen: None,
            rng: std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(7, |d| d.as_nanos() as u64) | 1,
            hold: std::env::var("CW_PET_HOLD").ok(),
        };
        pet.find_screen(saved.x.zip(saved.feet), mtm);
        pet.track();
        pet
    }

    // --- screen and window ---
    /// Covers the display he is on with the (empty) window and keeps him inside it.
    fn find_screen(&mut self, at: Option<(f64, f64)>, mtm: MainThreadMarker) {
        let screens = NSScreen::screens(mtm);
        let Some(main) = screens.firstObject() else { return };
        self.main_h = main.frame().size.height;
        let inside = |s: &NSScreen| {
            let f = s.frame();
            at.is_some_and(|(x, feet)| {
                let y = self.main_h - feet;
                x >= f.origin.x && x < f.origin.x + f.size.width && y >= f.origin.y - 1.0 && y < f.origin.y + f.size.height
            })
        };
        let found = screens.iter().find(|s| inside(s));
        let known = found.is_some();
        let screen = found.unwrap_or(main);
        let work = screen.visibleFrame();
        self.area = Area {
            left: work.origin.x,
            right: work.origin.x + work.size.width,
            top: self.main_h - work.origin.y - work.size.height,
            bottom: self.main_h - work.origin.y,
        };
        let (x, feet) = if known { at.unwrap() } else { (self.area.right - BOX_W / 2.0 - 24.0, self.area.bottom) };
        self.x = x.clamp(self.area.left + BOX_W / 2.0, self.area.right - BOX_W / 2.0);
        self.feet = feet.clamp(self.area.top + BOX_H, self.area.bottom);
        self.place();
    }
    fn point(&self, x: f64, feet: f64) -> NSPoint {
        NSPoint::new(x - self.origin.x, self.main_h - feet - self.origin.y)
    }
    /// Fits the window round everything between two spots, without moving him.
    fn cover(&mut self, a: (f64, f64), b: (f64, f64)) {
        self.origin = NSPoint::new(a.0.min(b.0) - SIDE, self.main_h - a.1.max(b.1) - BELOW);
        let size = NSSize::new((a.0 - b.0).abs() + SIDE * 2.0, (a.1 - b.1).abs() + BOX_H + BELOW + 8.0);
        quietly(|| {
            self.panel.setFrame_display(NSRect::new(self.origin, size), false);
            self.root.setPosition(self.point(self.x, self.feet));
        });
    }
    fn place(&mut self) {
        self.wide = false;
        self.cover((self.x, self.feet), (self.x, self.feet));
    }
    fn shelves(&self) -> Vec<Shelf> {
        let a = self.area;
        crate::macos::window_shelves(1.0, a.left as i32, a.top as i32, (a.right - a.left) as u32, (a.bottom - a.top) as u32)
            .into_iter()
            .map(|(l, r, t, b)| (l as f64, r as f64, t as f64, b as f64))
            .collect()
    }
    /// The pointer over him is reported by AppKit; nobody follows it.
    fn track(&self) {
        let area = unsafe {
            NSTrackingArea::initWithRect_options_owner_userInfo(
                NSTrackingArea::alloc(),
                NSRect::new(NSPoint::new(SIDE - 45.0, BELOW), NSSize::new(90.0, 125.0)),
                NSTrackingAreaOptions::MouseEnteredAndExited | NSTrackingAreaOptions::ActiveAlways,
                Some(&self.view), None,
            )
        };
        self.view.addTrackingArea(&area);
    }

    // --- playing clips ---
    fn load(&mut self, name: &str) -> bool {
        let side = if name == "turn" { "" } else if self.facing < 0.0 { "-" } else { "+" };
        let full = format!("{name}{side}");
        if name == "rest" {
            if self.rest.as_ref().map(|r| &r.0.name) != Some(&full) {
                self.rest = read_clip(&self.dir.join(format!("{full}.clip")));
            }
            self.playing = None;
            return self.rest.is_some();
        }
        if self.playing.as_ref().map(|r| &r.0.name) != Some(&full) {
            self.playing = read_clip(&self.dir.join(format!("{full}.clip")));
        }
        self.playing.is_some()
    }
    fn sheet(&self) -> Option<&(Clip, CGImage)> {
        self.playing.as_ref().or(self.rest.as_ref())
    }

    /// Shows frames of a loaded clip in the given order and returns how long that takes.
    fn show(&self, order: &[usize], fps: f64, play: Play) -> f64 {
        let Some((clip, image)) = self.sheet() else { return 0.0 };
        let Some(last) = order.last() else { return 0.0 };
        let cell = |i: usize| {
            NSRect::new(
                NSPoint::new((i % clip.cols) as f64 / clip.cols as f64, (clip.rows - 1 - i / clip.cols) as f64 / clip.rows as f64),
                NSSize::new(1.0 / clip.cols as f64, 1.0 / clip.rows as f64),
            )
        };
        quietly(|| {
            let image: &AnyObject = as_object(image);
            unsafe { self.sprite.setContents(Some(image)) };
            self.sprite.setBounds(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(clip.w as f64 / 2.0, clip.h as f64 / 2.0)));
            self.sprite.setPosition(NSPoint::new(clip.x / 2.0, clip.y / 2.0));
            self.sprite.setContentsRect(cell(*last));
            if order.len() > 1 {
                let values = order.iter().map(|i| unsafe { NSValue::valueWithRect(cell(*i)) }).collect();
                let animation = frames("contentsRect", values, fps);
                let key = match play {
                    Play::At(start, key, first) => {
                        animation.setBeginTime(start);
                        if first {
                            self.sprite.removeAllAnimations();
                            animation.setFillMode(unsafe { kCAFillModeBackwards });
                        }
                        key
                    }
                    Play::Once | Play::Loop => {
                        // Without this the last frame can flash up before the first.
                        animation.setFillMode(unsafe { kCAFillModeBackwards });
                        self.sprite.removeAllAnimations();
                        if matches!(play, Play::Loop) {
                            animation.setRepeatCount(f32::INFINITY);
                        }
                        "frames"
                    }
                };
                self.sprite.addAnimation_forKey(&animation, Some(&NSString::from_str(key)));
            } else {
                self.sprite.removeAllAnimations();
            }
        });
        order.len() as f64 / fps
    }

    fn play(&mut self, name: &str, part: &str, back: bool, speed: f64) -> f64 {
        if !self.load(name) {
            return 0.0;
        }
        if self.wide {
            self.place();
        }
        let Some(clip) = self.sheet().map(|s| s.0.clone()) else { return 0.0 };
        let Some([from, to]) = clip.ranges.get(part).copied() else { return 0.0 };
        let mut order: Vec<usize> = (from..to).collect();
        if back {
            order.reverse();
        }
        if part == "breath" {
            order.extend((from..to).rev()); // in, and out again
        }
        if name == "rest" && part != "still" {
            order.push(0);
        }
        if reduced_motion() {
            order = vec![*order.last().unwrap()];
            self.show(&order, clip.fps, Play::Once);
            return 0.5;
        }
        self.show(&order, clip.fps * speed, Play::Once)
    }

    /// Softens a change that no clip leads into, such as being picked up mid-walk.
    fn cross_fade(&self) {
        if reduced_motion() {
            return;
        }
        quietly(|| {
            let shown = unsafe { self.sprite.presentationLayer() }.unwrap_or_else(|| self.sprite.clone());
            unsafe { self.ghost.setContents(self.sprite.contents().as_deref()) };
            self.ghost.setContentsRect(shown.contentsRect());
            self.ghost.setBounds(self.sprite.bounds());
            self.ghost.setPosition(self.sprite.position());
            fade(&self.ghost, 1.0, 0.0, 0.14);
        });
    }

    // --- deciding ---
    fn random(&mut self) -> f64 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 7;
        self.rng ^= self.rng << 17;
        (self.rng >> 11) as f64 / (1u64 << 53) as f64
    }
    fn wait(&mut self, seconds: f64, slack: f64) {
        if let Some(old) = self.timer.replace(after(seconds, slack, || {
            with(Pet::next);
        })) {
            old.invalidate();
        }
    }
    fn stop(&mut self) {
        for timer in [self.timer.take(), self.bubble_timer.take()].into_iter().flatten() {
            timer.invalidate();
        }
    }

    /// The current clip is over: take the next step, or think of something to do.
    fn next(&mut self) {
        if !self.visible || self.press.is_some() {
            return;
        }
        loop {
            let Some(step) = self.queue.pop_front() else {
                self.decide();
                if self.queue.is_empty() {
                    return;
                }
                continue;
            };
            let time = match step {
                Step::Clip { name, part, back, speed } => self.play(name, part, back, speed),
                Step::Hold(seconds) => {
                    if self.mode == Mode::Rest {
                        // Nothing moves and nothing is loaded but one small sheet.
                        self.play("rest", "still", false, 1.0);
                        quietly(|| unsafe { self.ghost.setContents(None) });
                    }
                    self.wait(seconds, seconds * 0.2);
                    return;
                }
                Step::Turn(dir) => {
                    if dir == self.facing {
                        continue;
                    }
                    let time = self.play("turn", "all", self.facing < 0.0, 1.0);
                    self.facing = dir;
                    time
                }
                Step::Walk(cycles) => {
                    if self.walk(cycles) {
                        return;
                    }
                    0.0
                }
                Step::Keep(seconds) => seconds,
                Step::Sit(wall) => {
                    self.mode = Mode::Rest;
                    if wall {
                        self.queue.push_front(Step::Turn(-self.facing));
                    }
                    self.play("up", "all", true, 1.0)
                }
                Step::Settle => self.settle(),
                Step::Asleep => {
                    self.mode = Mode::Sleep;
                    self.slept_at = Instant::now();
                    self.zzz.setPosition(NSPoint::new(self.facing * 34.0 - 14.0, 62.0));
                    fade(&self.zzz, 0.0, 0.85, 0.4);
                    0.0
                }
                Step::Awake => {
                    self.mode = Mode::Rest;
                    self.awake_since = Instant::now();
                    if self.zzz.opacity() > 0.0 {
                        fade(&self.zzz, 0.85, 0.0, 0.3);
                    }
                    0.0
                }
                Step::Say(text, seconds) => {
                    self.say(&text, seconds);
                    0.0
                }
            };
            if time > 0.0 {
                self.wait(time, 0.0);
                return;
            }
        }
    }

    fn decide(&mut self) {
        let now = Instant::now();
        let power = power();
        let calm = match power {
            Power::Full => 1.0,
            Power::Battery => 2.0,
            Power::Low => 4.0,
        };
        if let Some(hold) = self.hold.clone() {
            return self.decide_hold(&hold);
        }
        if self.mode == Mode::Sleep {
            let nap = if power == Power::Full { SLEEP_FOR } else { SLEEP_FOR * 4 };
            if now - self.slept_at > nap && !reduced_motion() {
                self.queue.extend([Step::Awake, back("nap", 2.0), Step::Hold(2.0)]);
            } else {
                self.queue.extend([clip("sleep"), Step::Hold(4.8 * calm)]);
            }
            return;
        }
        self.mode = Mode::Rest;
        if now - self.awake_since > SLEEP_AFTER {
            self.hush();
            self.queue.extend([Step::Settle, clip("nap"), Step::Asleep]);
            return;
        }
        if now >= self.talk_at {
            self.talk_at = now + Duration::from_secs_f64((40.0 + self.random() * 30.0) * calm);
            const PHRASES: [&str; 8] = [
                "Off for a little walk", "Small paws, big goals", "I believe in your streak", "One more commit?",
                "No commit scares me", "Water break? Me too", "Your tabs look lovely today", "Click me for your stats",
            ];
            let phrase = PHRASES[(self.random() * 8.0) as usize % 8];
            self.say(phrase, 2.8);
        }
        if reduced_motion() {
            self.queue.push_back(Step::Hold(20.0));
            return;
        }
        if now >= self.roam_at && settings().roam && power != Power::Low {
            let pick = self.random();
            self.roam_at = now + Duration::from_secs_f64((3.0 + self.random() * 4.0) * calm);
            if pick < 0.6 {
                if self.random() < 0.3 {
                    self.queue.push_back(Step::Turn(-self.facing));
                }
                let cycles = 4 + (self.random() * 5.0) as usize;
                self.queue.extend([clip("up"), Step::Walk(cycles)]);
                return;
            }
            if pick < 0.78 {
                self.queue.push_back(clip("wave"));
                return;
            }
            if pick < 0.88 {
                self.queue.extend([Step::Settle, clip("nap"), Step::Asleep]);
                return;
            }
        }
        // Sitting: mostly a still picture, with small signs of life.
        let pause = (1.6 + self.random() * 2.6) * calm;
        match (self.random() * 10.0) as u32 {
            0..=3 => self.queue.push_back(part("blink")),
            4..=6 => self.queue.extend([part("breath"), part("blink")]),
            7 => self.queue.push_back(part("ear")),
            8 => self.queue.extend([clip("look"), Step::Keep(1.8), back("look", 1.0)]),
            _ => self.queue.extend([clip("peek"), Step::Keep(1.4), back("peek", 1.0)]),
        }
        self.queue.push_back(Step::Hold(pause));
    }

    /// Keeps one state going, so its cost can be measured (CW_PET_HOLD).
    fn decide_hold(&mut self, hold: &str) {
        match hold {
            "walk" => self.queue.extend([clip("up"), Step::Walk(9)]),
            "sleep" if self.mode == Mode::Sleep => self.queue.extend([clip("sleep"), Step::Hold(4.8)]),
            "sleep" => self.queue.extend([clip("nap"), Step::Asleep]),
            "show" => {
                self.queue.extend([
                    Step::Say("One commit keeps your 24-day streak going".into(), 4.0), clip("wave"), Step::Hold(1.0),
                    clip("jump"), clip("look"), back("look", 1.0), clip("up"), Step::Walk(4), Step::Turn(-self.facing),
                    clip("nap"), Step::Asleep, clip("sleep"), Step::Awake, back("nap", 2.0), Step::Hold(1.0),
                ]);
            }
            _ => {
                let pause = 1.6 + self.random() * 2.6;
                self.queue.extend([part("breath"), part("blink"), Step::Hold(pause)]);
            }
        }
    }

    /// Hands the next stretch of the walk to the window server. Long walks go in
    /// pieces of three cycles, each planned against the windows open by then.
    fn walk(&mut self, cycles: usize) -> bool {
        if !self.load("walk") {
            return false;
        }
        let Some(clip) = self.sheet().map(|s| s.0.clone()) else { return false };
        let stride = clip.ranges.get("all").map_or(0, |r| r[1]);
        if stride == 0 {
            return false;
        }
        let fps = clip.fps;
        let now = CACurrentMediaTime();
        let joining = self.mode == Mode::Walk && self.walk_until > now;
        let start = if joining { self.walk_until } else { now };
        let shelves = self.shelves();
        let plan = |cycles| plan_walk((self.x, self.feet), self.facing, cycles, stride, STEP, fps, &shelves, self.area);
        // The window is made to fit the whole walk as it looks now. A later piece that
        // would leave it, because windows moved meanwhile, ends the walk early.
        let whole = (!joining).then(|| plan(cycles).0);
        let (mut path, mut wall) = plan(cycles.min(3));
        if let Some(whole) = whole {
            let ys = || whole.iter().map(|p| p.1).chain([self.feet]);
            self.reach = (ys().fold(f64::MAX, f64::min), ys().fold(f64::MIN, f64::max));
            let (from, far) = (self.x, self.x + self.facing * (cycles * stride) as f64 * STEP);
            let (top, bottom) = self.reach;
            self.cover((from, top), (far, bottom));
            self.wide = true;
        }
        let inside = path.iter().take_while(|p| p.1 >= self.reach.0 && p.1 <= self.reach.1).count() / stride * stride;
        let cut = inside < path.len();
        path.truncate(inside);
        wall &= !cut;
        let Some(end) = path.last().copied() else {
            return self.arrive(wall, start - now);
        };
        self.mode = Mode::Walk;
        let order: Vec<usize> = (0..path.len()).map(|i| i % stride).collect();
        let points = path.iter().map(|(x, feet)| unsafe { NSValue::valueWithPoint(self.point(*x, *feet)) }).collect();
        let time = path.len() as f64 / fps;
        self.piece = !self.piece;
        let key = if self.piece { "walk-a" } else { "walk-b" };
        quietly(|| {
            // Until a joined piece starts, the one before it is still on screen.
            let moves = frames("position", points, fps);
            moves.setBeginTime(start);
            if !joining {
                moves.setFillMode(unsafe { kCAFillModeBackwards });
            }
            self.root.addAnimation_forKey(&moves, Some(&NSString::from_str(key)));
            self.show(&order, fps, Play::At(start, key, !joining));
            self.root.setPosition(self.point(end.0, end.1));
        });
        (self.x, self.feet) = end;
        self.walk_until = start + time;
        let left = cycles.saturating_sub(3);
        if wall || cut || left == 0 {
            return self.arrive(wall, self.walk_until - now);
        }
        self.queue.push_front(Step::Walk(left));
        // Plan the next piece a moment before this one runs out.
        self.wait(self.walk_until - now - 0.25, 0.05);
        true
    }
    /// The walk ends after `left` seconds: sit down, and turn round at a screen edge.
    fn arrive(&mut self, wall: bool, left: f64) -> bool {
        self.queue.push_front(Step::Sit(wall));
        self.wait(left, 0.0);
        true
    }

    /// Glides down to the ground when he was left hanging in the air.
    fn settle(&mut self) -> f64 {
        let ground = ground_below(self.x, self.feet, &self.shelves(), self.area);
        let way = (ground - self.feet).abs();
        if way < 1.0 {
            return 0.0;
        }
        self.cover((self.x, self.feet), (self.x, ground));
        self.wide = true;
        self.feet = ground;
        let time = (way / 160.0).min(2.0);
        CATransaction::begin();
        CATransaction::setAnimationDuration(time);
        let slide = CABasicAnimation::animationWithKeyPath(Some(&NSString::from_str("position")));
        slide.setFillMode(unsafe { kCAFillModeBackwards });
        unsafe { slide.setFromValue(Some(&NSValue::valueWithPoint(self.root.position()))) };
        self.root.addAnimation_forKey(&slide, Some(&NSString::from_str("settle")));
        self.root.setPosition(self.point(self.x, self.feet));
        CATransaction::commit();
        time
    }

    // --- people ---
    /// Stops what he does, wherever he has got to, and sits him there.
    fn interrupt(&mut self) {
        self.stop_motion();
        self.queue.clear();
        if self.mode == Mode::Sleep || self.zzz.opacity() > 0.0 {
            quietly(|| {
                self.zzz.removeAllAnimations();
                self.zzz.setOpacity(0.0);
            });
        }
        self.awake_since = Instant::now();
    }
    fn stop_motion(&mut self) {
        if let Some(timer) = self.timer.take() {
            timer.invalidate();
        }
        if let Some(shown) = unsafe { self.root.presentationLayer() } {
            let at = shown.position();
            if self.mode == Mode::Walk || self.mode == Mode::Rest {
                self.x = at.x + self.origin.x;
                self.feet = self.main_h - at.y - self.origin.y;
            }
        }
        quietly(|| self.root.removeAllAnimations());
        self.place();
    }
    fn wake(&mut self) {
        self.cross_fade();
        self.interrupt();
        self.mode = Mode::Rest;
    }
    fn act(&mut self, steps: &[Step]) {
        self.mode = Mode::Act;
        self.queue.extend(steps.iter().cloned());
        self.next();
    }
    fn mouse(&self) -> NSPoint {
        NSEvent::mouseLocation()
    }
    fn press(&mut self) {
        self.cross_fade();
        self.interrupt();
        // Freeze him under the finger; `next` waits until the press is over.
        self.play("rest", "still", false, 1.0);
        self.mode = Mode::Rest;
        self.press = Some(Press { at: self.mouse(), from: (self.x, self.feet), time: Instant::now() });
    }
    fn drag(&mut self) {
        let mouse = self.mouse();
        let Some(press) = &self.press else { return };
        let (dx, dy) = (mouse.x - press.at.x, mouse.y - press.at.y);
        let from = press.from;
        if self.mode != Mode::Carry {
            if dx.hypot(dy) < 4.0 {
                return;
            }
            self.mode = Mode::Carry;
            self.hush();
            self.cross_fade();
            if self.load("carry") {
                let count = self.sheet().map_or(0, |s| s.0.ranges.get("all").map_or(0, |r| r[1]));
                if reduced_motion() {
                    self.show(&[0], 1.0, Play::Once);
                } else {
                    self.show(&(0..count).collect::<Vec<_>>(), 24.0, Play::Loop);
                }
            }
        }
        (self.x, self.feet) = (from.0 + dx, from.1 - dy);
        self.place();
    }
    /// Returns true when it was a click.
    fn release(&mut self) -> bool {
        let Some(press) = self.press.take() else { return false };
        self.roam_at = Instant::now() + Duration::from_millis(2500);
        if self.mode == Mode::Carry {
            if let Some(mtm) = MainThreadMarker::new() {
                self.find_screen(Some((self.x, self.feet - 1.0)), mtm);
            }
            let (x, feet) = (self.x, self.feet);
            change(|s| (s.x, s.feet) = (Some(x), Some(feet)));
            self.cross_fade();
            self.act(&[clip("drop")]);
            return false;
        }
        self.hush();
        if press.time.elapsed() < Duration::from_millis(450) {
            self.act(&[clip("jump")]);
            return true;
        }
        self.next();
        false
    }
    fn hover(&mut self) {
        if self.mode != Mode::Rest || self.press.is_some() || self.waved_at.elapsed() < Duration::from_secs(6) {
            return;
        }
        self.waved_at = Instant::now();
        self.interrupt();
        self.act(&[clip("wave")]);
    }

    // --- talking ---
    fn say(&mut self, text: &str, seconds: f64) {
        if self.mode == Mode::Sleep || !self.visible {
            return;
        }
        let dark = self
            .view
            .effectiveAppearance()
            .bestMatchFromAppearancesWithNames(&NSArray::from_slice(&[unsafe { NSAppearanceNameAqua }, unsafe { NSAppearanceNameDarkAqua }]))
            .is_some_and(|name| &*name == unsafe { NSAppearanceNameDarkAqua });
        let font = bubble_font(11.5);
        let width = |line: &str| styled(line, &font, None).size().width;
        let lines = wrap(text, BOX_W - 34.0, width);
        let text_w = lines.iter().map(|l| width(l)).fold(0.0, f64::max).ceil();
        const LINE: f64 = 15.0;
        let (w, h) = (text_w + 24.0, lines.len() as f64 * LINE + 13.0);
        // Near a screen edge the bubble slides sideways and stays readable.
        let left = (self.x - w / 2.0).clamp(self.area.left + 6.0, (self.area.right - w - 6.0).max(self.area.left + 6.0)) - self.x;
        let surface = if dark { color(0.17, 0.94) } else { color(0.98, 0.94) };
        quietly(|| {
            unsafe { self.bubble.setSublayers(None) };
            let shape = CAShapeLayer::new();
            // One outline for box and nub, so the rim runs round both.
            let path = CGMutablePath::new();
            let body = NSRect::new(NSPoint::new(left, BUBBLE_AT + 4.0), NSSize::new(w, h));
            let nub = 0.0_f64.clamp(left + 18.0, left + w - 18.0);
            bubble_path(&path, body, nub);
            shape.setPath(Some(&path));
            shape.setFillColor(Some(&surface));
            let rim = if dark { color(1.0, 0.18) } else { color(0.0, 0.12) };
            shape.setStrokeColor(Some(&rim));
            shape.setLineWidth(0.5);
            shape.setShadowOpacity(0.13);
            shape.setShadowRadius(3.5);
            shape.setShadowOffset(NSSize::new(0.0, -2.0));
            shape.setShadowPath(Some(&path));
            self.bubble.addSublayer(&shape);
            for (i, line) in lines.iter().enumerate() {
                let layer = text_layer(line, 11.5, if dark { 0.96 } else { 0.115 }, 1.0);
                let line_w = width(line).ceil() + 2.0;
                let y = body.origin.y + h - 6.0 - (i + 1) as f64 * LINE;
                layer.setFrame(NSRect::new(NSPoint::new(((left + (w - line_w) / 2.0) * 2.0).round() / 2.0, y), NSSize::new(line_w, LINE)));
                self.bubble.addSublayer(&layer);
            }
        });
        fade(&self.bubble, 0.0, 1.0, 0.24);
        if let Some(old) = self.bubble_timer.replace(after(seconds, 0.2, || {
            with(Pet::hush);
        })) {
            old.invalidate();
        }
    }
    fn hush(&mut self) {
        if let Some(timer) = self.bubble_timer.take() {
            timer.invalidate();
        }
        if self.bubble.opacity() > 0.0 {
            fade(&self.bubble, 1.0, 0.0, 0.24);
        }
    }

    fn stats(&mut self, data: &Value) {
        // Old or incomplete figures are no news.
        if data["updating"] == true || !data["rank"]["level"].is_string() {
            return;
        }
        let number = |a: &str, b: &str| data[a][b].as_f64().unwrap_or(0.0) as u64;
        let today = number("recent", "todayCount");
        let streak = number("streak", "currentStreak");
        let level = data["rank"]["level"].as_str().unwrap_or("").to_string();
        let before = self.seen.replace((today, level.clone()));
        let rank_up = before.as_ref().is_some_and(|b| crate::signals::is_higher(&level, &b.1));
        // Asleep he only takes note, unless there is something to celebrate.
        if self.press.is_some() || (self.mode == Mode::Sleep && !rank_up) || self.hold.is_some() {
            return;
        }
        let evening = {
            use chrono::Timelike;
            chrono::Local::now().hour() >= 18
        };
        let (text, move_) = match &before {
            Some(_) if rank_up => (format!("You reached level {level}"), "jump"),
            Some((seen, _)) if today > *seen => (format!("+{} today. Nice work", today - seen), "jump"),
            None if today > 0 => (format!("{today} today. Looking good"), "wave"),
            _ if today == 0 && streak > 0 && (evening || before.is_none()) => {
                (format!("One commit keeps your {streak}-day streak going"), "wave")
            }
            _ => return,
        };
        self.wake();
        self.act(&[Step::Say(text, 4.0), clip(move_)]);
    }

    // --- on and off ---
    fn start(&mut self) {
        self.stop_motion();
        self.rest = None;
        self.playing = None;
        if !self.load("rest") {
            return;
        }
        self.play("rest", "still", false, 1.0);
        self.panel.orderFrontRegardless();
        self.awake_since = Instant::now();
        self.mode = Mode::Rest;
        self.queue.clear();
        if settings().username.is_empty() {
            self.say("Click me to open your stats", 4.5);
        }
        self.wait(0.6, 0.1);
    }
    fn shown(&self) -> bool {
        self.panel.occlusionState().contains(NSWindowOcclusionState::Visible)
    }
    /// Covered, on a locked or sleeping screen: hold still until he is seen again.
    fn seen(&mut self, visible: bool) {
        if self.visible == visible {
            return;
        }
        self.visible = visible;
        if visible {
            self.queue.clear();
            self.mode = Mode::Rest;
            self.play("rest", "still", false, 1.0);
            self.wait(1.0, 0.2);
        } else if self.press.is_none() {
            self.interrupt();
            self.stop();
            quietly(|| {
                self.sprite.removeAllAnimations();
                self.bubble.setOpacity(0.0);
            });
        }
    }
}

fn styled(text: &str, font: &NSFont, ink: Option<&NSColor>) -> Retained<NSAttributedString> {
    let text = NSString::from_str(text);
    let ink = ink.map_or_else(NSColor::blackColor, |c| c.retain());
    let keys = unsafe { [NSFontAttributeName, NSForegroundColorAttributeName] };
    let values: [&AnyObject; 2] = [font, &ink];
    let attributes = NSDictionary::from_slices(&keys, &values);
    unsafe { NSAttributedString::initWithString_attributes(NSAttributedString::alloc(), &text, Some(&attributes)) }
}
fn bubble_font(size: f64) -> Retained<NSFont> {
    NSFont::systemFontOfSize_weight(size, 0.12)
}
fn text_layer(text: &str, size: f64, white: f64, alpha: f64) -> Retained<CATextLayer> {
    let layer = CATextLayer::new();
    let white = if size < 11.5 || text == "z" { 1.0 } else { white };
    let string = styled(text, &bubble_font(size), Some(&NSColor::colorWithWhite_alpha(white, alpha)));
    unsafe { layer.setString(Some(&string)) };
    layer.setContentsScale(2.0);
    layer.setAlignmentMode(unsafe { kCAAlignmentCenter });
    layer
}

/// Rounded box with a small nub under it at `nub`.
fn bubble_path(path: &CGMutablePath, r: NSRect, nub: f64) {
    let (x0, y0, x1, y1) = (r.origin.x, r.origin.y, r.origin.x + r.size.width, r.origin.y + r.size.height);
    let c = 13.0_f64.min(r.size.height / 2.0);
    unsafe {
        let p = Some(path);
        let none = std::ptr::null();
        CGMutablePath::move_to_point(p, none, x0 + c, y0);
        CGMutablePath::add_line_to_point(p, none, nub - 5.0, y0);
        CGMutablePath::add_quad_curve_to_point(p, none, nub - 1.5, y0 - 0.5, nub, y0 - 4.0);
        CGMutablePath::add_quad_curve_to_point(p, none, nub + 1.5, y0 - 0.5, nub + 5.0, y0);
        CGMutablePath::add_arc_to_point(p, none, x1, y0, x1, y0 + c, c);
        CGMutablePath::add_arc_to_point(p, none, x1, y1, x1 - c, y1, c);
        CGMutablePath::add_arc_to_point(p, none, x0, y1, x0, y1 - c, c);
        CGMutablePath::add_arc_to_point(p, none, x0, y0, x0 + c, y0, c);
        CGMutablePath::close_subpath(p);
    }
}

// --- the rest of the app ------------------------------------------------------------
struct Job {
    number: u64,
    dir: PathBuf,
}
static JOB: Mutex<Option<Job>> = Mutex::new(None);

pub fn setup(app: &AppHandle) {
    let file = app.path().app_data_dir().unwrap_or_default().join("pet.json");
    let saved = std::fs::read(&file).ok().and_then(|text| serde_json::from_slice(&text).ok());
    let known = saved.is_some();
    *STORED.lock().unwrap() = Some(Stored { settings: saved.unwrap_or_default(), known, file });
    observe();
    if known {
        apply(app);
    } else {
        // First start of this version: the main page is about to tell us.
        let app = app.clone();
        after(4.0, 0.5, move || {
            if with(|_| ()).is_none() {
                apply(&app);
            }
        });
    }
    // New commits show up here even when no page is open. The answers are cached.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let name = settings().username;
            let (sender, receiver) = tokio::sync::oneshot::channel();
            let _ = app.run_on_main_thread(move || {
                let _ = sender.send(with(|pet| pet.visible) == Some(true));
            });
            let mut pause = 300;
            if !name.is_empty() && receiver.await == Ok(true) {
                if let Ok(stats) = crate::github::fetch_user_stats(&name).await {
                    if stats["updating"] == true {
                        pause = (stats["retryInMs"].as_u64().unwrap_or(0) / 1000 + 10).min(pause);
                    }
                    tell(&app, stats);
                }
            }
            tokio::time::sleep(Duration::from_secs(pause)).await;
        }
    });
}

/// Fresh stats, from our own look or from a page that loaded them.
pub fn tell(app: &AppHandle, stats: Value) {
    let _ = app.run_on_main_thread(move || {
        let name = settings().username;
        if stats["login"].as_str().is_some_and(|login| login.eq_ignore_ascii_case(&name)) {
            with(|pet| pet.stats(&stats));
        }
    });
}

pub fn is_on() -> bool {
    settings().on
}
pub fn set_on(app: &AppHandle, on: bool) {
    change(|s| s.on = on);
    // Open pages keep their own copy for the check mark in the menu.
    let script = format!(
        "localStorage.setItem('cw:pet', '{0}'); dispatchEvent(new StorageEvent('storage', {{ key: 'cw:pet', newValue: '{0}' }}))",
        if on { "on" } else { "off" }
    );
    for view in app.webviews().values() {
        let _ = view.eval(&script);
    }
    apply(app);
}

/// A page reports what it has stored and gets back whether he is on.
#[tauri::command]
pub fn pet_sync(app: AppHandle, on: bool, roam: bool, id: String, username: String) -> bool {
    let known = STORED.lock().unwrap().as_ref().is_some_and(|s| s.known);
    let before = settings();
    let username = username.trim().trim_start_matches('@').to_string();
    if !known || (before.roam, &before.id, &before.username) != (roam, &id, &username) {
        change(|s| {
            if !known {
                s.on = on;
            }
            (s.roam, s.id, s.username) = (roam, id.clone(), username.clone());
        });
        if before.username != username && !username.is_empty() {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(stats) = crate::github::fetch_user_stats(&username).await {
                    tell(&app, stats);
                }
            });
        }
        if !known || before.id != id {
            apply(&app);
        }
    }
    is_on()
}

/// His spot for the widget: left, top, width, height, and the free screen area.
pub fn spot() -> Option<([f64; 4], [f64; 4])> {
    with(|p| ([p.x - BOX_W / 2.0, p.feet - BOX_H, BOX_W, BOX_H], [p.area.left, p.area.top, p.area.right - p.area.left, p.area.bottom - p.area.top]))
}

/// Before quitting: he comes back where he sits now.
pub fn remember() {
    if let Some((x, feet)) = with(|p| (p.x, p.feet)) {
        change(|s| (s.x, s.feet) = (Some(x), Some(feet)));
    }
}

/// Brings the screen in line with the settings.
fn apply(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let saved = settings();
    if !saved.on || std::env::var("CW_PET").as_deref() == Ok("off") {
        if let Some(mut pet) = PET.with(|pet| pet.try_borrow_mut().ok()?.take()) {
            pet.stop();
            pet.panel.orderOut(None);
            pet.panel.close();
        }
        return;
    }
    let Some((dir, id)) = clip_dir(app, &saved.id) else { return };
    let show = move |app: &AppHandle, dir: PathBuf| {
        if with(|_| ()).is_none() {
            let pet = Pet::new(app, mtm, dir.clone());
            PET.with(|slot| *slot.borrow_mut() = Some(pet));
        }
        with(|pet| {
            pet.dir = dir;
            pet.start();
        });
    };
    if dir.join("done").exists() {
        show(app, dir);
    } else if JOB.lock().unwrap().as_ref().map(|j| &j.dir) != Some(&dir) {
        bake(app, dir, &id);
    }
}

/// Where this pet's clips are kept, and his id. The folder name changes with anything
/// that changes the pictures, so an update can never show old ones.
fn clip_dir(app: &AppHandle, wanted: &str) -> Option<(PathBuf, String)> {
    let assets = app.asset_resolver();
    let manifest: Value = serde_json::from_slice(&assets.get("pets/manifest.json".into())?.bytes).ok()?;
    let pets = manifest["pets"].as_array()?;
    let named = |id: &str| pets.iter().find(|p| p["id"] == id);
    let id = named(wanted).or_else(|| named(manifest["default"].as_str()?)).or(pets.first())?["id"].as_str()?.to_string();
    let own = format!("pets/{id}/");
    let mut parts: Vec<_> = assets
        .iter()
        .filter(|(name, _)| {
            let name = name.trim_start_matches('/');
            name.starts_with("pet3d/") || name.starts_with("vendor/") || name.starts_with(&own) || name == "pets/manifest.json" || name == "pet-bake.html"
        })
        .collect();
    parts.sort_by(|a, b| a.0.cmp(&b.0));
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    parts.hash(&mut hash);
    let dir = app.path().app_cache_dir().ok()?.join("pets").join(format!("{id}-{:016x}", hash.finish()));
    Some((dir, id))
}

/// Renders the clips in a page nobody sees. It closes itself when done.
fn bake(app: &AppHandle, dir: PathBuf, id: &str) {
    let _ = std::fs::remove_dir_all(&dir);
    if let Err(error) = std::fs::create_dir_all(&dir) {
        eprintln!("no room for the pet's pictures: {error}");
        return;
    }
    if let Some(old) = app.get_webview_window("bake") {
        let _ = old.destroy();
    }
    let number = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_millis() as u64);
    *JOB.lock().unwrap() = Some(Job { number, dir });
    let window = tauri::WebviewWindowBuilder::new(app, format!("bake-{number}"), tauri::WebviewUrl::App("pet-bake.html".into()))
        .initialization_script(format!("window.__CW_BAKE__ = {};", json!({ "job": number, "id": id })))
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .visible(false)
        .focused(false)
        .inner_size(BOX_W, BOX_H + 24.0)
        .build();
    if let Err(error) = window {
        eprintln!("could not draw the pet: {error}");
        *JOB.lock().unwrap() = None;
    }
}

/// One finished clip: raw BGRA pixels, described in a header.
#[tauri::command]
pub async fn pet_clip(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let mut clip: Clip = request
        .headers()
        .get("x-clip")
        .and_then(|h| serde_json::from_slice(h.as_bytes()).ok())
        .ok_or("no clip description")?;
    let tauri::ipc::InvokeBody::Raw(pixels) = request.body() else {
        return Err("no pixels".into());
    };
    let dir = JOB.lock().unwrap().as_ref().filter(|j| j.number == clip.job).map(|j| j.dir.clone()).ok_or("an old job")?;
    let row = clip.w * clip.cols * 4;
    if row == 0 || clip.h == 0 || pixels.len() % (row * clip.h) != 0 || !clip.name.chars().all(|c| c.is_ascii_lowercase() || "+-".contains(c)) {
        return Err("broken clip".into());
    }
    clip.rows = pixels.len() / row / clip.h;
    write_clip(&dir, &clip, pixels).map_err(|e| e.to_string())?;
    if clip.name == "rest-" {
        // Enough to sit there; the other clips follow within a second or two.
        let _ = app.clone().run_on_main_thread(move || {
            if let (true, Some(mtm)) = (is_on(), MainThreadMarker::new()) {
                if with(|_| ()).is_none() {
                    let pet = Pet::new(&app, mtm, dir.clone());
                    PET.with(|slot| *slot.borrow_mut() = Some(pet));
                }
                with(|pet| {
                    pet.dir = dir;
                    pet.facing = -1.0;
                    pet.start();
                });
            }
        });
    }
    Ok(())
}

#[tauri::command]
pub fn pet_baked(app: AppHandle, job: u64, result: String, ok: bool) {
    let mut current = JOB.lock().unwrap();
    if let Some(dir) = current.take_if(|j| j.number == job).map(|j| j.dir) {
        if result == "3d" {
            let _ = std::fs::write(dir.join("done"), "");
            // Pictures from older versions of this pet are of no use any more.
            let name = dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let pet = name.rsplit_once('-').map_or("", |n| n.0).to_string();
            for old in std::fs::read_dir(dir.parent().unwrap_or(&dir)).into_iter().flatten().flatten() {
                let other = old.file_name().to_string_lossy().into_owned();
                if other != name && other.rsplit_once('-').is_some_and(|n| n.0 == pet) {
                    let _ = std::fs::remove_dir_all(old.path());
                }
            }
        } else {
            eprintln!("pet pictures ({ok}): {result}");
        }
    }
    drop(current);
    if let Some(window) = app.get_webview_window(&format!("bake-{job}")) {
        let _ = window.destroy();
    }
}

/// Everything that can put him on hold, as events.
fn observe() {
    let on = |center: &NSNotificationCenter, name: &str, act: fn(&mut Pet)| {
        let block = RcBlock::new(move |_: NonNull<NSNotification>| {
            with(act);
        });
        let token = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(&NSString::from_str(name)), None, Some(&NSOperationQueue::mainQueue()), &block)
        };
        std::mem::forget(token); // for as long as the app runs
    };
    let space = NSWorkspace::sharedWorkspace().notificationCenter();
    let shared = NSDistributedNotificationCenter::defaultCenter();
    on(&space, "NSWorkspaceScreensDidSleepNotification", |p| p.seen(false));
    on(&space, "NSWorkspaceSessionDidResignActiveNotification", |p| p.seen(false));
    on(&shared, "com.apple.screenIsLocked", |p| p.seen(false));
    on(&space, "NSWorkspaceScreensDidWakeNotification", |p| p.seen(p.shown()));
    on(&space, "NSWorkspaceSessionDidBecomeActiveNotification", |p| p.seen(p.shown()));
    on(&shared, "com.apple.screenIsUnlocked", |p| p.seen(true));
    let local = NSNotificationCenter::defaultCenter();
    on(&local, "NSWindowDidChangeOcclusionStateNotification", |p| p.seen(p.shown()));
    on(&local, "NSApplicationDidChangeScreenParametersNotification", |p| {
        if let (None, Some(mtm)) = (&p.press, MainThreadMarker::new()) {
            p.interrupt();
            p.mode = Mode::Rest;
            p.find_screen(Some((p.x, p.feet - 1.0)), mtm);
            p.play("rest", "still", false, 1.0);
            p.wait(1.0, 0.2);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Area = Area { left: 0.0, top: 30.0, right: 1500.0, bottom: 950.0 };

    #[test]
    fn walks_one_step_per_frame_and_stops_at_the_edge() {
        let (path, wall) = plan_walk((300.0, 950.0), 1.0, 2, 31, 1.0, 24.0, &[], AREA);
        assert_eq!((path.len(), wall), (62, false));
        assert_eq!(path[0], (301.0, 950.0));
        assert_eq!(path[61], (362.0, 950.0));
        let (path, wall) = plan_walk((110.0, 950.0), -1.0, 5, 31, 1.0, 24.0, &[], AREA);
        assert_eq!((path.len(), wall), (0, true));
    }

    #[test]
    fn climbs_down_from_a_window_that_is_gone() {
        let shelf = [(200.0, 600.0, 500.0, 900.0)];
        let (path, _) = plan_walk((300.0, 500.0), 1.0, 3, 31, 1.0, 24.0, &shelf, AREA);
        assert!(path.iter().all(|p| p.1 == 500.0));
        let (path, _) = plan_walk((300.0, 500.0), 1.0, 3, 31, 1.0, 24.0, &[], AREA);
        assert!(path.windows(2).all(|p| p[1].1 >= p[0].1) && path[92].1 > 600.0);
        assert_eq!(ground_below(300.0, 400.0, &shelf, AREA), 500.0);
        assert_eq!(ground_below(300.0, 520.0, &shelf, AREA), 950.0);
    }

    #[test]
    fn bubble_lines_keep_words_whole() {
        let width = |line: &str| line.chars().count() as f64 * 6.0;
        let lines = wrap("One commit keeps your 24-day streak going", 126.0, width);
        assert!(lines.iter().any(|l| l.contains("24-day")), "{lines:?}");
        assert!(lines.iter().all(|l| width(l) <= 126.0));
        assert_eq!(lines.join(" "), "One commit keeps your 24-day streak going");
    }

    #[test]
    fn clips_survive_the_disk() {
        let dir = std::env::temp_dir().join(format!("cw-clip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let clip = Clip { job: 1, name: "rest-".into(), fps: 24.0, ranges: HashMap::new(), w: 2, h: 2, cols: 2, x: -1.0, y: 0.0, rows: 1 };
        let pixels: Vec<u8> = (0..32).collect();
        write_clip(&dir, &clip, &pixels).unwrap();
        let (back, image) = read_clip(&dir.join("rest-.clip")).unwrap();
        assert_eq!((back.name.as_str(), image.width(), image.height()), ("rest-", 4, 2));
        assert_eq!(image.data().bytes(), pixels);
        std::fs::write(dir.join("rest-.clip"), b"{}\n").unwrap();
        assert!(read_clip(&dir.join("rest-.clip")).is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
