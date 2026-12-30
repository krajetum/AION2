# Daevanion optimizer: the guide over the game ("Show in game")

Status: designed · Type: feature · Planned: 2026-12-30 · Design: daevanion-guide-overlay.design.md

## Problem
The player wants NotMeter's "Show in game": the optimizer's yellow numbered squares (the suggested glyphs in click order, the
player's screenshot 2026-12-30) drawn over the game's own Daevanion board, so they can follow them while clicking in the game.
Deferred twice (`daevanion-optimizer.plan.md` D1, `daevanion-no-character.plan.md` D2); asked for now.

## Analysis
- **Today:** `src/ui/pages/Daevanion.svelte` + `parts/DaevanionGrid.svelte` draw the board and `result.steps` (numbered, the next
  one pulsing); page state in memory. Overlay windows: `src-tauri/src/meter.rs` (`OVERLAYS`, `Auto` switches, `set_visible` with
  `show_quiet` / `hide_quiet`, shown only with the game in front, `settings.overlayFollowGame`), places per window label in
  `places.rs` (`<label>:wh` for sized ones), Edit overlays (`hud.ts` `HUD_OVERLAYS`, `EditFrame.svelte`: drag + corner resize for
  `sized_by_hand`); data pushed to a window by an event and kept for a window made later (the boss tiles: `boss_tiles` /
  `boss_tiles_state`). No overlay is click-through today (`set_ignore_cursor_events` unused).
- **Gap:** no window draws the plan over the game.
- **Constraints:** ToS: a normal always-on-top window, no screen reading, no input to the game; aligned by hand only (auto-fit
  stays out, `daevanion-optimizer.plan.md` D2). Click-through = the window's own flag. UI in English. No new dependency.
- **Decisions (the player, 2026-12-30):** clicks go through to the game: the overlay can only be moved and resized (no clicking
  on it otherwise); resized by dragging its edges and corners like an image editor, moved by a long press then drag (2026-12-30:
  a single window can't pass a click to the game and catch a long press on the same spot without re-sending the click, which the
  app never does, so both happen on a thin border; inside, every click goes through); all numbers stay lit (no progress tracking, no "next" pulse); it follows the board shown in the optimizer, each
  board with its own place and size on the screen; only the yellow squares and their numbers (no title, no grey glyphs, no
  background); opened by "Show in game" on the optimizer.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. The guide window** (M)
  - Acceptance (EARS):
    - WHEN "Show in game" is on THE app SHALL show an always-on-top transparent window drawing, for the board shown in the optimizer, a yellow square with its number on each suggested glyph, at its place on the board's grid (holes and unsuggested glyphs empty, no background)
    - THE window SHALL have a thin, faint border; every click inside it SHALL go through to the game
    - WHEN the player drags an edge or a corner of the border THE window SHALL resize from that side (like an image editor)
    - WHEN the player presses the border for about 0.3 s and drags THE window SHALL move with the pointer; a short click on the border does nothing
    - WHILE the game is not in front THE window SHALL hide like the other overlays (when the player follows the game), and never take the focus
    - WHEN the board, the points or the marks change THE window SHALL redraw within a second
    - WHEN another board is shown THE window SHALL move to that board's own place and size (the first time: the place of the board shown before)
  - Where: `src-tauri/src/meter.rs` (label `dvguide`, a switch, click-through except under the pointer on the border (a pointer watch), the plan kept for a window made later), `places.rs` (a place per board), `src/ui/DvGuideOverlay.svelte`, `index.html#dvguide` in `main.ts`, a pure `domain/daevanion.ts` helper for the squares
  - Tests: `daevanion.test.ts` "guideSquares: steps on the board's grid, numbers, holes empty"; `cargo build` + Rust test for the per-board place key; browser check of `#dvguide` with a demo plan
  - Depends on: none

- [ ] **F2. "Show in game" on the optimizer** (S)
  - Acceptance (EARS):
    - THE Daevanion optimizer SHALL have a "Show in game" switch next to the board's marks (in the browser: a preview in another tab, `#dvguide`)
    - WHILE it is on THE page SHALL send the shown board's squares to the window on every change
    - WHEN the page is left or the switch turned off THE window SHALL close
  - Where: `src/ui/pages/Daevanion.svelte`, `src/infra/meter.ts` (the command + event), `src/ui/state.svelte.ts` if the switch must outlive the page (memory only)
  - Tests: browser check (the button, the message sent in the demo); desktop check listed for the player
  - Depends on: F1

## Deferred
- **D1. Auto-fit to the game's board** — stays out (reading the screen), as before.

## Open questions
None.
