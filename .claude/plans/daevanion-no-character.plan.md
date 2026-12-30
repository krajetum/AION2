# Daevanion optimizer without a character (like NotMeter)

Status: designed · Type: change · Planned: 2026-12-30 · Design: daevanion-no-character.design.md

## Problem
The Daevanion optimizer (Plan › Daevanion optimizer, `daevanion-optimizer.plan.md`, merged into beta in PR #258) only works once a character's official profile is read: the board layouts come from it. The player wants it to work like NotMeter: open it, pick a class, plan on its boards with nothing owned, mark owned glyphs by hand; a character is optional and only fills the owned glyphs.

## Analysis
- **Today:**
  - `src/ui/pages/Daevanion.svelte`: the boards are `sheet.profile.boards` + `sheet.boards[id].nodes` of a `CharacterSheet`. Without a character the page only shows "Pick a character".
  - `src/ui/parts/CharacterPicker.svelte` opens the in-game character by itself.
  - `domain/daevanion.ts` `optimize` takes `OptBoard[]` and treats `node.open` as owned. The engine needs no change for boards without a character.
  - Presets are per class (`DaevanionPreset.className`) and keep Require / Avoid marks by board name + row/col.
- **What the site sends (checked 2026-12-30 with the player's Templar):** `/api/character/daevanion/detail` answers **any** board id for any character id, with that board's full layout and `open` 0 on boards of another class.
  - Board ids run in tens per class, 7 boards each: 11-17 Gladiator, 21-27 Templar (the player's, sure), 31-37 Ranger, 41-47 Assassin, 51-57 Spiritmaster(?), 61-67 Sorcerer, 71-77 Cleric, 81-87 Chanter(?), 91-97 a ninth class (Fighter?).
  - Read from the skills on each board, e.g. 51 "Soul's Cry", 81 "Protection Circle", 91 "Shatter Frontline".
  - The board names (Nezekan, Zikel, …) and the shared pool are the same in every class.
- **Gap:** no layout without a character, no class choice, no Owned mode.
- **Constraints:**
  - Game data © NCSOFT, bundled like the map images and the test fixture: credited in `NOTICE.md`, outside the GPL.
  - Read only through the official endpoints (no NotMeter data).
  - No new dependency.
  - Layers `domain` ← `app` ← `ui` / `infra`.
  - Class names must not be guessed: each is checked against a real profile of that class when the data is built.
- **Decisions:**
  - Boards bundled in the app for every class (offline, no character needed), refreshed by a script after a patch. A picked character's boards from the site win over the bundled ones.
  - The page opens on a class picker. The default is the class of the character in game, else the last class used. A character is optional: picking one fills the owned glyphs.
  - Owned mode like NotMeter: mark glyphs you already opened by hand. It adds to what a loaded character owns and is kept in presets.
  - Classes checked against real profiles while building the data (the player wasn't sure of the names).
  - Boards 91-97 included, named "Fighter" (the player's choice; the name is still checked like the others).

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Bundled boards for every class** (M) — a data file with the 7 boards of each class (layout only: row, col, grade, type, effects; no character, nothing open), built by a script from the official endpoint, and a loader.
  - Acceptance (EARS):
    - THE app SHALL bundle, per class, the 7 boards (name, id, nodes) as the site sends them, with no character data and every node not open.
    - THE file SHALL name each class with the site's `className` after the build checked that a real profile of that class lists those board ids; IF a class's name can't be checked THEN THE script SHALL refuse to write it unless the player named it (`--name`), which is written `checked: false` and shown "(name not checked)".
    - WHEN the Daevanion page opens THE app SHALL load the file on demand (not in the main bundle).
    - THE file SHALL be credited in `NOTICE.md` as NCSOFT game data outside the GPL.
    - IF the file is missing a class THEN THE class picker SHALL not list it.
  - Where: `src/assets/daevanion-boards.json`, `scripts/daevanion-boards.mjs` (Node, no deps: fetches the official endpoint for each board id and checks the class names), `src/domain/daevanion.ts` (`loadBundled`: shape check → `{ className, boards: OptBoard[] }[]`, through `parseBoard` / `parseNode`), `NOTICE.md`.
  - Tests: `daevanion.test.ts` "bundled boards: every class has 7 boards with the pool's names, nothing open, costs add up"; "a malformed class is dropped"; the Templar boards in the file match the fixture's layout.
  - Depends on: none.

- [ ] **F2. Class first, character optional** (M) — the page works with no character: a class picker, the bundled boards; "Load a character" (the existing picker) fills the owned glyphs from the official profile.
  - Acceptance (EARS):
    - WHEN the page opens with no character THE page SHALL show the class picker and the class's bundled boards, ready to plan with nothing owned.
    - THE default class SHALL be the in-game character's class when the meter knows it, else the last class used on this PC (localStorage), else the first in the file.
    - WHEN a character is loaded THE page SHALL switch to its class, use its boards from the site (owned glyphs filled), and show whose boards they are with a way back to "no character".
    - IF the character's profile or boards can't be read THEN THE page SHALL keep the bundled boards of that class and say what failed, with Try again.
    - WHEN the class changes THE page SHALL reset points, orders, minimums and marks (as opening another character does today).
    - THE page SHALL no longer open the in-game character by itself; it only uses its class as the default.
  - Where: `src/ui/pages/Daevanion.svelte`, `src/ui/parts/CharacterPicker.svelte` (an `auto` prop: off on this page), `src/ui/parts/sheet.svelte.ts` unchanged.
  - Tests: browser check (headless Chrome on `npm run dev`): the page opens on a class with no character and plans; switching class resets; "Load a character" (Demo Alt) fills the owned glyphs and switches to its class; back to no character; `npm run check`.
  - Depends on: F1.

- [ ] **F3. Owned by hand** (S) — a fourth board mode, Owned, like NotMeter: a click marks a glyph as already opened (free, a start for the path); a glyph the character owns stays owned.
  - Acceptance (EARS):
    - WHEN the Owned mode is picked and a glyph is clicked THE page SHALL toggle it as owned by hand; owned-by-hand glyphs SHALL count as owned for the path, the points and the minimums, as a loaded character's do.
    - IF a glyph marked owned by hand isn't connected to the start through owned glyphs THEN THE engine SHALL still treat it as owned (as the game's open glyphs), and the page SHALL say it isn't connected.
    - THE Reset marks action SHALL clear the owned-by-hand marks too; a loaded character's own glyphs SHALL stay.
    - THE presets SHALL keep the owned-by-hand marks (`DaevanionPreset.owned`, by board name + row/col; old presets without it load with none).
  - Where: `src/domain/daevanion.ts` (`OptInput.owned?: NodeRef[]` applied in `Grid`; `DaevanionPreset.owned`, `cleanPresets`, `fitPreset`), `src/ui/pages/Daevanion.svelte`, `src/ui/parts/DaevanionGrid.svelte`.
  - Tests: `daevanion.test.ts` "owned by hand is free and starts paths", "owned by hand counts for minimums", "presets keep owned marks; old presets get none"; browser check of the mode.
  - Depends on: none (built after F2 for the page).

## Deferred
Not in this round.

- **D1. Global / KR-TW boards** — NotMeter switches between Global and KR/TW layouts · Why later: not asked for; the KR site's endpoints aren't known · Revisit when: the player wants KR layouts.
- **D2. In-game guide overlay** — still deferred from `daevanion-optimizer.plan.md` (D1 there).

## Open questions
- The class of boards 51-57, 81-87 and 91-97 (Spiritmaster, Chanter and Fighter by their skills): F1's script checks each against a real profile of that class before writing it. If no Fighter profile can be found in EU, F1 asks the player before naming 91-97.
