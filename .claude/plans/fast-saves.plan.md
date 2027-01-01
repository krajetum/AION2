# Saves that don't freeze the page

Status: building · Type: bug · Planned: 2027-01-01

## Problem
Each save of `data.json` blocked the main window long enough to drop frames, about once a second in a fight; the DPS Log's
file (`fights.json`) froze it longer, once per boss fight.

## Analysis
- **Today:** `ui/actions.ts` `save()` → `snapshot()` (`$state.snapshot`) → `infra/storage.ts` `saveData` (indented JSON) →
  `file_save` (`src-tauri/src/savefile.rs`).
- **Root cause, cost:** Svelte's snapshot calls `structuredClone` once per number and string, in release builds too. Svelte's
  production code in Node, the player's save (2.6 MB compact, 5.1 MB indented): snapshot 367 ms + indented JSON 35 ms + the call's
  second JSON 27 ms = ~430 ms per save (dev ~450). `fights.json` (13 MB, ~580 fights): 1.4-1.7 s + 110 ms + 40 ms.
- **Root cause, how often** (traced in the debug app in a dungeon): all 17 saves of a 31 s fight came from the skill tracker
  (`takeSkillCasts` / `takeSkillBuffs`): a cooldown's length changes with almost every cast (6300 → 5600 → …), new buffs.
- **Constraints:** savefile.rs's safety stays (temp file, `.bak`, one save at a time); same file shapes; no new dependency.
- **Decisions (player, 2027-01-01):** game-driven saves grouped by 10 s; the DPS Log fixed too; written before an update
  installs and on the tray's Quit.

## Features to implement
- [x] **F1. Only what changed is turned into text again** (M) — `ui/save-text.svelte.ts` `textOf`: one `$derived` JSON per part
  of the save (top-level keys; `map` and `gathering` one level deeper: 80% of the file, mostly lists replaced whole), so
  Svelte's own change tracking says which parts to redo. Compact JSON, sent to Rust as bytes.
  - Acceptance (EARS):
    - THE text SHALL always equal `JSON.stringify` of the whole save, whatever was changed, added or deleted.
    - WHEN a save has one small change THE page SHALL not be blocked for 50 ms.
    - IF the webview can't send bytes THEN THE command SHALL take the same bytes as a JSON list (Tauri's fallback).
  - Where: `src/ui/save-text.svelte.ts`, `state.svelte.ts`, `actions.ts`, `infra/storage.ts`, `savefile.rs`.
  - Tests: `src/ui/save-text.test.ts` (random changes against `JSON.stringify`), savefile.rs tests. Depends on: none
- [x] **F2. Game-driven saves grouped** (S) — `saveSoon()`: the first change starts a 10 s wait, any save takes it along. The
  player's changes and tasks ticked by the game still save at once.
  - Acceptance (EARS):
    - WHILE the meter changes data THE app SHALL save at most once every 10 s for it.
    - WHEN an update is about to install or the tray's Quit is picked THE app SHALL save first.
    - IF the page doesn't answer Quit THEN THE app SHALL quit after 3 s.
  - Where: `actions.ts`, `main.ts`, `infra/system.ts`, `lib.rs`. Tests: in the debug app. Depends on: F1
- [x] **F3. The DPS Log's file** (S) — `ui.fights` is raw state (fights are never changed, only added or removed), each
  fight's text kept once made.
  - Acceptance (EARS): WHEN a boss fight is added THE app SHALL turn only that fight into text.
  - Where: `state.svelte.ts`, `infra/fights.ts`, `domain/fights.ts`. Tests: `fights.test.ts`. Depends on: F1
- [x] **F4. "Offline: undefined"** (S) — the HTTP plugin rejects with a plain string: news, codes and Twitch Drops show it.
  - Where: `actions.ts`. Tests: in the debug app (its Worker address is dead). Depends on: none

## Deferred
- **D1. `map.pets` in pieces** — a new pet spot redoes that whole list (~50 ms) · Why later: new spots are rare, and grouped ·
  Revisit when: a watch shows it.
- **D2. Dodge and Templar Weapon Equipment replace each other in the skill tracker** — ids 12000100 / 12000101 share
  `skillBase` 1200 · Why later: another problem, found here · Revisit when: next skill tracker work.

## Open questions
None.
