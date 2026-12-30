# Daevanion optimizer: the guide over the game: design

Status: built · Plan: daevanion-guide-overlay.plan.md · Designed: 2026-12-30

## Overview
A new overlay window `dvguide` (`index.html#dvguide`) draws the shown board's suggested glyphs as yellow numbered squares on the
board's grid, nothing else, inside a thin faint border. The optimizer page sends the squares on every change through a Rust command
that keeps them for a window made later and emits them. The window lets clicks through (`WS_EX_TRANSPARENT`) except while the
pointer is on its border, where edges and corners resize it and a press held 300 ms then dragged moves it. It follows the game like
the other overlays and keeps one place and size per board.

```mermaid
flowchart LR
  P[pages/Daevanion.svelte: result.steps + shown board] --> D[domain/daevanion.ts guideSquares]
  D --> I[infra/meter.ts dvGuide]
  I -->|Tauri| R[meter.rs dv_guide: Auto.dvguide, guide kept, board cell]
  R -->|dv-guide event / dv_guide_state| W[DvGuideOverlay.svelte]
  I -->|browser| L[(localStorage aion2-dvguide-demo)] --> W
  T[guide watch thread: cursor vs cached rect, button state] -->|set_click_through Win32| W
  W -->|Moved / Resized| PL[places.rs: dvguide@board]
```

## Decisions
### ADR-1. Per-board place
- Options: save the live rect on a board change (`save_as`) · remember every move and resize under the current board as it happens
- Chosen: the second (review): a "current board" cell in `places.rs`; the guide window's own Moved / Resized handler remembers under `dvguide@<board>` (and `…:wh`); on a board change or right after build, the cell is set first, then `pick_place` decides: a board with a kept place → restore it (on a screen, minimum size), else keep where the window is
- Consequences: turning off, leaving the page or quitting never loses an adjustment; no `save_as`

### ADR-2. Click-through with a grabbable border
- Options: always click-through, moved only from Edit overlays · a long press anywhere (impossible without re-sending the click to the game = simulated input) · a key held · a thin border · two windows (a click-through drawing + a ring-shaped frame with `SetWindowRgn`)
- Chosen: one window + a border band (the player, 2026-12-30), click-through flipped by our own Win32 helper `set_click_through(w, on)` (`SetWindowLongPtrW(GWL_EXSTYLE)` toggling `WS_EX_TRANSPARENT`, with `WS_EX_LAYERED` set once at build, the window built hidden then shown by `show_quiet`), never tao's `set_ignore_cursor_events` (its `apply_diff` ends in `ShowWindow(SW_SHOW)`: it would take the focus from the game and bring a hidden guide back, the same trap as `show()`). A watch thread (one, started with the window by an atomic flag, ends when the window is gone) every 30 ms reads the cursor and compares it to the window rect cached from Moved / Resized (physical px): catch = `on_border(cursor, rect, GUIDE_BORDER × scale)`; while the left button is down (`GetAsyncKeyState(VK_LBUTTON)`, the OS's state) it never flips back to click-through, so a press or a resize isn't cut; only a change calls Win32; it never holds `auto` during window calls; it skips a hidden window
- Consequences: Windows-only code beside `show_quiet` (other OSes: always catching, `#[cfg]`); the cursor is the OS's, nothing from the game

### ADR-3. The browser preview
- Chosen: localStorage `aion2-dvguide-demo` + the `storage` event outside Tauri, so `#dvguide` can be checked in a second browser tab; the plan's F2 updated (no longer "desktop app only")

