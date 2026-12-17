// The skill cooldowns overlay as one small square window per picked skill (index.html#skill-<base>, ui/SkillSquare.svelte).
// Each square moves on its own; dropped with an edge close to another square's (`SNAP` of a square's side, rows or
// columns lined up) it snaps flush against it and the two are linked: dragging any square of a group then moves the
// whole group. A right-click on a square unlinks it from its group. Its corner resizes it, and every square takes
// that size once let go. Groups and the squares' size are kept in the app's
// config folder (skill-squares.json); each square's spot is kept by `places` under its label, like the other overlays.
//
// A square's label is `skill-<base>`, the skill's id without its specializations (`domain/skill-tracker.ts`
// `skillBase`): changing specs keeps the same window, spot and group.
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const PREFIX: &str = "skill-";
/// The squares' side (logical px) unless the player picked another (Settings › Overlays).
pub const DEFAULT_SIZE: u32 = 44;
/// The smallest side the setting offers (logical px).
pub const MIN_SIZE: u32 = 24;
pub const MAX_SIZE: u32 = 160;
/// Snap distance: a third of a square's side.
const SNAP: f64 = 1.0 / 3.0;
/// A drag counts as dropped once the window has not moved for this long.
const DROPPED: Duration = Duration::from_millis(250);

/// A skill's id without its specializations, as `skillBase` in `domain/skill-tracker.ts`.
pub fn skill_base(id: i64) -> i64 {
    if (11_000_000..20_000_000).contains(&id) {
        id / 10_000
    } else {
        id
    }
}

pub fn label_of(skill: i64) -> String {
    format!("{PREFIX}{}", skill_base(skill))
}

pub fn is_square(label: &str) -> bool {
    label.starts_with(PREFIX)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Where the dropped group (`moving`) snaps: the shift that puts one of its squares flush against one of the
/// `others` (side by side with their tops lined up, or stacked with their lefts lined up), the smallest of those
/// within `reach` on both axes, and the square it snaps to. None = too far from every other square.
pub fn snap(moving: &[Rect], others: &[(String, Rect)], reach: i32) -> Option<(i32, i32, String)> {
    let mut best: Option<(i32, i32, i32, String)> = None;
    for m in moving {
        for (label, o) in others {
            let line_y = o.y - m.y;
            let line_x = o.x - m.x;
            let candidates = [
                (o.x - (m.x + m.w), line_y), // m on o's left
                (o.x + o.w - m.x, line_y),   // m on o's right
                (line_x, o.y - (m.y + m.h)), // m above o
                (line_x, o.y + o.h - m.y),   // m below o
            ];
            for (dx, dy) in candidates {
                if dx.abs() > reach || dy.abs() > reach {
                    continue;
                }
                let cost = dx.abs() + dy.abs();
                // The shifted group must not land on another square.
                let lands_on = moving.iter().any(|r| {
                    let r = Rect { x: r.x + dx, y: r.y + dy, ..*r };
                    others.iter().any(|(_, o)| overlap(&r, o))
                });
                if !lands_on && best.as_ref().map_or(true, |b| cost < b.0) {
                    best = Some((cost, dx, dy, label.clone()));
                }
            }
        }
    }
    best.map(|(_, dx, dy, label)| (dx, dy, label))
}

fn overlap(a: &Rect, b: &Rect) -> bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/// A group's squares moved to a new size: each keeps its place in the grid (offset from the group's top-left square
/// scaled by new / old), so linked squares stay flush.
pub fn rescale(at: &[(String, (i32, i32))], old: i32, new: i32) -> Vec<(String, (i32, i32))> {
    let Some(ox) = at.iter().map(|(_, p)| p.0).min() else { return Vec::new() };
    let oy = at.iter().map(|(_, p)| p.1).min().unwrap_or(0);
    let k = |d: i32| ((d as f64) * new as f64 / old.max(1) as f64).round() as i32;
    at.iter().map(|(l, (x, y))| (l.clone(), (ox + k(x - ox), oy + k(y - oy)))).collect()
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
struct Saved {
    #[serde(default)]
    groups: HashMap<String, u32>,
    #[serde(default)]
    size: Option<u32>,
}

#[derive(Default)]
struct State {
    file: Option<PathBuf>,
    loaded: bool,
    /// label → group; a square not in it is alone.
    groups: HashMap<String, u32>,
    size: u32,
    /// The picked squares, in the order picked.
    picked: Vec<String>,
    /// Each open square's last known spot (physical px).
    at: HashMap<String, (i32, i32)>,
    /// Spots set by the app: the Moved event they cause is not a drag.
    expect: HashMap<String, (i32, i32)>,
    /// The square being dragged and when it last moved.
    dragged: Option<(String, Instant)>,
    /// Sizes set by the app: the Resized event they cause is not the player's.
    expect_size: HashMap<String, (u32, u32)>,
    /// The square the player is resizing by its corner, when it last changed and its larger side (physical px).
    resized: Option<(String, Instant, u32)>,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    let mut g = STATE.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(|| State { size: DEFAULT_SIZE, ..State::default() }))
}

/// Reads the groups and size (app start) and starts watching for dropped squares.
pub fn load(app: &AppHandle) {
    let file = app.path().app_config_dir().ok().map(|d| d.join("skill-squares.json"));
    let saved: Saved = file
        .as_ref()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    with(|s| {
        s.file = file;
        s.groups = saved.groups;
        s.size = saved.size.unwrap_or(DEFAULT_SIZE).clamp(MIN_SIZE, MAX_SIZE);
        s.loaded = true;
    });
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(60));
        dropped(&app);
    });
}

