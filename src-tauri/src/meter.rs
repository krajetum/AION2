// DPS meter: starts the capture engine (crate `aion2-meter`, vendored from A2Tools) at app start,
// pushes "meter-update" events to every window, resets the fight after N seconds without
// activity, and shows the always-on-top overlay on activity / hides it when idle.
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use aion2_meter::engine::{Engine, Update};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// How often an update is computed (A2Tools' default rate), and resent when nothing changed.
const RATE: Duration = Duration::from_millis(200);
const RESEND: Duration = Duration::from_secs(3);
/// How often to ask which window is in front (for hiding the overlays on alt-tab).
const FRONT_CHECK: Duration = Duration::from_millis(500);
const OVERLAY: &str = "overlay";
const EVENTS: &str = "events";
const CUBE: &str = "cube";
const RADAR: &str = "radar";
const NET: &str = "net";
const SKILLS: &str = "skills";
const SOULS: &str = "souls";
/// The favourite field bosses overlay (`ui/BossOverlay.svelte`).
const BOSSFAV: &str = "bossfav";
/// The Daevanion optimizer's guide over the game (`DvGuideOverlay.svelte`): click-through but on its border, a place per board.
const DVGUIDE: &str = crate::places::GUIDE;
/// The guide's border band, CSS px (`ui/guide.ts` `GUIDE_BORDER`): × the screen scale for the pointer watch.
#[cfg_attr(not(windows), allow(dead_code))]
const GUIDE_BORDER: f64 = 16.0;
/// The "Edit overlays" panel (like the game's Edit HUD): every overlay that is on shows with a frame to drag and resize.
const HUD: &str = "hud";
/// Updates between two checks of the windows against what should show (5 × 200 ms).
const RECHECK_EVERY: u32 = 5;
/// The overlay windows, in the panel's order.
pub const OVERLAYS: [&str; 8] = [OVERLAY, EVENTS, CUBE, RADAR, NET, SOULS, SKILLS, BOSSFAV];

/// Seconds without damage, healing or damage taken before the fight resets (and the overlay hides).
const DEFAULT_IDLE_SECS: u32 = 15;

pub struct MeterState {
    engine: Mutex<Option<Arc<Engine>>>,
    /// Held while the engine starts, so it starts once; `engine` itself stays free for the commands.
    starting: Mutex<()>,
    auto: Mutex<Auto>,
}

struct Auto {
    /// The overlay is on: it shows when the fight moves and hides when it is idle.
    overlay: bool,
    /// The fight is on (or the overlay was just turned on): the overlay should be up.
    wanted: bool,
    /// The event countdown overlay is on.
    events: bool,
    /// The "hidden cube nearby" popup is on, and a cube is in view now.
    cube: bool,
    cube_near: bool,
    /// The cube popup's size: 1 = 260 × 96.
    cube_scale: f64,
    /// The radar (cubes around you, to lay over the game's minimap) is on. It shows with the cube popup's news only
    /// (a cube in view, or one just opened), so it needs no key to hide it (the player's choice, 2026-11-01).
    radar: bool,
    /// The small ping and packet loss overlay is on.
    net: bool,
    /// The skill cooldowns overlay is on, and the picks it shows (the app's `SeenPick[]`, for a window just made).
    skills: bool,
    skill_picks: Option<serde_json::Value>,
    /// At least one skill picked for the character played: the window shows only then (else it would sit over the game empty).
    skills_picked: bool,
    /// The squares show only in combat (`settings.skillOverlayMode` "combat", the default) rather than always.
    skills_combat: bool,
    /// You dealt or took damage within the idle time (`fighting`, `combat_activity.rs`): the squares' combat. Not the
    /// DPS meter's fight (heals grow it: a Cleric's squares never hid, 2026-12-17) nor your casts (a healer casts out of combat).
    fighting: bool,
    /// The soul points popup is on (`souls_popup`), and up until this time (ms): the last gain + its few seconds.
    souls: bool,
    souls_until: i64,
    souls_near: bool,
    /// The popup's last combo (the app's `SoulPop`), for a window that was just made (`souls_popup_state`).
    souls_pop: Option<serde_json::Value>,
    /// The popup's size: 1 = SOULS_SIZE (Settings: XS 0.7 … XL 1.6).
    souls_scale: f64,
    /// The favourite field bosses overlay is on, the tiles it shows (the app's `BossTile[]`, for a window just made),
    /// and whether there is a tile: it shows only then (no favourite due soon or alive: nothing over the game).
    bossfav: bool,
    boss_tiles: Option<serde_json::Value>,
    bossfav_any: bool,
    /// The Daevanion guide on (the optimizer's "Show in game") and the squares it was last sent (for a window made later).
    dvguide: bool,
    dv_guide: Option<serde_json::Value>,
    /// Hide the overlays while another window than the game is in front (alt-tab).
    follow_game: bool,
    /// The game window was in front at the last check.
    front: bool,
    /// Background opacity of the overlays, 20..=100 %.
    opacity: u8,
    /// 0 = never reset or hide.
    idle: Duration,
    /// The DPS page's filter ("all" | "party" | "me", `meter_who`): kept here so a choice sent before the engine exists applies at start.
    who: String,
    last_active: Instant,
    /// Sum of damage, healing and damage taken at the last update: it grows while the fight goes on.
    last_total: f64,
    /// "Edit overlays" is open: every overlay that is on shows, whatever is in front and whatever it has to say.
    edit: bool,
    /// Where the overlays were when editing began (Cancel puts them back).
    edit_from: Vec<(String, crate::places::Place)>,
}

