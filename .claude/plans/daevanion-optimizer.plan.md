# Daevanion optimizer and Gear optimizer (Plan section)

Status: designed · Type: feature · Planned: 2026-12-30 · Design: daevanion-optimizer.design.md

## Problem
The player wants a Daevanion optimizer like NotMeter's: pick the stats and skills you want, in order, set minimums and Require/Avoid nodes,
type your points, and see the best path to open on each board (split across the boards of a shared pool), with named presets.
While at it, a "Gear optimizer" page in the same sidebar section showing your gear with BiS and the Upgrades plans, so the optimizations live together.

## Analysis
- **Today:**
  - `src/domain/armory.ts:79-99` `daevanionUrl` / `parseBoard`: the site's `/api/character/daevanion/detail` is already read per board, but `parseBoard` keeps only the open totals (`openStatEffectList`, `openSkillEffectList`, open/total counts) and drops `nodeList`.
  - `src/ui/parts/sheet.svelte.ts:29,77` `CharacterSheet.boards` loads every board of an opened character (`infra/armory.ts` `boardOf`); `src/ui/parts/DaevanionBoards.svelte` shows the totals. `armory-demo.ts` answers boards 11/12 in the browser.
  - The profile's `daevanion.boardList` (`parseInfo`, `armory.ts:73`) gives the board ids and names (Templar: 21 Nezekan, 22 Zikel, 23 Vaizel, 24 Triniel, 25 Ariel, 26 Azphel, 27 Marchutan).
  - Sidebar groups: `src/ui/state.svelte.ts:14` `GROUPS`, "Plan" = `["plan"]` (the session Planner). Page switch: `src/ui/App.svelte:275`.
  - Gear with BiS = `parts/GearTab.svelte` + `GearCard.svelte`; upgrade plans = `parts/UpgradeCards.svelte` (`sheet.upgrades`, `domain/upgrades.ts`); both on `pages/Players.svelte` over a `CharacterSheet`.
- **What the site sends per node** (read 2026-12-30 from the player's Templar, server 2318, all 7 boards): `nodeId`, `row`, `col` (1-based; boards 21-23 use rows/cols 3-13, 24 uses 2-14, 25-27 use 1-15; `type: "None"` = a hole), `grade` Common / Rare / Legend / Unique (+ "None" for Start), `type` Start / Stat / SkillLevel, `effectList[].desc` (one or two lines, e.g. "PvE Attack +3;PvE Defense +30", "Judgment +1"), `name`, `icon`, `open` 0/1. Start is at row 8 col 8 on every board. Node counts 88 / 88 / 88 / 116 / 152 / 152 / 152. The sum of costs (Common 1, Rare 2, Legend 3, Unique 4) of a board = NotMeter's board max (Nezekan 62·1+10·2+12·3+4·4 = 134; Triniel 168; Ariel/Azphel/Marchutan 232; the 4-board pool 570).
- **NotMeter's behaviour** (tried on the player's PC, 2026-12-30):
  - Points = "the number before the / next to the crystal" = points still to spend (example 36/120 → 36); owned glyphs are already paid and the path grows from them.
  - Nezekan + Zikel + Vaizel + Triniel share one "Total points" (max 570) with "All 4 boards" (split by the optimizer) / "This board"; Ariel, Azphel, Marchutan each have "Points left" (max 232).
  - Stats: "All" (tick), "Priorities" (the ticked ones in order, ↑/↓, "Stats higher on the list carry more weight"), "Required glyphs" (per effect a minimum count of glyphs, ×N = how many exist; "Owned glyphs count too").
  - Board modes Require / Avoid / Owned / Reset on nodes.
  - "Allow glyphs needed to connect the path": off = only glyphs with a ticked effect (and owned ones) may be on the path, the others are dimmed (with only Critical Hit ticked on Ariel the path stayed empty); on = any glyph may be taken as a connector.
  - With all stats ticked and 20 points on Ariel it took 18 cheap Common glyphs near the start rather than the far Critical Hit (Legend) glyphs: value is weighed per point spent, not strictly by rank.
  - Results: per board points, summed stats. Numbered next steps on the grid.
- **Gap:** the node layout is read and thrown away; there is no optimizer, no presets, and no Plan pages for Daevanion or gear.
- **Constraints:**
  - Data only from the official site through `armory_get` (no NotMeter data or code, no bundled board tables except a test fixture of the official answer).
  - Layers: the optimizer is pure `domain` code with `npm test`; presets through `app`; pages in `ui`.
  - No new dependency: the path search is our own code.
  - ToS: nothing touches the game; the in-game guide overlay is deferred.
  - `design.test.ts` rules: no old shared CSS classes; pages from `src/lib/components/ui/*` and `app/*`.