fn save(s: &State) {
    let Some(file) = &s.file else { return };
    let json = serde_json::to_string(&Saved { groups: s.groups.clone(), size: Some(s.size) }).unwrap_or_default();
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Err(e) = std::fs::write(file, json) {
        eprintln!("skill squares: {e}");
    }
}

/// The picked skills (ids, in order), from the app's picks.
pub fn set_picks(skills: &[i64]) {
    let mut seen = HashSet::new();
    let picked: Vec<String> = skills.iter().map(|&k| label_of(k)).filter(|l| seen.insert(l.clone())).collect();
    with(|s| s.picked = picked);
}

/// Whether a picked square is open or should be: the open squares match the picks while `on`, none otherwise.
/// Called from the meter's update loop (window calls off the UI thread).
/// `show` false: the squares are made (hidden) and kept hidden: out of combat in "in combat only", so the first fight
/// shows windows made earlier instead of building WebView2 windows mid-fight.
pub fn sync(app: &AppHandle, on: bool, show: bool) {
    let picked = with(|s| s.picked.clone());
    for (label, w) in app.webview_windows() {
        if is_square(&label) && !(on && picked.contains(&label)) {
            let _ = w.close();
            with(|s| {
                s.at.remove(&label);
            });
        }
    }
    if !on {
        return;
    }
    for (i, label) in picked.iter().enumerate() {
        match app.get_webview_window(label) {
            Some(w) => {
                let visible = w.is_visible().unwrap_or(!show);
                if show && !visible {
                    crate::meter::show_quiet(&w); // tao's show() takes the focus from the game
                } else if !show && visible {
                    crate::meter::hide_quiet(&w);
                }
            }
            None => {
                let after = picked[..i].iter().rev().find_map(|l| with(|s| s.at.get(l).copied()));
                if let Err(e) = build(app, label, after, show) {
                    eprintln!("{label}: {e}");
                }
            }
        }
    }
}

/// The open squares' labels.
pub fn open_labels(app: &AppHandle) -> Vec<String> {
    app.webview_windows().into_keys().filter(|l| is_square(l)).collect()
}

fn side_px(app: &AppHandle) -> (f64, u32) {
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    let size = with(|s| s.size);
    (scale, (size as f64 * scale).round() as u32)
}