impl Auto {
    /// Which overlays should be on screen.
    fn visible(&self) -> Visible {
        let front = self.front || !self.follow_game;
        if self.edit {
            return Visible { dps: self.overlay, events: self.events, cube: self.cube, radar: self.radar, net: self.net, souls: self.souls, skills: self.skills, bossfav: self.bossfav, dvguide: self.dvguide };
        }
        Visible {
            dps: self.overlay && self.wanted && front,
            events: self.events && front,
            cube: self.cube && self.cube_near && front,
            radar: self.radar && self.cube_near && front,
            net: self.net && front,
            souls: self.souls && self.souls_near && front,
            skills: self.skills && self.skills_picked && front && (!self.skills_combat || self.fighting),
            bossfav: self.bossfav && self.bossfav_any && front,
            dvguide: self.dvguide && front,
        }
    }
    fn any(&self) -> bool {
        self.overlay || self.events || self.cube || self.radar || self.net || self.souls || self.skills || self.bossfav || self.dvguide
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Visible {
    dps: bool,
    events: bool,
    cube: bool,
    radar: bool,
    net: bool,
    souls: bool,
    skills: bool,
    bossfav: bool,
    dvguide: bool,
}

impl Default for MeterState {
    fn default() -> Self {
        Self {
            engine: Mutex::new(None),
            starting: Mutex::new(()),
            auto: Mutex::new(Auto {
                overlay: false,
                wanted: false,
                events: false,
                cube: false,
                cube_near: false,
                cube_scale: 1.0,
                radar: false,
                net: false,
                skills: false,
                skill_picks: None,
                skills_picked: false,
                skills_combat: true,
                fighting: false,
                souls: false,
                souls_until: 0,
                souls_near: false,
                souls_pop: None,
                souls_scale: 1.0,
                bossfav: false,
                boss_tiles: None,
                bossfav_any: false,
                dvguide: false,
                dv_guide: None,
                follow_game: true,
                front: true,
                opacity: 90,
                idle: Duration::from_secs(DEFAULT_IDLE_SECS as u64),
                who: "all".into(),
                last_active: Instant::now(),
                last_total: 0.0,
                edit: false,
                edit_from: Vec::new(),
            }),
        }
    }
}

fn engine(app: &AppHandle) -> Option<Arc<Engine>> {
    app.state::<MeterState>().engine.lock().ok()?.clone()
}

fn fight_total(u: &Update) -> f64 {
    u.fight.rows.iter().map(|r| r.damage + r.heal + r.damage_taken as f64).sum()
}

/// How long the cube popup stays up after a cube is opened ("Cube opened").
const OPENED_SHOWN_MS: i64 = 5_000;
const CUBE_SIZE: (f64, f64) = (260.0, 96.0);
/// The soul points popup at size M (Settings).
const SOULS_SIZE: (f64, f64) = (220.0, 84.0);
/// The soul popup listing several pets (a chest): wider, and one row per pet more (`SoulsOverlay.svelte` `.rows`).
const SOULS_LIST_W: f64 = 280.0;
const SOULS_ROW_H: f64 = 17.0;
/// The popup's window size at scale `k` with `rows` pets listed (0 = one pet: the usual size).
fn souls_size(k: f64, rows: u32) -> (f64, f64) {
    if rows < 2 {
        (SOULS_SIZE.0 * k, SOULS_SIZE.1 * k)
    } else {
        (SOULS_LIST_W * k, (SOULS_SIZE.1 + SOULS_ROW_H * f64::from(rows.min(40))) * k)
    }
}

/// The cube popup has something to say: a cube in view, or one opened in the last few seconds.
fn cube_news(c: &aion2_meter::cubes::Cubes, now_ms: i64) -> bool {
    !c.live.is_empty() || c.opened.last().is_some_and(|o| now_ms - o.at_ms < OPENED_SHOWN_MS)
}

/// What the idle watch should do this update.
#[derive(Debug, PartialEq)]
enum Step {
    Nothing,
    /// The fight moved: show the overlay if it is on.
    Active,
    /// Idle: reset the fight (`true`) or there was nothing to reset, then hide the overlay.
    Idle(bool),
}

/// The fight is "active" while its totals grow (a reset or the switch to "My party" only shrinks
/// them); after `idle` without growth it resets. Never while paused.
fn idle_step(a: &mut Auto, total: f64, paused: bool, now: Instant) -> Step {
    if paused {
        a.last_active = now;
        a.last_total = total;
        return Step::Nothing;
    }
    let grew = total > a.last_total;
    a.last_total = total;
    if grew {
        a.last_active = now;
        return Step::Active;
    }
    if !a.idle.is_zero() && now.duration_since(a.last_active) >= a.idle {
        a.last_active = now; // once per idle period
        return Step::Idle(total > 0.0);
    }
    Step::Nothing
}

/// The idle watch's step, applied: the DPS overlay up or down.
fn watch(a: &mut Auto, total: f64, paused: bool, now: Instant) -> Step {
    let step = idle_step(a, total, paused, now);
    match step {
        Step::Active => a.wanted = true,
        Step::Idle(_) => a.wanted = false,
        Step::Nothing => {}
    }
    step
}

/// Your last hit (dealt or taken) within the idle time (idle 0 = never over, as the DPS meter's fight; none seen = no).
fn recent(last_ms: i64, now_ms: i64, idle: Duration) -> bool {
    last_ms > 0 && (idle.is_zero() || now_ms - last_ms < idle.as_millis() as i64)
}

/// With the DPS idle reset off (0), "In combat" on the DPS header lasts this long after your last hit (the squares keep `recent`).
const COMBAT_TEXT: Duration = Duration::from_secs(15);

/// The DPS header's "In combat": your last hit within the idle seconds, or `COMBAT_TEXT` when the idle reset is off.
fn fighting_now(last_ms: i64, now_ms: i64, idle: Duration) -> bool {
    recent(last_ms, now_ms, if idle.is_zero() { COMBAT_TEXT } else { idle })
}

/// The emitted update with "fighting" (`MeterUpdate.fighting`); false while not connected: the last hit outlives the game.
fn with_fighting(mut v: serde_json::Value, fighting: bool, connected: bool) -> serde_json::Value {
    if let Some(o) = v.as_object_mut() {
        o.insert("fighting".into(), serde_json::Value::Bool(fighting && connected));
    }
    v
}

/// Starts capturing (once; later calls only return the current update). The main window calls
/// it at startup: boss timers, Odyle energy, character detection and the arena log need it.
///
/// Async, and the start itself on a blocking thread: a synchronous command runs on the UI thread,
/// and starting the capture asks Npcap for every network device, which on some PCs takes long or
/// never returns. The window then stayed white and "not responding" from launch (2026-10-24, every
/// version since the meter came in; 0.3.0, before it, was fine).
#[tauri::command]
pub async fn meter_start(app: AppHandle) -> Result<Update, String> {
    tauri::async_runtime::spawn_blocking(move || start(app)).await.map_err(|e| e.to_string())
}

fn start(app: AppHandle) -> Update {
    let e = {
        let state = app.state::<MeterState>();
        let _once = state.starting.lock().expect("meter state poisoned");
        if let Some(e) = engine(&app) {
            return e.update();
        }
        let e = Engine::start();
        *state.engine.lock().expect("meter state poisoned") = Some(e.clone());
        // After storing the engine: a `meter_who` landing meanwhile reaches it, one before is read here.
        let who = state.auto.lock().map(|a| a.who.clone()).unwrap_or_default();
        e.set_who(&who);
        e
    };
    let first = e.update();
    std::thread::Builder::new()
        .name("meter-updates".into())
        .spawn(move || {
            let mut last: Option<serde_json::Value> = None;
            let mut sent = Instant::now();
            let mut front_checked = Instant::now() - FRONT_CHECK;
            let mut shown: Option<Visible> = None;
            let mut checks = 0u32;
            loop {
                std::thread::sleep(RATE);
                let mut u = e.update();
                // The game in front? Asked twice a second, and only when it matters, never while holding
                // `auto`: the commands that change the overlays lock it on the UI thread.
                let front = {
                    let state = app.state::<MeterState>();
                    let a = state.auto.lock().expect("meter state poisoned");
                    a.follow_game && a.any() && front_checked.elapsed() >= FRONT_CHECK
                }
                .then(|| {
                    front_checked = Instant::now();
                    aion2_meter::platform::window_detector::is_aion2_foreground()
                });
                let (step, want, fighting) = {
                    let state = app.state::<MeterState>();
                    let mut a = state.auto.lock().expect("meter state poisoned");
                    let step = watch(&mut a, fight_total(&u), u.paused, Instant::now());
                    let (last_hit, now) = (aion2_meter::combat_activity::last_hit_ms(), aion2_meter::clock::now_ms());
                    a.fighting = recent(last_hit, now, a.idle);
                    let fighting = fighting_now(last_hit, now, a.idle);
                    a.cube_near = cube_news(&u.cubes, aion2_meter::clock::now_ms());
                    a.souls_near = aion2_meter::clock::now_ms() < a.souls_until;
                    if let Some(f) = front {
                        a.front = f;
                    }
                    (step, a.visible(), fighting)
                };
                if let Step::Idle(true) = step {
                    e.reset();
                    u = e.update();
                }
                // Once a second the windows are checked against what should show too, not only on a change: after
                // "Edit overlays" the cube popup and the radar stayed on screen with no cube (2026-11-24).
                checks = (checks + 1) % RECHECK_EVERY;
                if Some(want) != shown || checks == 0 {
                    let check = Some(want) == shown;
                    for (label, on) in [(OVERLAY, want.dps), (EVENTS, want.events), (CUBE, want.cube), (RADAR, want.radar), (NET, want.net), (SOULS, want.souls), (BOSSFAV, want.bossfav), (DVGUIDE, want.dvguide)] {
                        if !check {
                            set_visible(&app, label, on);
                        } else if let Some(w) = app.get_webview_window(label) {
                            if w.is_visible().unwrap_or(on) != on {
                                set_visible(&app, label, on);
                            }
                        }
                    }
                    shown = Some(want);
                }
                // The skill squares: one window per picked skill (skill_squares.rs), checked every tick (cheap).
                if want.skills {
                    crate::skill_squares::sync(&app, true, true);
                } else if app.state::<MeterState>().auto.lock().map(|a| a.skills && a.skills_picked).unwrap_or(false) {
                    // On and picked but not to be seen (out of combat, alt-tab): made and kept hidden.
                    crate::skill_squares::sync(&app, true, false);
                } else {
                    crate::skill_squares::sync(&app, false, false);
                }
                crate::places::flush();
                let v = with_fighting(serde_json::to_value(&u).unwrap_or_default(), fighting, u.status == "connected");
                if last.as_ref() != Some(&v) || sent.elapsed() >= RESEND {
                    let _ = app.emit("meter-update", &v);
                    last = Some(v);
                    sent = Instant::now();
                }
            }
        })
        .ok();
    first
}

#[tauri::command]
pub fn meter_reset(app: AppHandle) {
    if let Some(e) = engine(&app) {
        e.reset();
    }
}

#[tauri::command]
pub fn meter_pause(app: AppHandle, paused: bool) {
    if let Some(e) = engine(&app) {
        e.set_paused(paused);
    }
}

#[tauri::command]
pub fn meter_target_mode(app: AppHandle, mode: String) {
    if let Some(e) = engine(&app) {
        e.set_target_mode(&mode);
    }
}

/// Arms a Training Dummy run (`id` = the app's run id): goal "damage" with `damage`, else a time run with `limit_ms` (none = no limit).
#[tauri::command]
pub fn dummy_arm(id: i64, goal: String, limit_ms: Option<i64>, damage: Option<i64>) {
    use aion2_meter::dummy_run::Arm;
    let goal = dummy_goal(&goal, limit_ms, damage);
    // The run is the meter crate's global: it works before the engine exists (it is fed once the capture runs).
    aion2_meter::dummy_run::arm(Arm { goal, id });
}

fn dummy_goal(goal: &str, limit_ms: Option<i64>, damage: Option<i64>) -> aion2_meter::dummy_run::Goal {
    use aion2_meter::dummy_run::Goal;
    match (goal, damage) {
        ("damage", Some(d)) if d > 0 => Goal::Damage(d),
        _ => Goal::Time(limit_ms.filter(|&l| l > 0)),
    }
}

/// The armed run `id`'s goal changed on the page: true when taken (false once it runs: the page keeps the run's goal).
#[tauri::command]
pub fn dummy_set_goal(id: i64, goal: String, limit_ms: Option<i64>, damage: Option<i64>) -> bool {
    aion2_meter::dummy_run::set_goal(id, dummy_goal(&goal, limit_ms, damage))
}

/// Ends the running Training Dummy run now (kept).
#[tauri::command]
pub fn dummy_stop() {
    aion2_meter::dummy_run::stop(aion2_meter::clock::now_ms());
}

/// Drops the Training Dummy run, armed or going.
#[tauri::command]
pub fn dummy_cancel() {
    aion2_meter::dummy_run::cancel();
}

/// Whose rows the meter sends: "all" | "party" | "me". Works before the engine starts: kept and applied at launch.
#[tauri::command]
pub fn meter_who(app: AppHandle, who: String) {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.who = who.clone();
    }
    if let Some(e) = engine(&app) {
        e.set_who(&who);
    }
}

/// What the rows are ranked by: "damage" | "healing" | "taken". The overlay follows it.
#[tauri::command]
pub fn meter_view(app: AppHandle, view: String) {
    if let Some(e) = engine(&app) {
        e.set_view(&view);
    }
}

/// The players whose skill breakdown is open: only they get per-skill details in the updates.
#[tauri::command]
pub fn meter_watch(app: AppHandle, ids: Vec<i32>) {
    if let Some(e) = engine(&app) {
        e.watch_skills(ids);
    }
}

#[tauri::command]
pub fn meter_reconnect(app: AppHandle) {
    if let Some(e) = engine(&app) {
        e.reconnect();
    }
}

/// Seconds without activity before the fight resets and the overlay hides (0 = never).
/// Works before the engine starts: the setting is applied at launch.
#[tauri::command]
pub fn meter_idle(app: AppHandle, secs: u32) {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.idle = Duration::from_secs(secs.min(3600) as u64);
    }
}

