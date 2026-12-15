# Overlays appear without taking the focus from the game: design

Status: building · Plan: overlay-no-activate.plan.md · Designed: 2026-12-15

## Overview
`set_visible` (`src-tauri/src/meter.rs:612`) stops using tao's `show()` / `hide()` for overlay windows on Windows. It shows
them with `SetWindowPos(HWND_TOPMOST, SWP_SHOWWINDOW | SWP_NOACTIVATE | …)` (shown, back on top of the always-on-top group,
never activated) and hides them with `ShowWindowAsync(SW_HIDE)`, through two small helpers next to it. Both directions go
through Win32 because tao only sends `ShowWindow` when its own `VISIBLE` flag changes. Overlays are built `.maximizable(false)`,
which removes the one flag change a player can trigger (a double-click on a drag region maximizes) and that would make tao
re-send its stale visibility. The `windows` crate 0.62 (the version Tauri 2.12.4 and tao already use) is added to the app crate
for Windows targets only. The HUD panel and the main window are untouched.

Two layers only (meter thread → Win32), no diagram.

## Decisions
### ADR-1. Where the Win32 calls live
- Options: a helper module in `aion2-meter` (already has `windows` 0.59) · `windows` added to the app crate
- Chosen: app crate, `windows = "0.62"` under `[target.'cfg(windows)'.dependencies]` — the player's choice (plan, 2026-12-15);
  0.62 is the version in `Cargo.lock` (`windows 0.62.2`) through Tauri/tao, so nothing new is downloaded and
  `WebviewWindow::hwnd()` (`tauri::Result<windows::Win32::Foundation::HWND>`, tauri 2.12.4 `webview_window.rs:1966`) is the same type.
- Consequences: `CLAUDE.md` allowed deps gains `windows` for the app crate; a Tauri bump to another `windows` version means
  bumping this one too (a type mismatch on `hwnd()` fails the build, not at runtime).

### ADR-2. Which Win32 calls
- Options: `ShowWindow` (synchronous across threads) · `ShowWindowAsync(SW_SHOWNOACTIVATE)` (posted; keeps the old place in
  the topmost group) · `SetWindowPos(HWND_TOPMOST, SWP_SHOWWINDOW|SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOSIZE|SWP_ASYNCWINDOWPOS)` (posted;
  also raises it to the top of the topmost group, as today's activating `SW_SHOW` did as a side effect)
- Chosen: show = `SetWindowPos(… SWP_ASYNCWINDOWPOS)`, hide = `ShowWindowAsync(SW_HIDE)` — the player's choice (2026-12-15).
  Both are posted to the window's thread: `set_visible` runs on the `meter-updates` thread and the windows belong to the UI thread;
  a synchronous cross-thread call is the shape of the 2026-10-24 hang. (`hwnd()` and `is_visible()` themselves still make a
  blocking round trip to the UI thread, as `is_visible()` already does today: safe because `auto` is not held.)
- Consequences: `is_visible()` may read the old state for a moment after the call; the `is_visible()` guard then at worst posts
  a second show, harmless, and the 1 s recheck (`meter.rs:270-283`) settles any drift.

### ADR-3. Overlays not maximizable
- Every overlay has a `data-tauri-drag-region` (`Overlay.svelte`, `SoulsOverlay.svelte`, `EditFrame.svelte`, …); Tauri turns a
  double-click on it into `internal_toggle_maximize` (tauri 2.12.4 `window/scripts/drag.js:103`, `window/plugin.rs:220`), which
  maximizes a resizable, maximizable window and makes tao's `apply_diff` re-send its stale `VISIBLE` (`window_state.rs:406-409`,
  `457-468`). `.maximizable(false)` in `build` removes that. It also fixes today's overlay maximized by a double-click.
  The player's yes, 2026-12-15.

## Data model
None (no save file, fights, IndexedDB or Worker change).

## Features