fn build(app: &AppHandle, label: &str, after: Option<(i32, i32)>, show: bool) -> Result<(), String> {
    let (scale, side) = side_px(app);
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html#{label}").into()))
        .title("AION 2 Companion – Skill cooldown")
        .inner_size(side as f64 / scale, side as f64 / scale)
        // Without a minimum of its own, Windows keeps a window at least ~136 px wide: the squares came out as
        // 136 × 52 rectangles and the size setting changed only their height (2026-12-15).
        .min_inner_size(MIN_SIZE as f64, MIN_SIZE as f64)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .resizable(true)
        .max_inner_size(MAX_SIZE as f64, MAX_SIZE as f64)
        .maximizable(false)
        .visible(show)
        .build()
        .map_err(|e| e.to_string())?;
    // A square never placed goes right of the one picked before it, else low in the middle of the main screen.
    let remembered = crate::places::remembered(app, label);
    let first = match (remembered, after) {
        (Some(p), _) => p,
        (None, Some((x, y))) => (x + side as i32 + 2, y),
        (None, None) => match app.primary_monitor() {
            Ok(Some(m)) => (m.position().x + (m.size().width as i32 - side as i32) / 2, m.position().y + m.size().height as i32 * 3 / 4),
            _ => (200, 200),
        },
    };
    with(|s| {
        s.expect.insert(label.to_string(), first);
        s.at.insert(label.to_string(), first);
    });
    let _ = w.set_position(PhysicalPosition::new(first.0, first.1));
    with(|s| {
        s.expect_size.insert(label.to_string(), (side, side));
    });
    let _ = w.set_size(PhysicalSize::new(side, side));
    crate::places::follow(app, label, &w, crate::places::Sizing::None);
    watch(app, label, &w);
    Ok(())
}

/// A square moved: by the app (expected), or dragged: then its group moves along.
fn watch(app: &AppHandle, label: &str, w: &WebviewWindow) {
    let (app, label) = (app.clone(), label.to_string());
    w.on_window_event(move |e| {
        if let WindowEvent::Resized(sz) = e {
            if sz.width == 0 || sz.height == 0 {
                return;
            }
            with(|s| {
                if s.expect_size.get(&label) == Some(&(sz.width, sz.height)) {
                    s.expect_size.remove(&label);
                } else {
                    s.resized = Some((label.clone(), Instant::now(), sz.width.max(sz.height)));
                }
            });
            return;
        }
        let WindowEvent::Moved(p) = e else { return };
        let to = (p.x, p.y);
        let follow = with(|s| {
            if s.expect.get(&label) == Some(&to) {
                s.expect.remove(&label);
                s.at.insert(label.clone(), to);
                return Vec::new();
            }
            let Some(from) = s.at.insert(label.clone(), to) else { return Vec::new() };
            s.dragged = Some((label.clone(), Instant::now()));
            let (dx, dy) = (to.0 - from.0, to.1 - from.1);
            let Some(g) = s.groups.get(&label).copied() else { return Vec::new() };
            let mates: Vec<String> = s.groups.iter().filter(|(l, &h)| h == g && **l != label).map(|(l, _)| l.clone()).collect();
            mates
                .into_iter()
                .filter_map(|m| {
                    let at = s.at.get(&m).copied()?;
                    let next = (at.0 + dx, at.1 + dy);
                    s.expect.insert(m.clone(), next);
                    s.at.insert(m.clone(), next);
                    Some((m, next))
                })
                .collect()
        });
        for (m, (x, y)) in follow {
            if let Some(w) = app.get_webview_window(&m) {
                let _ = w.set_position(PhysicalPosition::new(x, y));
            }
        }
    });
}