/// Turns the overlay on or off. On, it shows whenever the fight moves (now too, with `show_now`),
/// hides after the idle time and while another window is in front; off, it closes.
/// The update thread shows and hides the windows (and builds them: never inside a synchronous
/// command, which on Windows deadlocks WebView2 and leaves a blank white window).
#[tauri::command]
pub async fn meter_overlay(app: AppHandle, show: bool, show_now: Option<bool>) -> Result<(), String> {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.overlay = show;
        a.wanted = show && show_now.unwrap_or(true);
        a.last_active = Instant::now();
    }
    // The main window's button follows it, also when it is turned off from the overlay.
    let _ = app.emit("meter-overlay", show);
    if !show {
        close(&app, OVERLAY);
    }
    Ok(())
}

/// Hides the overlay until the fight moves again (it stays on).
#[tauri::command]
pub fn meter_overlay_hide(app: AppHandle) {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.wanted = false;
    }
}

/// The event countdown overlay on or off (it hides with the DPS overlay while another window is in front).
#[tauri::command]
pub async fn events_overlay(app: AppHandle, show: bool) -> Result<(), String> {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.events = show;
    }
    // The main window saves the switch, also when it is turned off from the overlay itself.
    let _ = app.emit("events-overlay", show);
    if !show {
        close(&app, EVENTS);
    }
    Ok(())
}