- **Decisions:**
  - Both new pages go in the sidebar's "Plan" group, next to the session Planner: "Daevanion optimizer" and "Gear optimizer".
  - The Players page keeps its Gear (BiS) and Upgrades tabs too ("Keep both").
  - Character: opens on the character played in game; a picker of your own characters, or type any name/server.
  - Scoring and inputs "like NotMeter": ordered priorities (higher = more weight, weighed per point spent), Required minimums per effect, Require/Avoid nodes, the connect checkbox as NotMeter does it (see above; the player first agreed to an Avoid-based reading, NotMeter turned out to mean connectors), points = points still to spend.
  - The priority algorithm is our own (NotMeter's can't be seen); tuned with the player on their real boards.
  - Owned = the nodes the official profile says are open (no manual Owned mode).
  - Presets: named, saved locally, per class (a Templar preset shows for every Templar). No share code / QR (rejected). No auto-save of the last setup (rejected: presets instead).
  - In-game guide overlay: later.
  - (Design round) Picker = the in-game character + characters opened on these pages (this PC) + a name/server search; board levels need nothing to unlock (ignored); default = every effect ticked in board order.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Full board data from the site** (S) — parse every node of a board (position, grade → cost, type, effects as stat lines, open), keep it in the sheet next to the totals.
  - Acceptance (EARS):
    - WHEN a board answer is parsed THE app SHALL return every node whose type isn't "None" with row, col, grade, cost (Common 1, Rare 2, Legend 3, Unique 4, Start 0), type, effects (parsed like `parseStatLine`, several per node) and open.
    - THE parsed board SHALL keep today's totals (`stats`, `skills`, `open`, `total`) unchanged for `DaevanionBoards.svelte` and `profile-export.ts`.
    - IF a node has an unknown grade THEN THE parser SHALL skip it from the optimizer (not guess a cost) and the board SHALL say so (`unknown` count).
    - THE browser demo (`armory-demo.ts`) SHALL answer full boards for "Demo Alt" so the pages work in `npm run dev`.
  - Where: `src/domain/armory.ts` (`parseBoard` / a `BoardNode` type), `src/infra/armory-demo.ts`, a fixture of the 2026-12-30 official answer (7 Templar boards) under `src/domain/` for tests.
  - Tests: `armory.test.ts` "parses every node with its cost and effects" (on the fixture: 88/88/88/116/152/152/152 nodes, board cost sums 134/134/134/168/232/232/232, start at 8,8); `armory-demo.test.ts` full boards.
  - Depends on: none.

- [ ] **F2. Optimizer engine** (L) — given the boards of a pool, the owned nodes, points to spend, ticked effects in priority order, minimums, Require/Avoid and the connect flag, return the nodes to open per board in click order and the stats they add.
  - Acceptance (EARS):
    - THE path SHALL only add nodes orthogonally next to the start, an owned node or a node already on the path (never diagonally), in that order (each step clickable when reached).
    - THE added nodes' cost SHALL never exceed the points given; owned nodes cost nothing.
    - WHILE the mode is "all boards of the pool" THE engine SHALL split the points across the pool's boards (Nezekan + Zikel + Vaizel + Triniel; Ariel, Azphel, Marchutan alone) and report the points per board; WHILE "this board" only that board.
    - THE engine SHALL first meet every Required minimum (owned glyphs counting) and every Require node, then spend the rest on value, where a higher priority weighs more and value is weighed per point spent.
    - IF a minimum or a Require node can't be reached with the points THEN THE engine SHALL say which one and still return the best path for the rest.
    - THE engine SHALL never take an Avoid node.
    - WHILE the connect flag is off THE engine SHALL only take nodes with a ticked effect; WHILE on, any non-Avoid node may be taken as a connector.
    - THE engine SHALL finish within 200 ms for the 4-board pool at 570 points on the fixture (no UI freeze).
  - Where: `src/domain/daevanion.ts` (new, pure), `src/domain/daevanion.test.ts`.
  - Tests: `daevanion.test.ts`: "never diagonal, always connected in click order", "never over budget", "owned nodes are free and count for minimums", "minimums before value", "Require reached or reported", "Avoid never taken", "connect off = only ticked effects", "splits the 4-board pool", "higher priority wins at equal cost", "cheap nodes per point beat far ones" (the Ariel 20-point case), "under 200 ms at 570 points".
  - Depends on: F1.

