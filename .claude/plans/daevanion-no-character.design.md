# Daevanion optimizer without a character (like NotMeter): design

Status: built · Plan: daevanion-no-character.plan.md · Designed: 2026-12-30

## Overview
Every class's 7 boards ship in `src/assets/daevanion-boards.json`, in the site's own node shape trimmed. A Node script builds the file from the official endpoint and checks each class's name against real profiles. The Daevanion page loads the file on demand and opens on a class picker. The default class is the in-game character's, else the last one used, else the first. It plans on the bundled boards with nothing owned. "Load a character" (the existing picker, no auto-open here) swaps in that character's boards from the site with its owned glyphs. A fourth board mode, Owned, marks glyphs owned by hand. The engine takes them as `OptInput.owned`, and presets keep them.

```mermaid
flowchart LR
  script[scripts/daevanion-boards.mjs] -->|official endpoint, class names checked| file[(src/assets/daevanion-boards.json)]
  file -->|dynamic import| load[domain/daevanion.ts loadBundled]
  load --> page[ui/pages/Daevanion.svelte]
  sheet[CharacterSheet boards, optional] --> page
  page -->|OptInput + owned| engine[domain/daevanion.ts optimize]
  page --> presets[(AppData.daevanionPresets + owned)]
```

## Decisions
### ADR-1. File format
- Options:
  - The site's node objects, trimmed: `{row, col, grade, type, effectList}`, read through `parseNode`.
  - Our own compact tuples, with a new parser.
- Chosen: the site's shape trimmed, `icon` kept so the grid shows the site's glyph icons without a character. The same parser as the live boards means one code path, and `parseNode`'s checks apply. About 0.9 MB of JSON (the fixture is about 100 KB a class), loaded only by this page (Vite splits a dynamic import; `recipes.json` already loads this way).
- Consequences: a bigger file than tuples. Acceptable for one lazy chunk.

### ADR-2. How the class names are checked
- Options:
  - Trust the skills on the boards.
  - The script finds one real profile per class: it searches common letters on one server, reads profiles (their `className` + `daevanion.boardList` ids) until every tens is matched, capped and spaced like the app's queue.
  - The player gives one character per class.