/// Overlay behaviour: hide while another window than the game is in front, and background opacity (20..=100 %).
#[tauri::command]
pub fn overlay_style(app: AppHandle, follow_game: bool, opacity: u8) {
    let opacity = opacity.clamp(20, 100);
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.follow_game = follow_game;
        if !follow_game {
            a.front = true;
        }
        a.opacity = opacity;
    }
    let _ = app.emit("overlay-opacity", opacity);
}

/// The overlays' background opacity, for an overlay window as it opens.
#[tauri::command]
pub fn overlay_opacity(app: AppHandle) -> u8 {
    app.state::<MeterState>().auto.lock().map(|a| a.opacity).unwrap_or(90)
}

/// Packet recorder (Settings > Diagnostics): what `kinds` asks for (the game connection's frames, frames with a known
/// item, the game's other connections) goes to a text file in Downloads, with the player's marks, to find new records.
/// `items` = item code → name. Stops by itself after 15 minutes or 200 MB.
#[tauri::command]
pub fn recorder_start(
    app: AppHandle,
    kinds: Option<aion2_meter::recorder::Kinds>,
    items: Option<std::collections::HashMap<u32, String>>,
) -> Result<aion2_meter::recorder::RecorderStatus, String> {
    let dir = app.path().download_dir().or_else(|_| app.path().app_data_dir()).map_err(|e| e.to_string())?;
    aion2_meter::recorder::start_with(&dir, kinds.unwrap_or_default(), items.unwrap_or_default())
        .map_err(|e| format!("Could not create the recording file: {e}"))?;
    Ok(aion2_meter::recorder::status())
}

#[tauri::command]
pub fn recorder_mark(label: String) -> aion2_meter::recorder::RecorderStatus {
    aion2_meter::recorder::mark(&label);
    aion2_meter::recorder::status()
}

#[tauri::command]
pub fn recorder_stop() -> aion2_meter::recorder::RecorderStatus {
    aion2_meter::recorder::stop()
}

#[tauri::command]
pub fn recorder_status() -> aion2_meter::recorder::RecorderStatus {
    aion2_meter::recorder::status()
}

/// The "hidden cube nearby" popup on or off, and its size (`scale`, 0.6..2, 1 = 260 × 96): it shows
/// while a cube is in view and for a few seconds after one is opened.
#[tauri::command]
pub async fn cube_popup(app: AppHandle, show: bool, scale: Option<f64>) -> Result<(), String> {
    let scale = scale.unwrap_or(1.0).clamp(0.6, 2.0);
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.cube = show;
        a.cube_scale = scale;
    }
    match app.get_webview_window(CUBE) {
        Some(w) if show => {
            let _ = w.set_size(tauri::LogicalSize::new(CUBE_SIZE.0 * scale, CUBE_SIZE.1 * scale));
        }
        Some(_) => close(&app, CUBE),
        None => {}
    }
    Ok(())
}

/// The radar on or off: cubes around you, north up, to lay over the game's minimap; on screen only while a cube is
/// in view or was just opened (as the cube popup).
#[tauri::command]
pub async fn radar_overlay(app: AppHandle, show: bool) -> Result<(), String> {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.radar = show;
    }
    if !show {
        close(&app, RADAR);
    }
    Ok(())
}

/// The small ping and packet loss overlay on or off (it hides with the others while another window is in front).
#[tauri::command]
pub async fn net_overlay(app: AppHandle, show: bool) -> Result<(), String> {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.net = show;
    }
    // The main window saves the switch, also when it is turned off from the overlay itself.
    let _ = app.emit("net-overlay", show);
    if !show {
        close(&app, NET);
    }
    Ok(())
}

/// The favourite field bosses overlay on or off (it hides with the others while another window is in front).
#[tauri::command]
pub async fn boss_overlay(app: AppHandle, show: bool) -> Result<(), String> {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.bossfav = show;
    }
    // The main window saves the switch, also when it is turned off from the HUD panel.
    let _ = app.emit("boss-overlay", show);
    if !show {
        close(&app, BOSSFAV);
    }
    Ok(())
}

/// The overlay's tiles (the app's `BossTile[]`, computed on its clock): kept for a window made later
/// (`boss_tiles_state`), sent to an open one as `boss-tiles`.
#[tauri::command]
pub fn boss_tiles(app: AppHandle, tiles: serde_json::Value) {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.bossfav_any = tiles.as_array().is_some_and(|t| !t.is_empty());
        a.boss_tiles = Some(tiles.clone());
    }
    let _ = app.emit("boss-tiles", tiles);
}

#[tauri::command]
pub fn boss_tiles_state(app: AppHandle) -> Option<serde_json::Value> {
    app.state::<MeterState>().auto.lock().ok()?.boss_tiles.clone()
}

/// The Daevanion guide (the optimizer's "Show in game"): None = off and closed; Some = the shown board's squares
/// (`DvGuide`), kept for a window made later and sent to an open one as `dv-guide`. Another board = the window goes to
/// that board's own place (`places::show_board`). No window call while `auto` is held. Sync: the page's calls run in order.
#[tauri::command]
pub fn dv_guide(app: AppHandle, guide: Option<serde_json::Value>) -> Result<(), String> {
    let Some(g) = guide else {
        if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
            a.dvguide = false;
            a.dv_guide = None;
        }
        close(&app, DVGUIDE);
        return Ok(());
    };
    let board = g.get("board").and_then(|b| b.as_str()).unwrap_or_default().to_string();
    let changed = {
        let state = app.state::<MeterState>();
        let mut a = state.auto.lock().map_err(|e| e.to_string())?;
        let before = a.dv_guide.as_ref().and_then(|v| v.get("board")).and_then(|b| b.as_str()).map(str::to_string);
        a.dvguide = true;
        a.dv_guide = Some(g.clone());
        before.as_deref() != Some(board.as_str())
    };
    let w = app.get_webview_window(DVGUIDE);
    if let (true, Some(w)) = (changed, &w) {
        crate::places::keep_board(w); // the old board's place as the window stands now (a drag's events may still be queued)
    }
    crate::places::set_board(&board);
    if let (true, Some(w)) = (changed, &w) {
        crate::places::show_board(&app, w);
    }
    let _ = app.emit("dv-guide", g);
    Ok(())
}

