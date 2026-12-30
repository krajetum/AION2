# Daevanion optimizer and Gear optimizer (Plan section): design

Status: built · Plan: daevanion-optimizer.plan.md · Designed: 2026-12-30

## Overview
`parseBoard` stops throwing the node list away. Each board becomes a list of `BoardNode`s with grid position, cost and effects.
A pure engine in `src/domain/daevanion.ts` grows a path from the start and the owned nodes. It works greedily by paths: on each step one Dijkstra per board gives the cheapest way to every node, the path with the best value per point that fits the budget is taken, and its nodes are appended in click order. Required nodes come first, then minimums, then value. A last pass drops weak leaves and refills.
Presets are a save-file list per class. Two new pages in the sidebar's "Plan" group reuse `CharacterSheet` with a shared character picker: the Daevanion optimizer, and the Gear optimizer (`GearTab` + `UpgradeCards`).

```mermaid
flowchart LR
  site[aion2.plaync.com /daevanion/detail] -->|armory_get| infra[infra/armory.ts boardOf]
  infra -->|domain/armory.ts parseBoard → Board.nodes| sheet[ui/parts/sheet.svelte.ts CharacterSheet.boards]
  sheet --> page[ui/pages/Daevanion.svelte]
  page -->|OptInput| engine[domain/daevanion.ts optimize]
  engine -->|OptResult| page
  page -->|save / delete / rename| app[app/daevanion.ts]
  app --> data[(AppData.daevanionPresets)]
  data --> page
```

## Decisions
### ADR-1. Path search
- Options:
  - Exact search (ILP / branch and bound): exact, but no solver is allowed and pure-TS exact search on 152+ nodes is too slow.
  - Node-by-node greedy (best frontier node by value/cost): fast, but it can't see a valuable node 3 steps away behind worthless connectors.
  - Path greedy with Dijkstra + leaf-swap pass: sees far targets through their cheapest path, a few ms per board.