### ADR-4. No Edit overlays
- The guide stays out of Edit overlays (review: no grips, presets or Cancel for it, the frame's fill would hide the squares, opening it from Settings leaves the page): its border is how it moves and resizes. Plan F1's Edit overlays criterion dropped (plan change below)

## Data model
- Nothing in `AppData` or the export: the switch is page state (memory); places in `overlay-positions.json` (`places.rs`) under `dvguide@<board>` and `dvguide@<board>:wh`
- The message: `DvGuide = { board: string; rows: number; cols: number; squares: { r: number; c: number; n: number }[] }` (r, c 0-based in the board's bounding box: min row / col of every glyph = 0)

## Features

### F1. The guide window
**Interfaces**
```ts
// domain/daevanion.ts
export interface DvGuide { board: string; rows: number; cols: number; squares: { r: number; c: number; n: number }[] }
export function guideSquares(board: OptBoard, steps: Step[]): DvGuide;   // the board's steps only, numbered as on the page
// ui/guide.ts (pure, tested)
export const GUIDE_BORDER = 16;          // px, CSS: the band around the grid
export const HOLD_MS = 300;              // a press held this long on the band, then a drag = move
export function gripAt(x: number, y: number, w: number, h: number, band: number): Grip | null; // a corner within 2×band of it, else the edge; null = inside
export function pressOutcome(heldMs: number, movedPx: number): "resize" | "move" | "wait"; // moved > 4 px before HOLD_MS = resize from that grip; held ≥ HOLD_MS = move; a release while "wait" = nothing
```
```rust
// meter.rs
const DVGUIDE: &str = "dvguide";
#[tauri::command] pub async fn dv_guide(app: AppHandle, guide: Option<serde_json::Value>) -> Result<(), String>; // None = off + close; Some = on, kept, emitted "dv-guide"; a new "board" → places::set_board + pick_place (no window call under `auto`)
#[tauri::command] pub fn dv_guide_state(app: AppHandle) -> Option<serde_json::Value>;
fn on_border(p: (f64, f64), r: (f64, f64, f64, f64), band: f64) -> bool; // inside r and within band of an edge (physical px)
// Auto: dvguide (switch), dv_guide (kept message); Visible.dvguide = self.dvguide && front; any() includes dvguide; the loop's set_visible list; the edit branch shows it too
// build(): ("AION 2 Companion – Daevanion guide", 520, 520, 160, 160), built hidden, WS_EX_LAYERED | WS_EX_TRANSPARENT, then shown by the loop; places via the board cell
// sized_by_hand: Both
// next to show_quiet / hide_quiet: fn set_click_through(w: &WebviewWindow, on: bool)
```
```rust
// places.rs
pub fn set_board(board: &str);                         // the guide's current board (cell)
pub fn guide_key(board: &str) -> String;               // "dvguide@<board>"
pub enum PlaceChoice { Keep, Restore((i32, i32), Option<(i32, i32)>) }
pub fn pick_place(kept: Option<(i32, i32)>, size: Option<(i32, i32)>, on_screen: bool) -> PlaceChoice; // pure
// follow() for DVGUIDE: Moved / Resized remembered under guide_key(current board)
```
```svelte
<!-- ui/DvGuideOverlay.svelte: the band (faint, 10 px) with pointer handling on press: gripAt → its grip; a drag before HOLD_MS →
     startResizeDragging(grip); held HOLD_MS still → startDragging() (pressOutcome); inside: a CSS grid rows × cols inset by the band, each square = a yellow
     rounded border (84% of its cell) with its number; nothing else drawn. style.css: body.overlay #app gets no background or padding
     on this window (as the radar's override) -->
```
**Errors & edge cases:** no steps on the board → only the faint border · the game not in front → hidden, the watch skips it · the window made after the page sent → `dv_guide_state` · a kept place on no screen → keep where it is · scale ≠ 100% → band in physical px = `GUIDE_BORDER × scale_factor` · the pointer slips off the band mid-press → the button is down: still catching; moved before 300 ms → cancelled · never focused (`.focusable(false)`, `show_quiet`, no tao visibility calls) · macOS / Linux: no click-through (desktop target is Windows)
**Tests:**
- squares → `src/domain/daevanion.test.ts` "guideSquares: steps on the board's grid, numbers, holes empty"
- grips and press → `src/ui/guide.test.ts` "gripAt: corners, edges, band, inside" and "pressOutcome: held, moved early"
- Rust → `meter.rs` "on_border: band, corners, outside, scale 1.5", "visible: the guide with the game in front, behind, follow off"; `places.rs` "pick_place: first time keeps, kept restores, off screen keeps", "guide_key per board"; `cargo build`
- desktop checks for the player (listed in the PR): a click inside reaches the game; resize from each edge and corner; long-press move; a short click on the border does nothing; the game keeps the focus throughout; hidden on alt-tab; each board back at its own place

**Tasks**
- [x] **T1.1** `guideSquares` + `DvGuide` (test first) — files: `src/domain/daevanion.ts`, `daevanion.test.ts` — proves: "guideSquares…"
- [x] **T1.2** `ui/guide.ts` `gripAt`, `pressOutcome`, constants (tests first) — files: `src/ui/guide.ts`, `guide.test.ts` — proves: the two tests
- [x] **T1.3** Rust places: `set_board`, `guide_key`, `pick_place` (tests first), `follow` remembering under the board — files: `src-tauri/src/places.rs` — proves: the places tests
- [x] **T1.4** Rust window: `DVGUIDE` in `Auto` / `Visible` / `any()` / the loop / the edit branch (test first), `build`, `set_click_through`, the watch thread with `on_border` (test first), `dv_guide` / `dv_guide_state` registered in `lib.rs`, `dvguide` in `capabilities/default.json` — files: `meter.rs`, `lib.rs`, `capabilities/default.json` — proves: the meter tests + `cargo build`
- [x] **T1.5** `ui/DvGuideOverlay.svelte`, `main.ts` `#dvguide`, `infra/meter.ts` `dvGuide` / `onDvGuide` (Tauri event + state; localStorage in the browser), the `style.css` override — files: those — proves: svelte-check + browser check of `#dvguide`

### F2. "Show in game" on the optimizer
**Interfaces:** `Daevanion.svelte`: a "Show in game" Button (`aria-pressed`) beside Reset marks; while on, an effect sends `guideSquares(shownBoard, result.steps)` on every change of that value (no extra debounce); off / page left (`$effect` cleanup) → `dvGuide(null)`. A one-line hint under it: "Drag its border to resize it over the game's board, hold the border then drag to move it; clicks inside go through to the game."
**Errors & edge cases:** no boards yet → disabled · class switched → the new class's shown board · browser → the preview channel, the hint says "browser preview: open #dvguide in another tab"
**Tests:** browser check: on → `#dvguide` in another tab shows the squares where the page's numbers are; switching board updates it; off clears

**Tasks**
- [x] **T2.1** the button, the effect and the hint — files: `src/ui/pages/Daevanion.svelte` — proves: browser check
- [x] **T2.2** CLAUDE.md lines — files: `CLAUDE.md`

## Risks
- `WS_EX_TRANSPARENT` on a WebView2 window → check on the player's PC; fallback: the two-window ring (`SetWindowRgn`) noted in ADR-2
- A click-through window can't be closed from itself → the page's button, and leaving the page, close it

## Review (2026-12-30, subagent)
Rewritten after it: Win32 click-through instead of tao's (focus and visibility), physical px band, the grid inset by the band and no
`#app` background, places remembered as they happen per board (`pick_place`), the watch keeps catching while the button is down and
reads a cached rect, `any()` / loop / tests for the guide, Edit overlays dropped, capabilities, named desktop checks, rows × cols with
squares as a share of the cell, no debounce, the browser preview in the plan, an async command with no window calls under `auto`.

## Build changes
- 2026-12-30 · T1.2: the whole band is edges and corners, so a press there resizes when dragged at once and moves when held 300 ms first (`pressOutcome` "resize" / "move" / "wait"); no separate "band" grip.

- 2026-12-30 · T1.4: the watch reads our window's rect with `GetWindowRect` each tick (a direct Win32 call, no UI-thread round trip) instead of a rect cached from Moved / Resized; the scale once a second. The `windows` crate gains the `Win32_UI_Input_KeyboardAndMouse` feature (`GetAsyncKeyState`), same allowed dependency. The Windows-only code can't be compiled in this Linux workspace (no Windows std): checked against windows 0.62.2's signatures by hand; the release job's Windows build is its real check.

- 2026-12-30 · code review: the guide built without the invisible shadow insets (`.shadow(false)`), so the window rect is the band the page draws; the band 16 px (Tauri's own resize ring takes its outer few px: a press there resizes at once); click-through = tao's own styles (`WS_EX_LAYERED | WS_EX_TRANSPARENT`, no `SetLayeredWindowAttributes`), checked every tick; the watch reads the HWND once (a reopened window gets a fresh state, a failed spawn clears the flag); `dv_guide` sync so the page's calls run in order; the old board's place kept as the window stands before another board is set (`places::keep_board`); pointer capture on a press; the button disabled with no board; the `#app` override in the component.

## Plan changes
- 2026-12-30: moved and resized from a thin border (edges/corners like an image editor, long press then drag) (the player)
- 2026-12-30: no Edit overlays for the guide (review); the browser preview through localStorage (review)

## Open questions
None.