#[tauri::command]
pub fn dv_guide_state(app: AppHandle) -> Option<serde_json::Value> {
    app.state::<MeterState>().auto.lock().ok()?.dv_guide.clone()
}

/// The pointer within `band` (physical px) of an edge of the window rect (x, y, w, h): the guide catches it there.
#[cfg_attr(not(windows), allow(dead_code))]
fn on_border((px, py): (f64, f64), (x, y, w, h): (f64, f64, f64, f64), band: f64) -> bool {
    let inside = px >= x && py >= y && px < x + w && py < y + h;
    inside && (px < x + band || py < y + band || px >= x + w - band || py >= y + h - band)
}

#[cfg_attr(not(windows), allow(dead_code))]
static GUIDE_WATCH: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// While the guide window exists: every 30 ms, catch the pointer on its border (resize, move) and let it through elsewhere;
/// never back to click-through while the left button is down (a press or a resize going on). Win32 reads of the OS's cursor and
/// button and of our own window's rect, on the HWND read once (no UI-thread round trip a tick); nothing from the game. The style is
/// checked every tick (tao may rewrite it). A new guide window (closed and reopened) is picked up with a fresh state; ends when none.
#[cfg(windows)]
fn guide_watch(app: AppHandle) {
    use std::sync::atomic::Ordering;
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect, IsWindow, IsWindowVisible};
    if GUIDE_WATCH.swap(true, Ordering::SeqCst) {
        return;
    }
    let spawned = std::thread::Builder::new().name("dvguide-watch".into()).spawn(move || {
        let window = |app: &AppHandle| app.get_webview_window(DVGUIDE).and_then(|w| Some((w.hwnd().ok()?.0 as isize, w.scale_factor().unwrap_or(1.0))));
        let Some((mut raw, mut scale)) = window(&app) else {
            GUIDE_WATCH.store(false, Ordering::SeqCst);
            return;
        };
        let mut catching = false;
        let mut ticks = 0u32;
        loop {
            let h = HWND(raw as _);
            if !unsafe { IsWindow(Some(h)) }.as_bool() {
                // Closed: a guide reopened since gets a fresh watch state, else the watch ends.
                match window(&app) {
                    Some((r, s)) if r != raw => (raw, scale, catching) = (r, s, false),
                    _ => break,
                }
                continue;
            }
            ticks = ticks.wrapping_add(1);
            if ticks % 33 == 0 {
                if let Some((_, s)) = window(&app) {
                    scale = s; // about once a second
                }
            }
            let (mut p, mut r) = (POINT::default(), RECT::default());
            if unsafe { IsWindowVisible(h) }.as_bool() && unsafe { GetCursorPos(&mut p) }.is_ok() && unsafe { GetWindowRect(h, &mut r) }.is_ok() {
                let rect = (r.left as f64, r.top as f64, (r.right - r.left) as f64, (r.bottom - r.top) as f64);
                let down = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } as u16 & 0x8000 != 0;
                catching = on_border((p.x as f64, p.y as f64), rect, GUIDE_BORDER * scale) || (catching && down);
                set_click_through(h, !catching); // writes only when the style differs
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        GUIDE_WATCH.store(false, Ordering::SeqCst);
    });
    if spawned.is_err() {
        GUIDE_WATCH.store(false, Ordering::SeqCst);
    }
}

#[cfg(not(windows))]
fn guide_watch(_app: AppHandle) {}

/// Lets clicks through the window (or not) with its own extended style, never tao's `set_ignore_cursor_events`: tao re-applies
/// its window state and ends in `ShowWindow(SW_SHOW)`, which would take the focus from the game and show a hidden guide. The same
/// styles tao uses for it (`WS_EX_LAYERED | WS_EX_TRANSPARENT` on, both off), written only when they differ.
#[cfg(windows)]
fn set_click_through(h: windows::Win32::Foundation::HWND, on: bool) {
    use windows::Win32::UI::WindowsAndMessaging::*;
    let both = (WS_EX_LAYERED.0 | WS_EX_TRANSPARENT.0) as isize;
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        let next = if on { ex | both } else { ex & !both };
        if next != ex {
            SetWindowLongPtrW(h, GWL_EXSTYLE, next);
        }
    }
}

/// Click-through for a window by its handle (`set_click_through`), from the build: the guide starts letting clicks through.
#[cfg(windows)]
fn click_through(w: &tauri::WebviewWindow, on: bool) {
    if let Ok(h) = w.hwnd() {
        set_click_through(h, on);
    }
}

#[cfg(not(windows))]
fn click_through(_w: &tauri::WebviewWindow, _on: bool) {}

/// The skill cooldowns overlay on or off (it hides with the others while another window is in front).
#[tauri::command]
pub async fn skill_overlay(app: AppHandle, show: bool) -> Result<(), String> {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.skills = show;
    }
    // The main window saves the switch, also when it is turned off from the overlay itself.
    let _ = app.emit("skill-overlay", show);
    if !show {
        close(&app, SKILLS);
        crate::skill_squares::sync(&app, false, false);
    }
    Ok(())
}

/// The squares only in combat (`true`, `settings.skillOverlayMode` "combat") or always.
#[tauri::command]
pub fn skill_overlay_mode(app: AppHandle, combat: bool) {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.skills_combat = combat;
    }
}

/// The skills the overlay shows (the app's picks for the character played, in order): kept for a window made later
/// (`skill_picks_state`), sent to an open one as `skill-picks`.
#[tauri::command]
pub fn skill_picks(app: AppHandle, picks: serde_json::Value) {
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.skills_picked = picks.as_array().is_some_and(|p| !p.is_empty());
        let ids: Vec<i64> = picks.as_array().into_iter().flatten().filter_map(|p| p.get("skill")?.as_i64()).collect();
        crate::skill_squares::set_picks(&ids);
        a.skill_picks = Some(picks.clone());
    }
    let _ = app.emit("skill-picks", picks);
}

#[tauri::command]
pub fn skill_picks_state(app: AppHandle) -> Option<serde_json::Value> {
    app.state::<MeterState>().auto.lock().ok()?.skill_picks.clone()
}

