# Overlays appear without taking the focus from the game

Status: designed · Type: bug · Planned: 2026-12-15 · Design: overlay-no-activate.design.md

## Problem
When the DPS overlay (or any other overlay) appears while the game is in full screen, the game loses the focus as if
ALT+TAB had been pressed, and the screen can turn black. Overlays must show and hide without ever activating their window.
Scope: only this fix; the performance findings of the same analysis are not part of it.

## Analysis
- **Today:** every overlay (DPS, events, cube, radar, net, soul points) is shown/hidden by `set_visible`
  (`src-tauri/src/meter.rs:612`), called from the meter's update thread (`meter.rs:275-282`): `w.show()` at `meter.rs:616`
  (re-show of an existing window) and `meter.rs:627` (the soul points popup, built hidden at `meter.rs:703`, shown right after
  `build`), `w.hide()` at `meter.rs:620`. `build` (`meter.rs:648`) sets `.focused(false)` / `.focusable(false)`.
- **Gap / root cause (read from tao 0.37.1's source, not seen live):** `.focused(false)` only sets tao's `MARKER_DONT_FOCUS`
  for the window's creation; tao removes it right after (`tao/src/platform_impl/windows/window.rs:1419`). From then on
  `show()` = `ShowWindow(SW_SHOW)` (`window_state.rs:461-464`), which activates the window; `.focusable(false)` only adds
  `WS_EX_NOACTIVATE` (`window_state.rs:294`), which blocks activation by a click, not by `SW_SHOW`. So the first appearance is
  fine and every later one (overlay hidden when idle, shown on the next fight) steals the focus.
  With "follow the game" on, the meter then sees the game not in front (`meter.rs:248`) and hides the overlays, which can loop.
- **Why hide must move too:** tao calls `ShowWindow` only when its own flags change (`window_state.rs:169-178`, `apply_diff`
  returns on an empty diff). If an overlay is shown through Win32 but hidden through `w.hide()`, tao's `VISIBLE` flag is
  already false, the diff is empty and `SW_HIDE` is never sent: the overlay would never hide. So both show and hide go through
  Win32. Other tao calls on overlays (`set_outer_position` from `places.rs`, resizes) set only `MAXIMIZED` false → no diff, no
  `ShowWindow`; no code changes other flags on overlay windows (checked: no `set_always_on_top` / `set_resizable` /
  `setIgnoreCursorEvents`… on them), except a double-click on a drag region: Tauri maximizes the window
  (`drag.js:103` `internal_toggle_maximize`), a real flag change → overlays become `.maximizable(false)` (design review). `is_visible()` reads `IsWindowVisible`, so it stays right.
- **Constraints:** never call Win32/window functions while holding `auto` (app hang 2026-10-24); overlays are built from the
  update thread, never in a synchronous command; the HUD panel (`meter.rs:569-570`) and the main window (`lib.rs:27-28`) are meant
  to take the focus and stay as they are; ToS unaffected (our own windows only).
- **Decisions:**
  - Scope: only show/hide without activation; no performance work (bar transition, save debounce, hidden main window) here.
  - Win32 calls live in the app crate: add `windows` to `src-tauri/Cargo.toml` (approved by the player 2026-12-15), version
    0.62 = the one tao already pulls in (`Cargo.lock` `windows 0.62.2`), so nothing new is downloaded and Tauri's `hwnd()` type matches.
  - No live verification of the root cause first: implemented on the code reading.
  - (Design review, 2026-12-15) Show = `SetWindowPos(HWND_TOPMOST, SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS)`
    (also back on top of the always-on-top group), hide = `ShowWindowAsync(SW_HIDE)`; overlays not maximizable; no fallback when `hwnd()` fails.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Show and hide overlays without activating them** (S) — on Windows `set_visible` shows an overlay with
  `SetWindowPos(hwnd, HWND_TOPMOST, … SWP_SHOWWINDOW | SWP_NOACTIVATE)` and hides it with `ShowWindowAsync(hwnd, SW_HIDE)` instead of tao's `show()` / `hide()`;
  elsewhere it keeps `show()` / `hide()`.
  - Acceptance (EARS):
    - WHEN an existing overlay window is shown again (`set_visible(…, true)`) THE app SHALL show it without activating it (`SWP_NOACTIVATE`), on top of the always-on-top windows, leaving the foreground window unchanged.
    - WHEN the soul points popup is shown right after it is built THE app SHALL show it the same way (`meter.rs:627`).
    - WHEN an overlay is hidden (`set_visible(…, false)`) THE app SHALL hide it with `SW_HIDE`, and it SHALL disappear even after having been shown through Win32.
    - WHILE an overlay is already visible THE app SHALL not call `ShowWindow` again (the `is_visible()` check stays).
    - IF `hwnd()` fails THEN THE app SHALL do nothing (the window is gone).
    - WHEN an overlay's drag region is double-clicked THE window SHALL not maximize (`.maximizable(false)`).
    - THE HUD panel and the main window SHALL keep `show()` + `set_focus()`.
    - THE app SHALL build on non-Windows targets (`#[cfg(windows)]`, else tao's calls).
    - THE Win32 calls SHALL never run while `auto` is locked.
  - Where: `src-tauri/Cargo.toml` (`[target.'cfg(windows)'.dependencies] windows = { version = "0.62", features = ["Win32_Foundation", "Win32_UI_WindowsAndMessaging"] }`),
    `src-tauri/src/meter.rs` `set_visible` and `build` (two small `show_quiet(&w)` / `hide_quiet(&w)` fns next to it), `CLAUDE.md` (allowed deps: `windows` for the app crate; the `meter.rs` line: overlays shown with `SW_SHOWNOACTIVATE`).
  - Tests: `cargo build` and `cargo test` in `src-tauri/` (no unit test can observe Win32 activation); `npm run tauri dev`: the DPS overlay
    appears on damage, hides when idle, appears again; Edit overlays shows and hides every overlay; the soul points popup shows on a gain.
  - Depends on: none

## Deferred
Not in this round.

- **D1. Overlay performance** (bar `transition` repainting every 200 ms, `data.json` saves on every meter change, the main window
  re-rendering and animating while hidden, full state sent to every window) · Why later: the player kept this plan to the focus fix ·
  Revisit when: the player asks, ideally with FPS measured with and without the overlay.

## Open questions
None. (Exclusive full screen still drops out when any topmost window appears: borderless/windowed full screen is required, as `meter.rs:647` says.)