- Chosen: path greedy + improvement pass. It is fast enough for live updates (≤ 200 ms at 570 points on 4 boards) and handles connectors. No dependency.
- Consequences: not guaranteed optimal (NotMeter isn't either). The tests pin the expected behaviour on the fixture, and the constants live in one place to tune.

### ADR-2. Value of a node
- Options:
  - Raw value: an HP +100 node would beat everything.
  - Lexicographic by rank: NotMeter doesn't do this (Ariel 20 pts took cheap low-rank commons).
  - Rank weight × normalized units, per point spent.
- Chosen: `value(node) = Σ over its ticked effects of rankWeight(rank, n) × value / typical(effect)`.
  - `rankWeight(r, n) = 0.5 + 0.5 · (n - r) / n` for the 0-based rank r of n ticked effects: 1st = 1, last ≈ 0.5 (a steep 1 → 1/n would let a far 1st-rank Legend beat cheap low-rank Commons, unlike NotMeter).
  - `typical(effect)` = the median per-node value of that effect over the boards given, so Crit +5 Common = 1 unit, Crit +10 Legend = 2.
  - Skill levels are 1 per level.
  - A path is chosen by `Σvalue / Σcost`.
- Consequences: Uniques (+1.5%, cost 4) score 1 unit for 4 points unless ranked high. That matches "per point". The constants are `RANK_FLOOR` (none for now) and the median rule; retuning is one function.

### ADR-3. Which characters the picker lists
- Chosen (the player): the character played in game (meter profile) plus every character opened on these Plan pages, remembered in localStorage `aion2-plan-chars` (at most `RECENT_MAX` 5, newest first, reusing `domain/players.ts` `pushRecent` / `cleanRecent`), plus a name + server search to add one.
- Consequences: nothing goes in the save file. Another PC starts with the in-game character only.

### ADR-4. Pools and the "this board" mode
- Chosen: `POOLS` are by board name. The site's board names are the Lords' names; the ids differ by class.
  - A name not listed in `POOLS` is a pool of its own.
  - The page passes every board of the shown pool (mode "pool") or only the shown board (mode "board").
- Consequences: board ids are never stored; presets key node marks by board name + row/col.

## Data model
- `Board` (`domain/armory.ts`) gains `nodes: BoardNode[]` and `unknown: number`. It is in-memory only (`CharacterSheet`), never saved. `profile-export.ts` and `DaevanionBoards.svelte` keep reading `stats` / `skills` / `open` / `total`.
- `AppData.daevanionPresets: DaevanionPreset[]` is the save file's preset list, so it is exported and imported with the save.
  - Migration: `normalize` sets `cleanPresets(raw.daevanionPresets)`; a missing or malformed value becomes `[]`; malformed entries are dropped.
  - No `SEED_VERSION` change.
- localStorage `aion2-plan-chars`: `Found[]`, the picker's characters (ADR-3).
- Test fixture `src/domain/daevanion.fixture.json`: the official answers of the 7 Templar boards (ids 21-27, server 2318) as read on 2026-12-30, trimmed to `nodeList` (the fields `parseBoard` reads) and `open*EffectList`.

## Features

### F1. Full board data from the site
**Interfaces**
```ts
// src/domain/armory.ts
export type NodeGrade = "Common" | "Rare" | "Legend" | "Unique" | "Start";
export const GRADE_COST: Record<NodeGrade, number> = { Start: 0, Common: 1, Rare: 2, Legend: 3, Unique: 4 };
export interface BoardNode {
  id: number; row: number; col: number;          // the site's 1-based grid position
  grade: NodeGrade; cost: number;
  kind: "start" | "stat" | "skill";              // type Start / Stat / SkillLevel
  effects: StatLine[];                           // every effectList[].desc, each split on ";" / newlines (defensive: the site sends one entry per line), through parseStatLine; empty lines dropped
  name: string; icon: string; open: boolean;
}
export interface Board { stats: StatLine[]; skills: StatLine[]; open: number; total: number; nodes?: BoardNode[]; unknown?: number } // optional: existing Board literals (compare.test.ts, demo) still type-check
export function parseNode(x: any): BoardNode | null;   // null for type "None", a missing row/col, or an unknown grade
```
- `parseBoard` sets `nodes` and `unknown`. `unknown` counts the non-"None" nodes `parseNode` refused.
- `open` and `total` keep counting from the raw list, as today (`total` includes the Start node: 89 on a small board while the profile's `totalNodeCount` says 88; nothing changes for existing callers).

**Errors & edge cases:**
- A Start node has grade "None" in the answer → grade `Start`, cost 0.
- An unknown grade or type → `parseNode` returns null and the node is counted in `unknown`; the page shows "N nodes the app doesn't know".
- `nodeList` is missing but the effect lists are there (older answers) → `nodes: []`; the optimizer page says the board has no layout.

**Tests** (EARS → test):
- WHEN a board answer is parsed SHALL return every node with row, col, grade, cost, type, effects, open → `src/domain/armory.test.ts` "parses every node with its cost and effects (fixture)". Checks: 89/89/89/117/153/153/153 nodes including Start, cost sums 134/134/134/168/232/232/232, Start at 8,8 cost 0, a two-line Rare effect.
- SHALL keep today's totals → `armory.test.ts` "board totals unchanged with nodes" (existing cases still pass, plus `stats`/`open` on the fixture).
- IF a node has an unknown grade THEN skipped and counted → `armory.test.ts` "unknown grade is skipped and counted".
- THE demo SHALL answer full boards → `src/infra/armory-demo.test.ts` "demo boards have a full layout" (a centre start and connected nodes on every demo board).

**Tasks**
- [x] **T1.1** Add the fixture (official answers trimmed to `nodeList` row/col/grade/type/effectList/open + the open effect lists; no `characterId`, names or icons), credited as © NCSOFT game data in `NOTICE.md` like the map images — files: `src/domain/daevanion.fixture.json`, `NOTICE.md` — proves: loaded with `readFileSync` by the T1.2 tests (committed with T1.2: no test of its own).
  How to get it: the workspace can't reach the site. Use the player's built-in browser on their profile page (`https://aion2.plaync.com/en-us/characters/2318/RntUuGAWZ9jooU3ekF0p0VnPbtCUIG6M_6TPVVf9jfs%3D?region=eu`); `fetch` the 7 boards in the page (same origin); save them as a JSON file into their Downloads (ask the player first: a download); then `device_stage_files` it into the workspace. If that's not possible, ask the player to save the 7 answers themselves.
- [x] **T1.2** `BoardNode`, `GRADE_COST`, `parseNode`, `parseBoard.nodes/unknown` — files: `src/domain/armory.ts`, `armory.test.ts` — proves: the three armory tests.
- [x] **T1.3** Demo boards with a layout: fix the demo's board name "Nezakan" → "Nezekan"; give "Demo Alt" two shared-pool boards (Nezekan, Zikel) and one single board (Ariel), each a small generated grid with every grade, a two-effect node and some open nodes — files: `src/infra/armory-demo.ts`, `armory-demo.test.ts` — proves: "demo boards have a full layout".

### F2. Optimizer engine
**Interfaces**
```ts
// src/domain/daevanion.ts (pure)
import type { BoardNode, StatLine } from "./armory.ts";
export const POOLS: string[][] = [["Nezekan", "Zikel", "Vaizel", "Triniel"], ["Ariel"], ["Azphel"], ["Marchutan"]];
export const poolOf = (board: string): string[] => POOLS.find((p) => p.includes(board)) ?? [board];
export const poolKey = (board: string): string => poolOf(board).join("+");
export interface OptBoard { name: string; nodes: BoardNode[] }
export interface NodeRef { board: string; row: number; col: number }
export interface Effect { key: string; name: string; count: number; total: number; pct: boolean; skill: boolean } // key = `${name}|${pct}` as addLines; count = glyphs with it; total = their sum
export const effectKey = (l: StatLine) => `${l.name}|${l.pct}`;
export function effectsOf(boards: OptBoard[]): Effect[];          // in first-seen order (board order, then row/col): the default priority order
export interface OptInput {
  boards: OptBoard[];             // the pool's boards, or one board
  points: number;                 // points still to spend
  order: string[];                // ticked effect keys, 1st = most weight
  mins: Record<string, number>;   // effect key → minimum glyph count (owned count); an effect with a minimum counts as ticked
  typical?: Map<string, number>;  // effect key → typical per-node value; the page passes typicalOf(ALL the class's boards), so a node's value is the same in pool and board mode
  require: NodeRef[]; avoid: NodeRef[];
  connect: boolean;               // true = any non-Avoid node may connect; false = only nodes with a ticked effect (+ Require)
}
export interface Step extends NodeRef { cost: number; n: number }   // n = 1-based click order within its board
export type Unmet = { kind: "min"; effect: string; have: number; want: number } | { kind: "require"; ref: NodeRef } | { kind: "avoid-require"; ref: NodeRef };
export interface OptResult {
  steps: Step[];                  // all boards, in the order the engine added them
  perBoard: Record<string, number>; // points per board name
  spent: number;
  added: StatLine[];              // effects of the steps added up (addLines)
  unmet: Unmet[];
}
export function rankWeight(rank: number, n: number): number;   // 0.5 + 0.5 * (n - rank) / n: 1st = 1, last ≈ 0.5 (flat enough that cheap low-rank nodes still win per point)
export function typicalOf(boards: OptBoard[]): Map<string, number>; // median per-node value per effect key
export function nodeValue(node: BoardNode, weights: Map<string, number>, typical: Map<string, number>): number;
export function optimize(input: OptInput): OptResult;
```
**Algorithm (in `optimize`):**
1. Per board, build the cell map from the nodes. The taken set = Start + open nodes.
2. Allowed = not Avoid, and (connect, or the node has a ticked effect or an effect with a minimum, or it is Required). Paths to a Require node may always cross any non-Avoid node (a Require is a must: with connect off, its connectors are the only unticked nodes taken).
3. Phases:
   - (a) each Require node: cheapest path from the taken set (Dijkstra over allowed nodes, node cost on entry), nearest first;
   - (b) each key of `mins` (in `order`'s order, then the rest): until met, the best value/cost path ending on a node with that effect;
   - (c) value: the best `Σvalue/Σcost` path over every board's reachable nodes with value > 0 that fits the points left.
   - Each taken path is appended from the taken side outward (click order).
4. Improvement: up to `SWAP_ROUNDS` (3).
   - Drop the leaf (a taken non-owned node whose removal keeps the rest connected) with the lowest value/cost, provided it is not Required and keeps the mins.
   - Refill with phase (c), the dropped node barred for that round.
   - Keep the change only if the total value rose.
   - Then renumber `n` by a BFS order from the taken set, so every step is next to an earlier one. `steps` are returned sorted by board, then `n`; the UI's numbers and "next step" (n = 1 on the shown board) use `n`.

**Errors & edge cases:**
- Points ≤ 0 or nothing ticked → no steps, `added` empty.
- A Require node that is Avoided → `avoid-require`, never taken.
- A Require node out of reach or over budget → `require` unmet; the rest still optimized.
- A min over the glyphs that exist → `min` unmet with `have`.
- A board with `nodes: []` → skipped.
- Every node already owned → no steps.

**Tests** (EARS → test, all in `src/domain/daevanion.test.ts`, on the fixture unless noted):
- SHALL only add orthogonal neighbours in click order → "never diagonal, always connected in click order" (every step has an orthogonal neighbour among Start/owned/earlier steps of its board).
- SHALL never exceed the points; owned free → "never over budget" (several budgets), "owned nodes are free".
- WHILE pool mode SHALL split and report per board → "splits the 4-board pool" (570 pts: perBoard sums to spent ≤ 570, more than one board used).
- WHILE this-board mode → "one board only uses that board".
- SHALL meet minimums (owned counting) and Require first → "minimums before value", "owned count for minimums", "Require reached".
- IF unreachable THEN report and still return a path → "unreachable Require reported", "minimum over what exists reported".
- SHALL never take Avoid → "Avoid never taken", "Avoid + Require reported".
- WHILE connect off only ticked effects; on any → "connect off = only ticked effects" (only Critical Hit ticked, Ariel nothing owned: no steps, like NotMeter), "connect on crosses other glyphs".
- Value model → "higher priority wins at equal cost" (synthetic 3×3 board), "cheap nodes per point beat far ones" (Ariel, 20 pts, all ticked, owned cleared: ≥ 15 nodes, like NotMeter's 18; run the model on the fixture before pinning numbers).
- Minimums on unticked effects → "a minimum on an unticked effect is met" (connect off).
- Require with connect off → "Require crosses unticked connectors".
- SHALL finish within 200 ms → "fast at 570 points" (4-board pool, everything ticked, every `open` cleared = worst case; asserts < 600 ms for CI headroom and logs the time; the 200 ms target is checked in the browser pane).

**Tasks**
- [x] **T2.1** `POOLS` / `poolOf` / `poolKey`, `effectKey`, `effectsOf`, `typicalOf`, `rankWeight`, `nodeValue` — files: `src/domain/daevanion.ts`, `daevanion.test.ts` — proves: "effects list from the fixture", "higher priority wins at equal cost".
- [x] **T2.2** `optimize` phases (a)-(c) with Dijkstra and click order — files: same — proves: connected, budget, owned, Avoid, connect, Require, minimums, split, cheap-per-point tests.
- [x] **T2.3** Improvement pass + BFS renumbering + timing — files: same — proves: "fast at 570 points"; all T2.2 tests still pass.

### F3. Daevanion presets
**Interfaces**
```ts
// src/domain/daevanion.ts
export type OptMode = "pool" | "board";
export interface DaevanionPreset {
  name: string; className: string;
  points: Record<string, number>;   // poolKey → points
  mode: OptMode; order: string[]; mins: Record<string, number>;
  require: NodeRef[]; avoid: NodeRef[]; connect: boolean;
}
export function cleanPresets(raw: unknown): DaevanionPreset[];                       // well-formed only
export function presetsFor(list: DaevanionPreset[], className: string): DaevanionPreset[]; // by name order
export function fitPreset(p: DaevanionPreset, boards: OptBoard[]): { preset: DaevanionPreset; dropped: number }; // marks on missing nodes removed
// src/domain/types.ts: AppData.daevanionPresets: DaevanionPreset[]
// src/app/daevanion.ts
export function savePreset(data: AppData, p: DaevanionPreset): void;   // replaces same name + class (any case)
export function deletePreset(data: AppData, className: string, name: string): void;
export function renamePreset(data: AppData, className: string, from: string, to: string): boolean; // false if `to` taken
```
**Errors & edge cases:**
- An empty name → refused by the page (Save disabled).
- A rename onto an existing name → false; the page says the name is taken.
- Presets of another class → not listed.
- Effects in a preset that the class's boards don't have → kept in `order`, ignored by the engine.

**Tests:**
- WHEN saved SHALL store everything → `daevanion.test.ts` "preset round trip through cleanPresets".
- WHEN a class is shown only its presets → "presetsFor filters by class".
- IF a node is gone THEN dropped → "fitPreset drops marks on missing nodes".
- Old saves → `src/domain/save-file.test.ts` "old save gets empty Daevanion presets", "malformed presets dropped".
- App → `src/app/daevanion.test.ts` "save replaces same name", "rename refuses a taken name", "delete".

**Tasks**
- [x] **T3.1** Types + `cleanPresets` / `presetsFor` / `fitPreset` — files: `src/domain/daevanion.ts`, `daevanion.test.ts` — proves: the three domain tests.
- [x] **T3.2** `AppData.daevanionPresets` + `normalize` + default data — files: `src/domain/types.ts`, `src/domain/save-file.ts`, `save-file.test.ts` — proves: the two save-file tests.
- [x] **T3.3** `app/daevanion.ts` save / delete / rename — files: `src/app/daevanion.ts`, `src/app/daevanion.test.ts` — proves: the app tests.

### F4. Plan › Daevanion optimizer page
**Interfaces**
```ts
// src/ui/state.svelte.ts: Tab += "daevanion" | "gearopt"; TABS gets both; GROUPS "Plan" = ["plan", "daevanion", "gearopt"]
// src/ui/parts/CharacterPicker.svelte (shared with F5)
//   props: { onopen: (c: Found) => void; current: Found | null }
//   lists: the meter profile's character (found with searchPlayers + pickFound) and localStorage "aion2-plan-chars" (pushRecent / cleanRecent);
//   a name input + server NativeSelect (servers.ts serversIn(region)) → searchPlayers → pickFound; each open is pushed to the list.
// src/ui/parts/DaevanionGrid.svelte
//   props: { board: OptBoard; steps: Step[]; marks: { require: NodeRef[]; avoid: NodeRef[] }; mode: "require" | "avoid" | "clear"; onmark: (r: NodeRef) => void }
// src/ui/parts/EffectList.svelte
//   props: { effects: Effect[]; order: string[]; mins: Record<string, number>; onorder: (o: string[]) => void; onmins: (m: Record<string, number>) => void }
// src/ui/parts/sheet.svelte.ts: load(opts = { gear: true }); the Daevanion page calls load({ gear: false }) = profile + boards, no equipment or piece requests
// src/ui/pages/Daevanion.svelte: page state in memory (points per poolKey, mode, order, mins, require, avoid, connect, board shown, preset name),
//   optimize() in a $derived over the sheet's boards of the shown pool.
```
**Layout:**
- Head: character picker, board tabs ("Nezekan 25 / 134 P", where 134 = the board's cost sum), Presets (NativeSelect + Save as / Rename / Delete).
- Left: points (shared pool "Total points" with an "All 4 boards" / "This board" ToggleGroup, max = the pool's cost sum minus owned; single boards "Points left") and `EffectList` (UnderlineTabs All / Priorities / Required), then the connect Checkbox.
- Centre: `DaevanionGrid` (a CSS grid of `max(row/col)` cells; a hole is an empty cell; the border colour by grade: grey / green / blue / orange; the site's node icon; owned = full colour + tick; suggested = numbered; the next step = highlighted; Require / Avoid marks shown); a Require / Avoid / Clear ToggleGroup.
- Right: results (spent / points, points per board as bar rows, added effects as a StatList, unmet as warnings).
- Default `order` = `effectsOf(...)` all ticked; `mins` empty; connect off (NotMeter's default).
- The page reads `sheet.boards` for the profile's board list; boards still loading show "Reading boards n/N" (N = the profile's board count).
- `typical` = `typicalOf` over every board of the class read so far, passed to `optimize`.

**Errors & edge cases:**
- No character known → the picker only, "Pick a character".
- Profile error → the message + "Try again" (a new sheet).
- A board failed → that tab says so, with "Try again".
- Another character opened → the old sheet is `dispose()`d; the presets list follows the new class.
- The meter changes character → the picker updates and the page doesn't switch by itself once the player picked one (like Players' `touched`).

**Tests:**
- Browser pane (`web-ui`): Plan › Daevanion optimizer opens Demo Alt; editing points / reordering / unticking changes the numbered steps; a Require mark adds a node, an Avoid removes it; Save as preset → reload page → load preset restores it; "This board" vs "All 4 boards" changes the per-board points; no console errors.
- `npm run check`; `design.test.ts` (no old classes) passes.

**Tasks**
- [x] **T4.1** Tabs + sidebar entries + page switch + icons (empty pages) — files: `src/ui/state.svelte.ts` (`Tab`, `TABS`, `GROUPS`), `src/ui/format.ts` (`PAGE: Record<Tab, …>`), `src/ui/icons.ts` (`ICON`), `src/ui/App.svelte` (page switch; `badge()` returns "" for both, not the cadence count), `src/ui/parts/Palette.svelte` if it lists pages — proves: `npx tsc --noEmit` + `npm run check`, browser check that both entries appear under Plan with no "0/0" badge and open from the palette.
- [x] **T4.2** `CharacterPicker.svelte` + localStorage list, and `CharacterSheet.load({ gear })` — files: `src/ui/parts/CharacterPicker.svelte`, `src/ui/parts/sheet.svelte.ts` — proves: browser check (Demo Alt from the meter demo, a typed name added to the list).
- [x] **T4.3** `DaevanionGrid.svelte` + `EffectList.svelte` — files: `src/ui/parts/…` — proves: browser check on Demo Alt boards.
- [x] **T4.4** `Daevanion.svelte` wiring (inputs, results, marks, presets through `app/daevanion.ts`) — files: `src/ui/pages/Daevanion.svelte` — proves: the browser checks above, `npm run check`.

### F5. Plan › Gear optimizer page
**Interfaces**
```ts
// src/ui/parts/keep.ts (moved out of Players.svelte so both pages share it)
export function keepFor(c: Found | null, me: { name: string; serverId: number } | null): { lines: (p: { slotName: string; name: string }) => string[]; toggle: (p: { slotName: string; name: string }, line: string) => void } | undefined;
// src/ui/pages/GearOptimizer.svelte: CharacterPicker → CharacterSheet → UnderlineTabs Gear (GearTab {sheet}) / Upgrades (UpgradeCards …, keep={keepFor(open, me)})
```
**Errors & edge cases:**
- The profile is loading or failed → the same states as Players: "Reading the profile…" / error + "Try again".
- Not your character → no Keep (as Players).

**Tests:**
- Browser pane: Plan › Gear optimizer shows Demo Alt's gear cards and the Upgrades queue with Keep; Players still shows Gear and Upgrades with Keep working.
- `npm run check`.

**Tasks**
- [x] **T5.1** Move `keepFor` to `ui/parts/keep.ts`, Players uses it — files: `src/ui/parts/keep.ts`, `src/ui/pages/Players.svelte` — proves: browser check that Keep still works on Players.
- [x] **T5.2** `GearOptimizer.svelte` — files: `src/ui/pages/GearOptimizer.svelte`, `App.svelte` — proves: browser check above.

## Risks
- **The path quality looks wrong to the player** → constants in `rankWeight` / `nodeValue`, fixture tests for the agreed cases, a tuning round with the player after T2.3 (the plan's open question).
- **The site changes the node fields** → `parseNode` refuses what it doesn't know (`unknown`), and the page says so.
- **Recomputing on every keystroke is slow** → the engine is ≤ 200 ms by test. The page debounces point input by 150 ms.
- **The site's icons hot-link** → the app already shows CDN icons for skills and items. Same host.
- **Two pages with the same picker drift apart** → one `CharacterPicker` component.

## Build changes
- 2026-12-30, F4/F5 UI checks: the app's browser pane runs on the player's PC and can't open the workspace's `npm run dev`, so the UI checks run in headless Chrome in the workspace (Chrome DevTools Protocol script, screenshots), on the same `npm run dev` page; nothing in the app changes.

- 2026-12-30, T4.4: the effects order is kept per pool on the page (`orders[poolKey]`), since Ariel / Azphel / Marchutan have other effects than the shared pool; a preset's flat `order` is every pool's order joined, and loading splits it back by each pool's effects. Grade colours became tokens in `app.css` (`--grade-*`), as `design.test.ts` asks.
- 2026-12-30, review: `DaevanionPreset.order` / `mins` are per pool (`Record<poolKey, …>`, not a flat list: the pools share effects, so one flat order merged their orders and minimums leaked to other pools); `optimize` ignores Require / Avoid marks on boards it isn't given; the page resets its setup when another character opens, shows boards that failed with Try again, disables preset loading while boards are read, applies typed points after 150 ms; the picker's automatic search no longer overrides a pick made meanwhile.

## Plan changes
Review (2026-12-30), design only: effects keyed by name + %; a minimum counts as ticked; Require may cross unticked connectors; flatter rank weights; worst-case timing test with CI headroom; boards-only sheet load; T4.1 file list completed; demo board name fixed.

With the player's yes in the design round (2026-12-30):
- The picker lists the in-game character + characters opened on these pages (this PC) + a search (F4/F5, open question closed).
- Board levels need nothing to unlock: ignored (open question closed).
- Default: every effect ticked in board order.

## Open questions
- The fixture's exact node counts (89 incl. Start vs the profile's 88) and whether any effect has a thousands separator ("+1,000" would parse as 1): check when T1.1 lands, before T1.2 pins numbers.
- The weights' tuning on real cases (after T2.3, before T4.4): T2.2/T2.3 constants.