- [ ] **F3. Daevanion presets** (S) — save, load, rename, delete named setups per class.
  - Acceptance (EARS):
    - WHEN the player saves a preset THE app SHALL store its name, class, points per pool, mode, ticked effects in order, minimums, Require/Avoid nodes (by board name and row/col) and the connect flag in the save file.
    - WHEN a character of a class is shown THE page SHALL list only that class's presets.
    - WHEN a preset is loaded THE page SHALL apply all of it; the points stay editable.
    - IF a preset's node no longer exists on the board THEN THE app SHALL drop that mark when loading and keep the rest.
    - THE save file SHALL load old saves without presets (`normalize` gives an empty list) and drop malformed entries.
  - Where: `src/domain/types.ts` (`AppData.daevanionPresets`), `src/domain/save-file.ts` (`normalize`), `src/domain/daevanion.ts` (clean/apply), `src/app/daevanion.ts`.
  - Tests: `daevanion.test.ts` "preset round trip", "unknown node marks dropped"; `save-file.test.ts` "old save gets empty presets", "malformed presets dropped".
  - Depends on: F2.

- [ ] **F4. Plan › Daevanion optimizer page** (L) — the page in the "Plan" sidebar group.
  - Acceptance (EARS):
    - WHEN the page opens THE app SHALL show the character played in game (meter profile) if any; a picker SHALL list your own characters and allow typing any name and server; the boards are read through `CharacterSheet` (official profile).
    - THE page SHALL show the board tabs with points per board, the points inputs (shared pool "Total points" + "All 4 boards" / "This board"; Ariel, Azphel, Marchutan "Points left"), the effects list (All / Priorities with ↑/↓ / Required minimums) built from the class's boards, effects and skills alike, the connect checkbox, Require / Avoid / clear on nodes, and Presets.
    - THE board SHALL be drawn on its grid with holes, grade colours (grey, green, blue, orange), owned nodes marked, the suggested nodes numbered in click order and the next step highlighted.
    - WHEN any input changes THE result SHALL update (results panel: points per board, stats and skill levels added, unmet minimums / Require nodes).
    - IF the profile or a board can't be read THEN THE page SHALL say so with "Try again"; IF no character is known THEN it SHALL ask for one.
    - THE page SHALL work in `npm run dev` on "Demo Alt".
  - Where: `src/ui/state.svelte.ts` (`TABS`, `GROUPS` "Plan"), `src/ui/App.svelte` (page switch, icon), `src/ui/pages/Daevanion.svelte` (new) + parts, reusing `parts/sheet.svelte.ts`, `domain/players.ts` helpers, `src/lib/components/ui/*`, `app/Panel`, `UnderlineTabs`.
  - Tests: browser pane with `web-ui`: Demo Alt opens, changing points / priorities changes the numbered path, a preset saves and reloads, Avoid removes a node from the path; `npm run check`.
  - Depends on: F1, F2, F3.

- [ ] **F5. Plan › Gear optimizer page** (M) — the same character picker; the character's gear with BiS (the Gear tab's cards) and the Upgrades queue, on one page in "Plan".
  - Acceptance (EARS):
    - WHEN the page opens THE app SHALL show the character played in game, else the picker (shared with F4).
    - THE page SHALL show the Gear cards with BiS and the Upgrades cards exactly as Players shows them (same components, same sheet), including Keep on your own characters.
    - THE Players page SHALL keep its Gear and Upgrades tabs unchanged.
    - IF the profile can't be read THEN THE page SHALL say so with "Try again".
  - Where: `src/ui/pages/GearOptimizer.svelte` (new), the picker as a shared part, `state.svelte.ts`, `App.svelte`.
  - Tests: browser pane with `web-ui`: Demo Alt shows gear cards and the Upgrades queue; Players still has both tabs; `npm run check`.
  - Depends on: none (the picker shared with F4: build it in whichever comes first).

## Deferred
Not in this round.

- **D1. In-game guide overlay** — a transparent click-through always-on-top window over the game's board, aligned by drag / scale / opacity, showing the next nodes (NotMeter's "Show in game", guide styles) · Why later: the player wants the optimizer working first · Revisit when: F4 is in use.
- **D2. Auto fit of the overlay** — NotMeter aligns the guide by itself · Why later: needs reading the screen, out of the app's rules unless done by hand · Revisit when: D1 exists, only if a ToS-safe way is found.

## Open questions
- The weights per priority rank and how different stats compare (Critical Hit +5 vs HP +100) — design proposes, tuned with the player on the fixture's Ariel / Nezekan cases.