/// The soul points popup: `on` = the switch (Settings), `scale` = its size; `pop` = the app's combo
/// (`domain/soul-pop.ts` `SoulPop`), shown until `until_ms` (wall clock, ms). The window is made hidden as soon as the
/// switch is on, so it is loaded when the first gain comes (made then, it showed for a moment only); a window made
/// later asks for the last pop with `souls_popup_state`, the others come as `souls-pop` events.
#[tauri::command]
pub async fn souls_popup(app: AppHandle, on: bool, pop: Option<serde_json::Value>, until_ms: Option<i64>, scale: Option<f64>, rows: Option<u32>) -> Result<(), String> {
    let scale = scale.map(|k| k.clamp(0.5, 2.0));
    let mut k_now = 1.0;
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        a.souls = on;
        if let Some(k) = scale {
            a.souls_scale = k;
        }
        if let (Some(p), Some(t)) = (&pop, until_ms) {
            a.souls_pop = Some(p.clone());
            a.souls_until = t;
        }
        k_now = a.souls_scale;
    }
    if let Some(p) = pop {
        let _ = app.emit("souls-pop", p);
    }
    match app.get_webview_window(SOULS) {
        _ if !on => close(&app, SOULS),
        Some(w) => {
            // A new size (Settings) or a pop: the window fits the pets it lists (several at once from a chest).
            if scale.is_some() || rows.is_some() {
                let (sw, sh) = souls_size(k_now, rows.unwrap_or(0));
                let _ = w.set_size(tauri::LogicalSize::new(sw, sh));
            }
        }
        None => {
            if let Err(e) = build(&app, SOULS) {
                eprintln!("souls popup: {e}");
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn souls_popup_state(app: AppHandle) -> Option<serde_json::Value> {
    app.state::<MeterState>().auto.lock().ok()?.souls_pop.clone()
}

/// The cube codes learned in earlier sessions (saved by the app), so cubes are known at once.
#[tauri::command]
pub fn meter_cube_codes(codes: Vec<u32>) {
    aion2_meter::cubes::set_codes(&codes);
}

/// The Crafting page's item codes: their pieces in the inventory come with the wallet (`currencies.rs`).
#[tauri::command]
pub fn meter_item_codes(codes: Vec<u32>) {
    aion2_meter::currencies::set_item_codes(&codes);
}

/// "Edit overlays" on or off. On: every overlay that is on shows with a frame (`hud-edit` event) and the panel
/// opens in the middle of the screen; where they are now is kept for `hud_cancel`. Off: the panel closes, the
/// overlays go back to showing only when they have something to say; their places stay as they were moved.
#[tauri::command]
pub async fn hud_edit(app: AppHandle, on: bool) -> Result<(), String> {
    let from = if on { crate::places::now(&app, &overlay_labels(&app).iter().map(String::as_str).collect::<Vec<_>>()) } else { Vec::new() };
    if let Ok(mut a) = app.state::<MeterState>().auto.lock() {
        if on && !a.edit {
            a.edit_from = from;
        }
        a.edit = on;
    }
    let _ = app.emit("hud-edit", on);
    match app.get_webview_window(HUD) {
        Some(w) if on => {
            let _ = w.show();
            let _ = w.set_focus();
        }
        Some(_) => close(&app, HUD),
        None if on => build(&app, HUD)?,
        None => {}
    }
    Ok(())
}

/// Whether "Edit overlays" is open (for an overlay window as it opens).
#[tauri::command]
pub fn hud_edit_state(app: AppHandle) -> bool {
    app.state::<MeterState>().auto.lock().map(|a| a.edit).unwrap_or(false)
}

/// Cancel: the overlays back where they were when editing began, then editing ends.
#[tauri::command]
pub async fn hud_cancel(app: AppHandle) -> Result<(), String> {
    let from = app.state::<MeterState>().auto.lock().map(|a| a.edit_from.clone()).unwrap_or_default();
    crate::places::put(&app, &from);
    hud_edit(app, false).await
}

/// Where each overlay is now (physical pixels; size only for the ones the player sizes by hand).
#[tauri::command]
pub fn overlay_places(app: AppHandle) -> Vec<(String, crate::places::Place)> {
    crate::places::now(&app, &overlay_labels(&app).iter().map(String::as_str).collect::<Vec<_>>())
}

/// Moves (and sizes) the overlays to a preset's places, open or not.
#[tauri::command]
pub fn overlay_set_places(app: AppHandle, places: Vec<(String, crate::places::Place)>) {
    let places: Vec<_> =
        places.into_iter().filter(|(l, _)| OVERLAYS.contains(&l.as_str()) || crate::skill_squares::is_square(l)).collect();
    crate::places::put(&app, &places);
}

/// The overlays' labels with the skill squares open now (their spots go into presets and Cancel too).
fn overlay_labels(app: &AppHandle) -> Vec<String> {
    let mut v: Vec<String> = OVERLAYS.iter().map(|s| s.to_string()).collect();
    v.extend(crate::skill_squares::open_labels(app));
    v
}

fn close(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.close();
    }
}

fn set_visible(app: &AppHandle, label: &str, on: bool) {
    match (app.get_webview_window(label), on) {
        (Some(w), true) => {
            if !w.is_visible().unwrap_or(false) {
                show_quiet(&w);
            }
        }
        (Some(w), false) => hide_quiet(&w),
        (None, true) => {
            if let Err(e) = build(app, label) {
                eprintln!("{label} overlay: {e}");
            } else if label == SOULS || label == DVGUIDE {
                if let Some(w) = app.get_webview_window(label) {
                    if label == DVGUIDE {
                        click_through(&w, true);
                        crate::places::show_board(app, &w);
                        guide_watch(app.clone());
                    }
                    show_quiet(&w);
                }
            }
        }
        (None, false) => {}
    }
}

/// Shows an overlay window without activating it, back on top of the always-on-top windows
/// (tao's `show()` = `SW_SHOW`, which takes the focus from the game). Posted to the window's thread:
/// this runs on the meter's thread. `hwnd()` failing = the window is gone: nothing to do.
#[cfg(windows)]
pub(crate) fn show_quiet(w: &tauri::WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::*;
    if let Ok(h) = w.hwnd() {
        let flags = SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS;
        let _ = unsafe { SetWindowPos(h, Some(HWND_TOPMOST), 0, 0, 0, 0, flags) };
    }
}

/// Hides it the same way: tao only sends `ShowWindow` when its own flags change, so a window shown through
/// Win32 must be hidden through Win32 too (overlays are not maximizable: no flag ever changes on them).
#[cfg(windows)]
pub(crate) fn hide_quiet(w: &tauri::WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_HIDE};
    if let Ok(h) = w.hwnd() {
        let _ = unsafe { ShowWindowAsync(h, SW_HIDE) };
    }
}

#[cfg(not(windows))]
pub(crate) fn show_quiet(w: &tauri::WebviewWindow) {
    let _ = w.show();
}

#[cfg(not(windows))]
pub(crate) fn hide_quiet(w: &tauri::WebviewWindow) {
    let _ = w.hide();
}

/// Overlays whose size the player sets by dragging their corner (remembered with their spot): the cube and
/// soul points popups take theirs from Settings, the events overlay's height follows its list.
pub fn sized_by_hand(label: &str) -> crate::places::Sizing {
    use crate::places::Sizing;
    match label {
        OVERLAY | RADAR | NET | SKILLS | BOSSFAV | DVGUIDE => Sizing::Both,
        EVENTS => Sizing::Width,
        _ => Sizing::None,
    }
}

/// A borderless, transparent, always-on-top window that never takes the focus from the game.
/// Over the game it needs borderless/windowed fullscreen.
fn build(app: &AppHandle, label: &str) -> Result<(), String> {
    if label == HUD {
        let mut b = WebviewWindowBuilder::new(app, HUD, WebviewUrl::App("index.html#hud".into()));
        let (w, h) = (380.0, 560.0);
        if let Ok(Some(m)) = app.primary_monitor() {
            let size = m.size().to_logical::<f64>(m.scale_factor());
            let at = m.position().to_logical::<f64>(m.scale_factor());
            b = b.position(at.x + (size.width - w) / 2.0, at.y + (size.height - h) / 2.0);
        }
        return b
            .title("AION 2 Companion – Edit overlays")
            .inner_size(w, h)
            .min_inner_size(320.0, 360.0)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(false)
            .resizable(true)
            .build()
            .map(|_| ())
            .map_err(|e| e.to_string());
    }
    let (title, w, h, min_w, min_h) = if label == EVENTS {
        ("AION 2 Companion – Events", 300.0, 230.0, 200.0, 80.0)
    } else if label == NET {
        ("AION 2 Companion – Network", 150.0, 34.0, 110.0, 28.0)
    } else if label == DVGUIDE {
        ("AION 2 Companion – Daevanion guide", 520.0, 520.0, 160.0, 160.0)
    } else if label == BOSSFAV {
        ("AION 2 Companion – Favourite bosses", 300.0, 110.0, 96.0, 60.0)
    } else if label == SKILLS {
        ("AION 2 Companion – Skill cooldowns", 260.0, 56.0, 60.0, 32.0)
    } else if label == RADAR {
        ("AION 2 Companion – Radar", 220.0, 220.0, 120.0, 120.0)
    } else if label == SOULS {
        let k = app.state::<MeterState>().auto.lock().map(|a| a.souls_scale).unwrap_or(1.0);
        ("AION 2 Companion – Soul points", SOULS_SIZE.0 * k, SOULS_SIZE.1 * k, 110.0, 42.0)
    } else if label == CUBE {
        let k = app.state::<MeterState>().auto.lock().map(|a| a.cube_scale).unwrap_or(1.0);
        ("AION 2 Companion – Hidden cube", CUBE_SIZE.0 * k, CUBE_SIZE.1 * k, 150.0, 55.0)
    } else {
        ("AION 2 Companion – DPS", 340.0, 260.0, 240.0, 120.0)
    };
    let mut b = WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html#{label}").into()));
    // The cube popup starts at the top centre of the main screen (the player can drag it away).
    // The soul points popup a third of the way down, centred.
    if let (true, Ok(Some(m))) = (label == CUBE || label == SOULS, app.primary_monitor()) {
        let size = m.size().to_logical::<f64>(m.scale_factor());
        let at = m.position().to_logical::<f64>(m.scale_factor());
        let y = if label == SOULS { size.height * 0.3 } else { 48.0 };
        b = b.position(at.x + (size.width - w) / 2.0, at.y + y);
    }
    b.title(title)
        .inner_size(w, h)
        .min_inner_size(min_w, min_h)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(label != SOULS && label != DVGUIDE) // the soul popup: made hidden ahead of its first gain; the guide: made click-through first
        .resizable(true)
        .maximizable(false) // a double-click on a drag region would maximize it, and tao would re-send its stale visibility
        .shadow(label != DVGUIDE) // the guide: no invisible frame insets, so its outer rect is the band the page draws
        .build()
        .map(|w| crate::places::follow(app, label, &w, sized_by_hand(label)))
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn auto(idle: u64) -> Auto {
        Auto {
            overlay: true,
            wanted: false,
            events: false,
            cube: false,
            cube_near: false,
            cube_scale: 1.0,
            radar: false,
            net: false,
            skills: false,
            skill_picks: None,
            skills_picked: false,
            skills_combat: true,
            fighting: false,
            souls: false,
            souls_until: 0,
            souls_near: false,
            souls_pop: None,
            souls_scale: 1.0,
            bossfav: false,
            boss_tiles: None,
            bossfav_any: false,
            dvguide: false,
            dv_guide: None,
            follow_game: true,
            front: true,
            opacity: 90,
            idle: Duration::from_secs(idle),
            who: "all".into(),
            last_active: Instant::now(),
            last_total: 0.0,
            edit: false,
            edit_from: Vec::new(),
        }
    }

    #[test]
    fn the_boss_overlay_shows_only_with_a_tile() {
        let mut a = auto(15);
        a.overlay = false;
        a.bossfav = true;
        assert!(!a.visible().bossfav && a.any(), "no favourite due or alive: no window over the game");
        a.bossfav_any = true;
        assert!(a.visible().bossfav);
        a.front = false;
        assert!(!a.visible().bossfav, "hidden while another window is in front");
        a.edit = true;
        assert!(a.visible().bossfav, "shown while editing the overlays");
    }

    #[test]
    fn the_daevanion_guide_follows_the_game() {
        let mut a = auto(15);
        a.overlay = false;
        a.dvguide = true;
        assert!(a.visible().dvguide && a.any());
        a.front = false;
        assert!(!a.visible().dvguide, "hidden while another window is in front");
        a.follow_game = false;
        assert!(a.visible().dvguide, "not following the game: always shown");
        a.dvguide = false;
        assert!(!a.visible().dvguide);
    }

    #[test]
    fn on_border_band_corners_outside_scale() {
        let r = (100.0, 100.0, 500.0, 400.0); // x, y, w, h
        assert!(on_border((105.0, 300.0), r, 10.0), "left edge");
        assert!(on_border((595.0, 495.0), r, 10.0), "corner");
        assert!(!on_border((300.0, 300.0), r, 10.0), "inside: the game's");
        assert!(!on_border((90.0, 300.0), r, 10.0), "outside the window");
        assert!(on_border((113.0, 300.0), r, 15.0), "at 150 % the band is 15 px");
    }

    #[test]
    fn the_skill_cooldowns_overlay_follows_the_game() {
        let mut a = auto(15);
        a.overlay = false;
        a.skills = true;
        a.skills_combat = false; // permanent: combat has its own test
        assert!(!a.visible().skills && a.any(), "nothing picked: no window over the game");
        a.skills_picked = true;
        assert!(a.visible().skills);
        a.front = false;
        assert!(!a.visible().skills, "hidden while another window is in front");
        a.edit = true;
        assert!(a.visible().skills, "shown while editing the overlays");
    }

    #[test]
    fn overlays_hide_when_the_game_is_not_in_front() {
        let mut a = auto(15);
        a.wanted = true;
        a.events = true;
        let v = |dps, events, cube, radar| Visible { dps, events, cube, radar, net: false, souls: false, skills: false, bossfav: false, dvguide: false };
        a.cube = true;
        a.radar = true;
        assert_eq!(a.visible(), v(true, true, false, false), "the cube popup and the radar wait for a cube");
        a.cube_near = true;
        assert_eq!(a.visible(), v(true, true, true, true));
        a.front = false;
        assert_eq!(a.visible(), v(false, false, false, false));
        a.follow_game = false;
        assert_eq!(a.visible(), v(true, true, true, true));
        a.wanted = false; // idle or hidden by hand
        assert_eq!(a.visible(), v(false, true, true, true));
        a.overlay = false;
        a.wanted = true;
        a.cube = false;
        assert_eq!(a.visible(), v(false, true, false, true), "the radar shows with a cube even with the popup off");
        a.radar = false;
        assert_eq!(a.visible(), v(false, true, false, false));
    }

    #[test]
    fn the_soul_points_popup_shows_while_a_combo_is_on() {
        let mut a = auto(15);
        a.overlay = false;
        a.souls = true;
        assert!(!a.visible().souls, "nothing gained yet");
        a.souls_near = true;
        assert!(a.visible().souls);
        a.front = false;
        assert!(!a.visible().souls, "hidden with the others behind another window");
    }

    #[test]
    fn the_cube_popup_stays_up_a_few_seconds_after_an_opening() {
        use aion2_meter::cubes::{Cube, Cubes, Opened};
        let mut c = Cubes::default();
        assert!(!cube_news(&c, 10_000));
        c.live.push(Cube { entity: 1, code: 1, x: 0.0, y: 0.0, z: 0.0, seen_ms: 0 });
        assert!(cube_news(&c, 10_000));
        c.live.clear();
        c.opened.push(Opened { code: None, x: 0.0, y: 0.0, z: 0.0, by_you: false, at_ms: 10_000 });
        assert!(cube_news(&c, 14_999));
        assert!(!cube_news(&c, 15_000));
    }

    #[test]
    fn growth_is_activity_then_idle_resets_once() {
        let t0 = Instant::now();
        let mut a = auto(15);
        assert_eq!(idle_step(&mut a, 100.0, false, t0), Step::Active);
        assert_eq!(idle_step(&mut a, 100.0, false, t0 + Duration::from_secs(14)), Step::Nothing);
        assert_eq!(idle_step(&mut a, 100.0, false, t0 + Duration::from_secs(15)), Step::Idle(true));
        // After the reset the totals drop to 0: not activity, and no second reset right away.
        assert_eq!(idle_step(&mut a, 0.0, false, t0 + Duration::from_secs(16)), Step::Nothing);
        assert_eq!(idle_step(&mut a, 0.0, false, t0 + Duration::from_secs(31)), Step::Idle(false));
    }

    #[test]
    fn shrinking_totals_are_not_activity_and_pause_holds_the_timer() {
        let t0 = Instant::now();
        let mut a = auto(15);
        idle_step(&mut a, 500.0, false, t0);
        assert_eq!(idle_step(&mut a, 200.0, false, t0 + Duration::from_secs(1)), Step::Nothing); // "My party"
        assert_eq!(idle_step(&mut a, 200.0, true, t0 + Duration::from_secs(30)), Step::Nothing); // paused
        assert_eq!(idle_step(&mut a, 200.0, false, t0 + Duration::from_secs(40)), Step::Nothing);
        assert_eq!(idle_step(&mut a, 200.0, false, t0 + Duration::from_secs(45)), Step::Idle(true));
    }

    #[test]
    fn zero_means_never() {
        let t0 = Instant::now();
        let mut a = auto(0);
        idle_step(&mut a, 100.0, false, t0);
        assert_eq!(idle_step(&mut a, 100.0, false, t0 + Duration::from_secs(3600)), Step::Nothing);
    }

    #[test]
    fn skill_squares_follow_combat_when_asked() {
        let mut a = auto(15);
        a.skills = true;
        a.skills_picked = true;
        assert!(!a.visible().skills, "in combat only, out of combat: hidden");
        a.fighting = true;
        assert!(a.visible().skills, "in a fight: shown");
        a.fighting = false;
        a.edit = true;
        assert!(a.visible().skills, "Edit overlays shows them anyway");
        a.edit = false;
        a.skills_combat = false;
        assert!(a.visible().skills, "permanent: shown out of combat");
    }

    /// 2026-12-17: a Cleric's heals grow the DPS meter's fight: that fight no longer makes the squares' combat.
    #[test]
    fn the_dps_fight_alone_is_not_the_squares_combat() {
        let mut a = auto(15);
        a.skills = true;
        a.skills_picked = true;
        assert_eq!(watch(&mut a, 10.0, false, Instant::now()), Step::Active);
        assert!(!a.visible().skills, "heals growing the fight: still hidden");
    }

    #[test]
    fn your_hits_within_the_idle_time_are_combat() {
        assert!(!recent(0, 10_000, Duration::from_secs(15)), "no hit seen");
        assert!(recent(5_000, 10_000, Duration::from_secs(15)));
        assert!(!recent(5_000, 21_000, Duration::from_secs(15)), "idle time passed");
        assert!(recent(5_000, 99_000_000, Duration::ZERO), "idle 0: never over");
    }

    #[test]
    fn with_fighting_adds_the_flag_false_when_not_connected() {
        let v = serde_json::json!({ "status": "connected" });
        assert_eq!(with_fighting(v.clone(), true, true)["fighting"], true);
        assert_eq!(with_fighting(v.clone(), false, true)["fighting"], false);
        assert_eq!(with_fighting(v, true, false)["fighting"], false, "the last hit outlives the game");
    }

    #[test]
    fn fighting_now_idle_seconds_and_15_s_with_idle_0() {
        assert!(fighting_now(5_000, 10_000, Duration::from_secs(15)));
        assert!(!fighting_now(5_000, 21_000, Duration::from_secs(15)));
        assert!(fighting_now(5_000, 19_000, Duration::ZERO), "idle 0: 15 s for the text");
        assert!(!fighting_now(5_000, 21_000, Duration::ZERO), "idle 0 no longer means in combat forever");
        assert!(!fighting_now(0, 10_000, Duration::ZERO), "no hit seen");
    }
}
