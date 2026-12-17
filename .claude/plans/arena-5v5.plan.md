# 5v5 arenas missing from the PvP Log

Status: closed (fixed by krajetum, the player 2026-12-15) · Type: bug · Planned: 2026-12-15

## Problem
After a 5v5 arena nothing appears in the PvP Log's Arena history (the player, 2026-12-15). It worked on 2026-10-27 (the test
`the_line_up_makes_sides_servers_and_levels` in `src-tauri/meter/src/arena.rs`).

## Analysis
- **Today:** the engine builds a match when you leave the arena's map (`engine.rs` around line 575): only for a map that is not open
  world, not the Abyss (20), not Chaotic Outer Reshanta (23) and not a dungeon (600000-699999), and only with PvP hits on both sides
  (`build_match`). The app drops matches on dungeon maps too (`domain/arena.ts` `isDungeonMap`).
- **Possible causes:** the 5v5 map now has an id in one of the skipped ranges; a patch renumbered the PvP or line-up records; the
  match is built only on the next map load and that never comes (e.g. the game closed in the arena).
- **Needed:** a recording of one 5v5 from the queue to back in the world (Settings › Diagnostics), with the times.

## Features to implement
To be written once the recording shows the cause.

## Open questions
- The 5v5's map id and what the recording shows.