### F1. Show and hide overlays without activating them
**Interfaces** (`src-tauri/src/meter.rs`, private, next to `set_visible`)
```rust
/// Shows an overlay window without activating it, back on top of the always-on-top windows
/// (tao's `show()` = `SW_SHOW`, which takes the focus from the game).
fn show_quiet(w: &tauri::WebviewWindow);
/// Hides it the same way: tao only sends `ShowWindow` when its own flags change, so a window shown through Win32
/// must be hidden through Win32 too.
fn hide_quiet(w: &tauri::WebviewWindow);

// #[cfg(windows)], with #[cfg(windows)] `use windows::Win32::UI::WindowsAndMessaging::{…}`:
//   show: if let Ok(h) = w.hwnd() { let _ = unsafe { SetWindowPos(h, Some(HWND_TOPMOST), 0, 0, 0, 0,
//           SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS) }; }
//   hide: if let Ok(h) = w.hwnd() { let _ = unsafe { ShowWindowAsync(h, SW_HIDE) }; }
//   (hwnd() failing = the window is gone: nothing to do)
// #[cfg(not(windows))]: w.show() / w.hide()
```
`set_visible` (`meter.rs:612-633`): `w.show()` at 616 → `show_quiet(&w)`, `w.hide()` at 620 → `hide_quiet(&w)`,
`w.show()` at 627 (soul points popup after `build`) → `show_quiet(&w)`. The `is_visible()` guard at 615 stays.
`build` (`meter.rs:694-705`): `.maximizable(false)` on the overlay builder (not the HUD panel's).
`hud_edit`'s `show()` + `set_focus()` (569-570) and `lib.rs:26-28` stay.

`src-tauri/Cargo.toml`:
```toml
[target.'cfg(windows)'.dependencies]
windows = { version = "0.62", features = ["Win32_Foundation", "Win32_UI_WindowsAndMessaging"] }
```
(windows 0.62: `SetWindowPos(HWND, Option<HWND>, i32, i32, i32, i32, SET_WINDOW_POS_FLAGS) -> Result<()>`,
`ShowWindowAsync(HWND, SHOW_WINDOW_CMD) -> BOOL`.)

**Errors & edge cases:**
- `hwnd()` returns an error → the window is gone: nothing is done (a tao fallback would bring back the focus steal).
- Window closed between `get_webview_window` and the call → the Win32 call on a dead HWND fails, ignored.
- Soul points popup built hidden (tao flag false) then shown by Win32; other overlays built visible (tao flag true) then hidden by
  Win32: tao's flag goes stale either way. Harmless because no flag diff ever happens on overlay windows: `set_outer_position`,
  `set_inner_size` and DPI changes only set `MAXIMIZED` false (empty diff, `window_state.rs:312-320`); `WM_SIZE` / `WM_SYSCOMMAND`
  only change flags in place; `startResizeDragging` / `start_dragging` change none; the double-click maximize is gone (ADR-3).
- `close()` paths (overlay switched off, HUD) unchanged; a rebuilt window starts fresh.
- Never called while `auto` is locked: `set_visible` runs after the lock scope ends (`meter.rs:250-277`) — unchanged.
- Non-Windows: `#[cfg(not(windows))]` keeps tao's calls (CI builds only the meter crate on ubuntu; the arm just has to compile).
- Exclusive full screen: any topmost window still drops the game out of it; borderless/windowed is required (`meter.rs:647`).

**Tests** (EARS → test):
- WHEN an existing overlay is shown again SHALL show it without activating → review of `set_visible` + `npm run tauri dev`: DPS overlay appears on damage, hides when idle, appears again
- WHEN the soul points popup is shown after build SHALL show the same way → `tauri dev`: the popup shows on a gain (or with Edit overlays)
- WHEN an overlay is hidden SHALL hide with `SW_HIDE` and disappear after a Win32 show → `tauri dev`: overlay hides when idle; Edit overlays on → off hides every overlay
- WHEN an overlay's drag region is double-clicked SHALL not maximize → `tauri dev`: double-click the DPS overlay, it stays its size and visible
- WHILE already visible SHALL not show it again → the unchanged `is_visible()` guard (review)
- IF `hwnd()` fails THEN do nothing → review (the `if let Ok`)
- HUD panel and main window keep `show()` + `set_focus()` → `tauri dev`: Edit overlays panel opens focused; tray "Open" focuses the main window
- SHALL build on non-Windows → `#[cfg]` arms (review); `cargo build` on Windows
- SHALL never run while `auto` is locked → review: call sites unchanged
- Regression: `cargo test` in `src-tauri/` (meter.rs tests: `idle_step`, `Auto::visible`) still pass.
No unit test can observe Win32 activation; the live focus check was skipped by the player (plan).

**Tasks**
- [x] **T1.1** Add `windows` 0.62 (Windows only) to `src-tauri/Cargo.toml`; add `show_quiet` / `hide_quiet`, use them at `meter.rs:616, 620, 627`; `.maximizable(false)` on the overlay builder — files: `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/src/meter.rs` — proves: `cargo build` + `cargo test` in `src-tauri/`, then the `tauri dev` checks above
- [ ] **T1.2** `CLAUDE.md`: allowed deps "for the app crate: sentry, tracing-subscriber, windows (overlay show/hide)"; the `meter.rs` line: overlays shown with `SetWindowPos(… SWP_NOACTIVATE)` / hidden with `ShowWindowAsync(SW_HIDE)` (tao's `show()` takes the focus), not maximizable — files: `CLAUDE.md` — proves: review

## Risks
- The root cause is from tao's source, not observed live; a background process's `SW_SHOW` can only take the foreground while
  the app holds foreground rights (e.g. right after a click on it or the tray) → if the focus is still lost after the fix, the
  cause is elsewhere (exclusive full screen); the change is correct either way. Cheapest confirmation if needed: log
  `GetForegroundWindow()` before/after a show in `tauri dev`.
- A future tao that reconciles its `VISIBLE` flag on other calls could re-show/hide overlays → pinned by `Cargo.lock`; recheck
  `window_state.rs` `apply_diff` on a Tauri bump.

## Plan changes
With the player's yes (2026-12-15), after the review:
- F1 gains `.maximizable(false)` on overlays and the EARS line "WHEN an overlay's drag region is double-clicked THE window SHALL not maximize".
- The EARS line "IF `hwnd()` fails THEN fall back to tao's `show()` / `hide()`" became "… THEN do nothing".
- Show call = `SetWindowPos(HWND_TOPMOST, SWP_SHOWWINDOW | SWP_NOACTIVATE | …)` instead of `SW_SHOWNOACTIVATE`.

## Open questions
None.