- Chosen: the script reads profiles until every tens is matched.
  - First the players given with `--probe <name>@<serverId>` (taken from the save's PvP Log or static members: about 9 lookups).
  - Then, only if some tens is still unmatched, a capped vowel search (≤ `MAX_LOOKUPS` 300, 150 ms apart, User-Agent `AION2-Companion/<version>` as `armory.rs`).
  - The class name written is the site's own `className`.
  - A tens with no profile found is left out, unless `--name <tens>=<Class>` is given (the player's yes, e.g. 9=Fighter, not in EU yet). That class is written with `checked: false`, and its picker entry says "(name not checked)".
- Consequences: with probes, about 70 board reads + 9 profiles; without, up to `MAX_LOOKUPS` more, about a minute. It runs where the site is reachable: the player's PC (`node scripts/daevanion-boards.mjs --char <id> --server <id>`). In the build, the same steps can run in the player's browser pane, saved with the player's yes.

### ADR-3. Where the page keeps the class and the source
- Chosen: page state. `cls` = the class shown; `loaded` = a `CharacterSheet` or null. Boards = the loaded character's boards, by board name, when its class is `cls`; else, and for any of its boards not read, the bundled ones. The last class goes in localStorage `aion2-daevanion-class`.
- Consequences: nothing new in the save file except `DaevanionPreset.owned`.

## Data model
- `src/assets/daevanion-boards.json`: `{ source: string, read: "YYYY-MM-DD", classes: { name: string, checked: boolean, boards: { id: number, name: string, nodeList: { row, col, grade, type, effectList: { desc }[] }[] }[] }[] }`. It has no `open` and no character id or names. Credited in `NOTICE.md` (© NCSOFT, outside the GPL).
- `DaevanionPreset.owned: NodeRef[]` is new. `cleanPresets` reads a missing value as `[]`, so old presets load with none; no `SEED_VERSION` change.

## Features

### F1. Bundled boards for every class
**Interfaces**
```ts
// src/domain/daevanion.ts
export interface ClassBoards { name: string; checked: boolean; boards: OptBoard[] }
/** The bundled file → classes with 7 well-formed boards each (nodes through parseNode, none open); others dropped. */
export function loadBundled(raw: unknown): ClassBoards[];
export const BOARDS_PER_CLASS = 7;
export function tensOf(boardIds: number[]): number | null;           // 21..27 → 2; ids of two tens → null
/** The page's default class: the meter's job (any case; aliases: the meter says "Brawler" for the class the bundled file may call "Fighter"), else the stored one, else the first. */
export const CLASS_ALIASES: Record<string, string[]> = { brawler: ["fighter"], fighter: ["brawler"] };
export function defaultClass(job: string | null | undefined, stored: string | null, classes: string[]): string | null;
// src/ui/pages/Daevanion.svelte: const bundled = import("../../assets/daevanion-boards.json").then((m) => loadBundled(m.default))
```
```txt
scripts/daevanion-boards.mjs --char <characterId> --server <serverId> [--region eu] [--probe Name@2318 …] [--name 9=Fighter] [--out src/assets/daevanion-boards.json]
  1. for tens 1..9, boards tens*10+1 .. +7: GET /api/character/daevanion/detail (the URL as armory.ts daevanionUrl), keep row/col/grade/type/effectList of type≠"None"
  2. class names: the --probe players' profiles first; then, for tens still unmatched, search letters (a, e, i, o, u, …) on --server through the search endpoint (armory.ts searchUrl), read each found profile (infoUrl): className + daevanion.boardList ids → tens; stop when every tens with boards is matched or MAX_LOOKUPS
  3. write the classes matched (checked: true) + the --name ones (checked: false); print what was left out
```
**Errors & edge cases:**
- A board answers with no nodes → that class is incomplete and left out (printed).
- A class with no profile found → left out unless `--name`.
- The site is down → the script stops with the error and writes nothing.
- The file is malformed or a class has fewer than 7 boards → `loadBundled` drops it, and the picker doesn't list it.

**Tests** (EARS → test, `src/domain/daevanion.test.ts`):
- THE file SHALL hold every class's 7 boards, nothing open → "bundled boards: every class has 7 boards with the pool's names, nothing open, costs add up" (each class: the 7 POOLS names, one Start at 8,8 per board, every node a known grade, nothing open, each board's cost sum > 0 and the shared pool's 4 boards present; the exact 89/…/153 counts and 134/…/232 costs are asserted for Templar only, the one class checked by hand).
- Templar in the file = the fixture's layout → "bundled Templar matches the official fixture".
- IF malformed THEN dropped → "loadBundled drops a malformed class".
- The script's class matching (`tensOf(boardIds)`: a profile's board ids → its tens, or null when they don't share one) lives in `daevanion.ts` and is tested there → "tensOf: a profile's 7 ids give its tens; mixed ids give none". The script imports it.
- "Loaded on demand" → `npm run build` shows the JSON in its own chunk (checked once in the build, noted in the commit).

**Tasks**
- [x] **T1.1** `loadBundled`, `tensOf`, `defaultClass` + tests on a small inline file — files: `src/domain/daevanion.ts`, `daevanion.test.ts` — proves: "loadBundled drops a malformed class", "tensOf…", "defaultClass: job, alias Brawler/Fighter, stored, first, none".
- [x] **T1.2** `scripts/daevanion-boards.mjs` (Node 24, fetch, no deps) — files: the script — proves: run on the player's PC, or the same steps in the browser pane with the player's yes; the output passes T1.3.
- [x] **T1.3** The file + NOTICE.md + the data tests — files: `src/assets/daevanion-boards.json`, `NOTICE.md`, `daevanion.test.ts` — proves: "every class has 7 boards…", "bundled Templar matches the official fixture".

### F2. Class first, character optional
**Interfaces**
```ts
// CharacterPicker.svelte props: { current: Found | null; onopen: (c: Found) => void; auto?: boolean /* default true; false = never opens the in-game character by itself */ }
// Daevanion.svelte (page state)
let classes: ClassBoards[] = [];            // from loadBundled, once
let cls = $state<string>(…);                // defaultClass(ui.meter?.profile?.job, localStorage "aion2-daevanion-class", classes' names)
let loaded = $state<{ found: Found; sheet: CharacterSheet } | null>(null);
const boards = $derived<OptBoard[]>(…);      // the class's 7 boards: the loaded character's by name where read and same class, else bundled
```
**Errors & edge cases:**
- No bundled file / the import fails → the page says so and offers "Load a character" (today's flow).
- A character of a class not in the file → its own boards only, with its class added to the picker for this session.
- A character's profile fails → the bundled boards stay, with "Couldn't read <name>: … Try again".
- The class changes (the picker or a character of another class) → points, orders, minimums, marks and owned-by-hand marks reset; the preset list follows the class.
- A character of the class shown is loaded → the setup stays; owned-by-hand marks stay and add to the character's.
- "No character" → the setup stays, the character's owned glyphs go (owned-by-hand stay).
- The meter's class spelling differs from the file's → `defaultClass` (any case + `CLASS_ALIASES`).

**Tests:**
- Browser check (headless Chrome on `npm run dev`, as the last build did):
  - the page opens with no character on the default class and plans after typing points;
  - switching class resets the setup and shows the new boards;
  - "Load a character" → Demo Alt switches to Gladiator: its 3 demo boards (made-up layouts, `armory-demo.ts`) with owned glyphs replace those names, the other 4 stay bundled;
  - "Demo Broken" → its profile fails: the bundled boards stay, with the error and Try again;
  - "No character" goes back to the bundled boards;
  - the class is remembered after a reload.
- `npm run check`.

**Tasks**
- [x] **T2.1** `CharacterPicker` `auto` prop — files: `src/ui/parts/CharacterPicker.svelte` — proves: browser check that the Daevanion page doesn't open the in-game character while the Gear optimizer still does.
- [x] **T2.2** Daevanion page: class picker, bundled boards, optional character, class memory — files: `src/ui/pages/Daevanion.svelte` — proves: the browser checks above.

### F3. Owned by hand
**Interfaces**
```ts
// src/domain/daevanion.ts
export interface OptInput { /* … */ owned?: NodeRef[] }   // glyphs owned by hand: taken as open (free, path starts) on the boards given
export interface OptResult { /* … */ loose: NodeRef[] }   // owned glyphs (any source) not connected to the start through owned glyphs
export interface DaevanionPreset { /* … */ owned: NodeRef[] }
// DaevanionGrid props: marks gains `owned: NodeRef[]`; mode "owned" in the page's ToggleGroup (Require / Avoid / Owned / Clear)
```
**Errors & edge cases:**
- Owned on a glyph also Required → it's owned: the Require is met, no step.
- Owned on an Avoided glyph → owned wins; Avoid only stops new steps.
- Owned by hand on a glyph the character already owns → no change.
- Loose owned glyphs (not connected to the start through owned glyphs) → they count as owned for value and minimums, but paths start only from the start and the owned glyphs connected to it (the game won't let you click from a lone glyph). The page lists them under Results: "Not connected to the start: …".
- Reset marks → clears require, avoid and owned by hand. A loaded character's own glyphs stay.
- Clear on a character-owned glyph → nothing (it is the game's).

**Tests** (`src/domain/daevanion.test.ts`):
- Owned is free and starts paths → "owned by hand is free and starts paths" (tiny board: an owned glyph two cells away lets the next one cost only itself).
- Owned counts for minimums → "owned by hand counts for minimums".
- Loose owned glyphs are reported and never start a path → "loose owned glyphs are listed and start no path".
- Presets keep owned; old presets get none → "presets keep owned marks; old presets get none" (cleanPresets round trip; fitPreset drops owned marks on missing glyphs too).
- UI → browser check: Owned mode marks a glyph (full colour, tick), the path changes, Reset clears it, a preset saves and reloads it.

**Tasks**
- [x] **T3.1** Engine: `OptInput.owned`, `OptResult.loose`, paths from connected owned glyphs only (`Grid` sources = start + owned reachable from it) — files: `src/domain/daevanion.ts`, `daevanion.test.ts` — proves: the three engine tests.
- [x] **T3.2** Presets: `owned` in `DaevanionPreset`, `cleanPresets`, `fitPreset` (dropped owned marks counted in `dropped`) — files: same, `src/app/daevanion.test.ts` fixture shape — proves: "presets keep owned marks; old presets get none".
- [x] **T3.3** UI: the Owned mode; owned-by-hand glyphs look owned on the grid, leave the points' max and the tab's costs (`costOf` / `maxPoints` read open + owned by hand); Reset; `current()` / `load()` carry `owned`; the loose list — files: `Daevanion.svelte`, `DaevanionGrid.svelte` — proves: the browser check.

## Risks
- **The class-name search finds no profile for a class** (Fighter in EU) → it is left out, or named with `--name` after the player's yes (`checked: false`).
- **The site changes board ids after a patch** → rerun the script. The page still works with a loaded character, whose boards come live from the site.
- **File size (~0.9 MB)** → a lazy chunk, only on this page.
- **The browser pane can't run the script (CORS on cross-endpoint reads)** → the Node script on the player's PC is the main path; the pane only as a fallback (same origin, as for the fixture).
- **The workspace can't reach the site** → run the script on the player's PC, or the same steps in the browser pane with the player's yes (as for the fixture).

## Build changes
- 2026-12-30, T1.2/T1.3: the file was built by the script's steps run in the player's browser pane (same origin + the search API allows it), saved with the player's yes; the search answer carries `pcId` (the class), so one profile per class sufficed (85 requests). The site names tens 9 "Brawler" (the meter's name too), not "Fighter": the official name is used, every class `checked: true`, no `--name` needed. The file is ~1.6 MB (icon links kept), a lazy chunk.

## Plan changes
With the player's choice (91-97 included as "Fighter") and the review (2026-12-30):
- F1's "the script SHALL refuse to write a class it can't check" now allows a class named with `--name` after the player's yes. It is written `checked: false` and shown "(name not checked)" in the picker.
- The class name written is the site's `className`.

### 2026-12-30 · review
- Loose owned glyphs are judged before any step (the game's view; a plan reaching one doesn't clear the warning) and listed over every board (`looseOwned`).
- A minimum never aims at a glyph already taken; a board with no Start seeds from its owned glyphs; `loadBundled` rejects a board holding an unknown glyph.
- The page uses a character's boards only once its class is the page's, and drops marks by hand on glyphs the character owns.

## Open questions
- Whether 51-57 / 81-87 / 91-97 are Spiritmaster / Chanter / Fighter: answered by T1.2's profile check. 91-97 needs the player's yes for `--name` if no Fighter profile is found.