/// A drag that stopped: the group snaps to a square close enough and they are linked.
fn dropped(app: &AppHandle) {
    // A square resized by its corner: once let go, every square takes its size (the larger side), square again.
    let resized = with(|s| match &s.resized {
        Some((_, t, side)) if t.elapsed() >= DROPPED => {
            let side = *side;
            s.resized = None;
            Some(side)
        }
        _ => None,
    });
    if let Some(side) = resized {
        let (scale, _) = side_px(app);
        let size = ((side as f64 / scale).round() as u32).clamp(MIN_SIZE, MAX_SIZE);
        apply_size(app, size);
        let _ = app.emit("skill-square-size", size);
    }
    let Some(label) = with(|s| match &s.dragged {
        Some((l, t)) if t.elapsed() >= DROPPED => {
            let l = l.clone();
            s.dragged = None;
            Some(l)
        }
        _ => None,
    }) else {
        return;
    };
    let (_, side) = side_px(app);
    let side = side as i32;
    let open = open_labels(app);
    // Each square's real size (asked before taking the lock), the setting's where a window can't say.
    let sizes: HashMap<String, (i32, i32)> = open
        .iter()
        .filter_map(|l| {
            let sz = app.get_webview_window(l)?.outer_size().ok()?;
            Some((l.clone(), (sz.width as i32, sz.height as i32)))
        })
        .collect();
    let (moves, linked) = with(|s| {
        let group = s.groups.get(&label).copied();
        let mine: Vec<String> = match group {
            Some(g) => s.groups.iter().filter(|(_, &h)| h == g).map(|(l, _)| l.clone()).filter(|l| open.contains(l)).collect(),
            None => vec![label.clone()],
        };
        let rect = |l: &String| {
            let (w, h) = sizes.get(l).copied().unwrap_or((side, side));
            s.at.get(l).map(|&(x, y)| Rect { x, y, w, h })
        };
        let moving: Vec<Rect> = mine.iter().filter_map(rect).collect();
        let others: Vec<(String, Rect)> = open.iter().filter(|l| !mine.contains(l)).filter_map(|l| Some((l.clone(), rect(l)?))).collect();
        let Some((dx, dy, to)) = snap(&moving, &others, (side as f64 * SNAP).round() as i32) else {
            return (Vec::new(), false);
        };
        // Link: the dropped group and the square it snapped to (with its group) become one.
        let into = match s.groups.get(&to).copied() {
            Some(g) => g,
            None => {
                let g = s.groups.values().max().map_or(1, |m| m + 1);
                s.groups.insert(to.clone(), g);
                g
            }
        };
        for l in &mine {
            s.groups.insert(l.clone(), into);
        }
        if let Some(old) = group {
            for h in s.groups.values_mut() {
                if *h == old {
                    *h = into;
                }
            }
        }
        save(s);
        let moves: Vec<(String, (i32, i32))> = mine
            .iter()
            .filter_map(|l| {
                let at = s.at.get(l)?;
                let next = (at.0 + dx, at.1 + dy);
                s.expect.insert(l.clone(), next);
                s.at.insert(l.clone(), next);
                Some((l.clone(), next))
            })
            .collect();
        (moves, true)
    });
    for (l, (x, y)) in moves {
        if let Some(w) = app.get_webview_window(&l) {
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
    }
    if linked {
        let _ = app.emit("skill-links", linked_labels());
    }
}

/// The squares in a group with another (the windows mark themselves linked).
pub fn linked_labels() -> Vec<String> {
    with(|s| {
        let mut count: HashMap<u32, usize> = HashMap::new();
        for g in s.groups.values() {
            *count.entry(*g).or_default() += 1;
        }
        s.groups.iter().filter(|(_, g)| count[g] > 1).map(|(l, _)| l.clone()).collect()
    })
}

/// The app is about to move this square (a preset, Cancel): not a drag.
pub fn expect(label: &str, at: (i32, i32)) {
    with(|s| {
        s.expect.insert(label.to_string(), at);
    });
}

/// A right-click on a square: out of its group (a group left with one square is no group).
#[tauri::command]
pub fn skill_square_unlink(app: AppHandle, label: String) {
    with(|s| {
        let Some(g) = s.groups.remove(&label) else { return };
        let left: Vec<String> = s.groups.iter().filter(|(_, &h)| h == g).map(|(l, _)| l.clone()).collect();
        if left.len() == 1 {
            s.groups.remove(&left[0]);
        }
        save(s);
    });
    let _ = app.emit("skill-links", linked_labels());
}

/// Every square out of its group.
#[tauri::command]
pub fn skill_square_unlink_all(app: AppHandle) {
    with(|s| {
        s.groups.clear();
        save(s);
    });
    let _ = app.emit("skill-links", linked_labels());
}

#[tauri::command]
pub fn skill_square_links() -> Vec<String> {
    linked_labels()
}

/// The squares' side (logical px, Settings › Overlays): open squares resize, groups stay flush.
#[tauri::command]
pub fn skill_square_size(app: AppHandle, size: u32) {
    apply_size(&app, size);
}

/// Every square to this side (logical px), saved; groups rescaled so they stay flush. Also when the side is the same:
/// a square left uneven by its corner is made square again.
fn apply_size(app: &AppHandle, size: u32) {
    let app = app.clone();
    let size = size.clamp(MIN_SIZE, MAX_SIZE);
    let old_side = side_px(&app).1 as i32;
    with(|s| {
        if s.size != size {
            s.size = size;
            save(s);
        }
    });
    let (_, new_side) = side_px(&app);
    // Each group keeps its top-left square where it is; lone squares stay put.
    let moves = with(|s| {
        let mut out = Vec::new();
        let groups: HashSet<u32> = s.groups.values().copied().collect();
        for g in groups {
            let at: Vec<(String, (i32, i32))> =
                s.groups.iter().filter(|(_, &h)| h == g).filter_map(|(l, _)| Some((l.clone(), *s.at.get(l)?))).collect();
            for (l, p) in rescale(&at, old_side, new_side as i32) {
                s.expect.insert(l.clone(), p);
                s.at.insert(l.clone(), p);
                out.push((l, p));
            }
        }
        out
    });
    for label in open_labels(&app) {
        if let Some(w) = app.get_webview_window(&label) {
            with(|s| {
                s.expect_size.insert(label.clone(), (new_side, new_side));
            });
            let _ = w.set_size(PhysicalSize::new(new_side, new_side));
        }
    }
    for (l, (x, y)) in moves {
        if let Some(w) = app.get_webview_window(&l) {
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const S: i32 = 52;
    fn r(x: i32, y: i32) -> Rect {
        Rect { x, y, w: S, h: S }
    }

    #[test]
    fn base_and_label_ignore_specializations() {
        assert_eq!(skill_base(12011230), 1201);
        assert_eq!(label_of(12450040), label_of(12450030));
        assert_eq!(label_of(12450040), "skill-1245");
        assert_eq!(skill_base(3_012_345), 3_012_345);
    }

    #[test]
    fn snaps_flush_to_the_right_with_tops_lined_up() {
        let others = vec![("skill-1".to_string(), r(100, 100))];
        // Dropped 7 px right of its right edge and 5 px lower: moves left 7, up 5.
        assert_eq!(snap(&[r(159, 105)], &others, 17), Some((-7, -5, "skill-1".into())));
        // Dropped on the left, overlapping a little.
        assert_eq!(snap(&[r(52, 98)], &others, 17), Some((-4, 2, "skill-1".into())));
        // Below.
        assert_eq!(snap(&[r(103, 160)], &others, 17), Some((-3, -8, "skill-1".into())));
    }

    #[test]
    fn too_far_or_off_line_does_not_snap() {
        let others = vec![("skill-1".to_string(), r(100, 100))];
        assert_eq!(snap(&[r(180, 100)], &others, 17), None, "28 px gap");
        assert_eq!(snap(&[r(152, 140)], &others, 17), None, "beside it but 40 px lower");
        assert_eq!(snap(&[], &others, 17), None);
    }

    #[test]
    fn picks_the_closest_and_never_lands_on_a_square() {
        let others = vec![("a".to_string(), r(100, 100)), ("b".to_string(), r(152, 100))];
        // Between a's right and b: a's right slot is taken by b, so it goes to b's right? Too far; below a instead.
        let got = snap(&[r(150, 150)], &others, 17).unwrap();
        assert_ne!((150 + got.0, 150 + got.1), (152, 100));
        assert_eq!(got, (2, 2, "b".into()), "under b, lefts lined up");
    }

    #[test]
    fn a_group_snaps_by_any_of_its_squares() {
        let others = vec![("x".to_string(), r(300, 100))];
        // A two-square row whose second square is 6 px short of x's left side.
        assert_eq!(snap(&[r(190, 100), r(242, 100)], &others, 17), Some((6, 0, "x".into())));
    }

    #[test]
    fn rescale_keeps_a_group_flush() {
        let at = vec![("a".to_string(), (100, 100)), ("b".to_string(), (152, 100)), ("c".to_string(), (100, 152))];
        let mut got = rescale(&at, 52, 64);
        got.sort();
        assert_eq!(got, vec![("a".to_string(), (100, 100)), ("b".to_string(), (164, 100)), ("c".to_string(), (100, 164))]);
        assert!(rescale(&[], 52, 64).is_empty());
    }
}
