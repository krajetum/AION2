# Duties, commands and the Kina cap ticked by the game: design

Status: built · Plan: auto-missions.plan.md · Designed: 2026-12-02

## Overview
A new meter module `missions.rs` reads the duty board (`1c 8d`), accepts (`11 8d`), redeems (`0f 8d` with the `84 56` counter and
the currencies' changes of the same burst), merchant purchases (`03 8c`) and the game's own daily mob-Kina counter (`a6 ff`), each
tagged with the character played (`latest(profile)`, cleared on entering the world). The domain works out targets (pure); a new
`app/missions.ts` applies them as undoable progress and returns the tasks it ticked, which `main.ts` announces like the other auto ticks.

```mermaid
flowchart LR
  F[frames: 1c 8d, 11 8d, 0f 8d, 84 56, 1b 56, 03 8c, a6 ff, 11 56] --> M[missions.rs + currencies values]
  M --> S[snapshot.missions (owner = profile)]
  S --> AM[app/missions.ts takeMissions]
  AM --> D[domain/missions.ts: dutyStep, purchaseSteps, takeRedeems, kinaFarmed]
  AM --> P[app/progress.ts trackProgress / stepCount / setDone]
  AM --> R[ticked tasks] --> N[main.ts autoTrack notify: channel auto, Ctrl+Z, celebration]
  D --> UI[TaskRow.svelte: Kina bar, duty rewards fold]
```

## Decisions
### ADR-1. Duty count: the game's "redeemed today", stepped from a mark
- Chosen: the board's `redeemed` for its cycle (the one ending at its `refreshMs`); `AppData.missionMarks[name] = { refreshMs,
  redeemed }` = the last count applied; only a higher count steps the task by the difference (so an undo or a "−" stays; a resend
  changes nothing). A board whose `refreshMs` is not in (now, now + 25 h] (tolerance, never `===`) is ignored.
- Why: the game's own number (restarts, the app off while redeeming: opening the board catches up); the board refreshes at
  08:00 UTC (recorded) while `config.ts`'s daily reset is a TO VERIFY placeholder.

### ADR-2. Redeem rewards
- Chosen: currencies = after − before from `currencies.rs`'s values in the burst (`REDEEM_BURST_MS` 1 s around the `0f 8d`; e.g. the
  fixed +2,500 AP); items = the instance's reward list (`11 8d` / `1c 8d`: code, amount) for each listed code whose stack changed in
  the burst (scanned with that list as the known codes: no free byte scan). The meter exposes a redeem only once its burst is over.
- Why: no false stacks from scanning any code; item amounts are the game's own.

### ADR-3. Duty or command: `84 56` 400100300 / 400100400 in the burst, else the accept's scroll code (0 = duty), else unknown.

### ADR-4. Commands: by goods id (`03 8c`): Abyss 0x0e4e69bd/be/bf/c0 = Grey/Green/Blue/Gold (order of the scroll codes
  5323**3**…5323**6**, to confirm in game), non-Abyss 0x0de399fd. Limits (the player): 5 per rarity a week; non-Abyss 12 a week.

### ADR-5. Kina cap: the game's `a6 ff` counter
- `a6 ff <u64 kina> <u64 ms>`: rose with every field kill's bound Kina (8,473 → 8,776 = +303 like the bag, 12:32), 145 at the day's
  first kills (12:16), none in the Abyss recording (12:56): the game's daily mob-Kina toward the 1M cap. Chosen over adding up gains:
  right after restarts and mid-game starts, no map rules. Valid while its time is after the board's last refresh (else 0).

### ADR-6. Ticked by the game: `takeMissions` returns the tasks it ticked; `main.ts` announces them with `autoTrack`'s code (channel
  `auto`, quiet hours, "Ctrl+Z to undo", list finished); the Kina cap adds the toast "Kina cap reached". Nothing from the demo meter.

## Data model
- Seed v5: `weekly-30` goals Grey 5 / Green 5 / Blue 5 / Gold 5, `weekly-31` goal 12 (only where `goals` is undefined; `patchTasks`
  returns early only from v5). Tasks by seed id: `daily-1` duty, `daily-2` Kina, `weekly-30` / `weekly-31` commands (deleted or no goals → nothing).
- `AppData.dutyRewards: Record<string, DutyWeek[]>` (name, as `wallets`) `{ weekMs, duties, commands, gains: Record<string, number> }`,
  ≤ `KEEP_WEEKS` 5; `AppData.missionMarks: Record<string, { refreshMs: number; redeemed: number; redeemMs: number; buyMs: number; kina?: { amount: number; atMs: number } }>`.
  `cleanDutyRewards`, `cleanMissionMarks` in `domain/missions.ts`; `defaultData` `{}`; `normalize` cleans both.

## Features

### F1. Duties redeemed tick the daily task
```rust
// missions.rs (companion code, fed by tap.rs from the main frames only, not tap::embedded)
pub struct Board { pub owner: Option<String>, pub accepted: u32, pub redeemed: u32, pub refresh_ms: i64, pub at_ms: i64 }
pub struct Missions { pub board: Option<Board>, pub redeems: Vec<Redeem>, pub purchases: Vec<Purchase>, pub kina: Option<KinaCount> }
pub fn observe(frame: &[u8], now_ms: i64); pub fn latest(profile: Option<&str>, now_ms: i64) -> Option<Missions>;
```
```ts
// domain/missions.ts (types also in domain/meter.ts MeterUpdate.missions)
export function boardCount(b: MeterBoard | undefined, now: number): { refreshMs: number; redeemed: number } | null;
export function dutyStep(mark: MissionMark | undefined, b: { refreshMs: number; redeemed: number }): number; // how many to add (≥ 0)
// app/missions.ts
export function takeMissions(data: AppData, m: MeterMissions | null | undefined, charId: string | undefined, now: number): Task[];
```
EARS → tests: redeemed in game → task counted (`missions.test.ts` "a higher board count steps the duty task"); follows the game,
no double count ("the same board again changes nothing", "undo stays"); old cycle ignored ("a board past its refresh is ignored");
meter off → nothing ("no board, no change"); character switch ("a board of another character is not taken"); cargo "the board's
counts and refresh" (12:13 frames), "a board before entering the world is dropped".
- [x] **T1.1** `missions.rs` board + owner + tap + engine snapshot; types in `domain/meter.ts` — cargo test
- [x] **T1.2** `domain/missions.ts` `boardCount`, `dutyStep`, cleaners; types/defaults/normalize — npm test
- [x] **T1.3** `app/missions.ts` `takeMissions` (duty) + `main.ts` call + notify via autoTrack's code — npm test

### F2. Duty rewards per week
```rust
pub struct Redeem { pub owner: Option<String>, pub kind: String, pub instance: u32, pub at_ms: i64, pub gains: Vec<(u32, u64)> }
```
```ts
export function takeRedeems(weeks: DutyWeek[], redeems: MeterRedeem[], sinceMs: number, weekMs: (t: number) => number): { weeks: DutyWeek[]; lastMs: number };
export function itemName(code: number): string; // CURRENCIES, else "Item #code"
```
EARS → tests: each redeem's gains summed into its week once ("rewards summed per week, each redeem once"), 5 weeks kept ("older
weeks dropped"); cargo "a redeem's currency gains and listed items; kind from 84 56" (12:17 and 12:33 frames), "exposed after its burst".
UI: TaskRow on `daily-1`: `Fold` "Rewards this week" (items, duties / commands), the 4 weeks before.
- [x] **T2.1** `missions.rs` accepts (reward lists), redeem burst, kind — cargo · [x] **T2.2** `takeRedeems` in `takeMissions` — npm
- [x] **T2.3** TaskRow fold — browser check (demo meter adds a redeem in `infra/meter.ts` demo, labelled)

### F3. Commands bought
```rust
pub struct Purchase { pub owner: Option<String>, pub merchant: u32, pub goods: u32, pub count: u32, pub at_ms: i64 }
```
```ts
export const COMMAND_GOODS: Record<number, { task: string; goal: number }>;
export function purchaseSteps(purchases: MeterPurchase[], sinceMs: number): { task: string; goal: number; n: number; atMs: number }[];
```
EARS → tests: a command bought → its goal steps by the count ("a command purchase steps its goal"); other goods ignored; cargo
"a merchant purchase of 1 and of 4 lines" (12:31, 12:54 frames).
- [x] **T3.1** `missions.rs` purchases — cargo · [x] **T3.2** seed v5 + `purchaseSteps` in `takeMissions` — npm (incl. "v4 save gets the goals")

### F4. Open-world Kina bar
```rust
pub struct KinaCount { pub owner: Option<String>, pub amount: u64, pub at_ms: i64 } // a6 ff
```
```ts
export const KINA_CAP = 1_000_000;
export function kinaToday(mark: MissionMark | undefined, refreshMs: number | undefined, now: number): number; // 0 when older than the last refresh
```
EARS → tests: the bar shows the game's count ("kina count from the counter, 0 after the refresh"); at 1M a toast and the task ticked
once a day ("the cap ticks the task once"); cargo "a6 ff count" (12:32 frames).
UI: TaskRow on `daily-2`: `Progress` + "8,776 / 1,000,000".
- [x] **T4.1** `missions.rs` a6 ff — cargo · [x] **T4.2** `kinaToday` + cap tick in `takeMissions` — npm · [x] **T4.3** TaskRow bar — browser check

## Risks
- Rarity order guessed → one table line; said in the beta notes.
- Refresh vs app reset differ → each uses the game's refresh.
- A patch renumbers opcodes → the cargo tests on recorded frames fail.

## Plan changes
- 2026-12-02: the Abyss commands recording (12:54) and the limits (5 per rarity, non-Abyss 12) added; F4 uses the game's `a6 ff`
  counter instead of adding up gains (no map rules needed: the game counts only what goes toward the cap); EARS for F2-F4 added.

## Open questions
- The Abyss goods' rarity order (to confirm in game).

# Part 2: season missions (F5a-d) and weekly priorities (F7)

## Overview (part 2)
The meter keeps the character's season mission counters (`83 56` at login, `84 56` live, `86 56` a redeem) with each one's game time
and sends them in the snapshot. A bundled data file names each counter id (card, steps: target, trophies, coins, AP) for Season 1.
The app keeps the counters per character name; pure domain code turns them into cards and totals; the Season page is rebuilt on
them, and Home / the sidebar / the Wiki / the trophies move to it. The old hand-ticked lists and the weekly "Season Quests" tasks go.
F7 shows the planner's priority as Must / Recommended / Optional, also per goal.

```mermaid
flowchart LR
  F[83 56 login table, 84 56 counters, 86 56 redeem] --> M[missions.rs season counters + id, value, steps, ms]
  M --> S[snapshot.missions.season]
  S --> A[app/season.ts takeSeasonMissions, not from the demo]
  J[src/assets/season-missions.json] --> D[domain/season.ts cards, totals]
  A --> SV[AppData.seasonMissions by name]
  SV --> D --> UI[Season page, Home KPI, sidebar badge, Wiki, trophies]
```

## Decisions (part 2)
### ADR-7. Steps done: the game's number first
- The table's byte = steps redeemed (every card seen; the three Nightmare weeklies show 1 after their redeem at the 15:33 login).
- Chosen: a value from `83 56` / `84 56` always overwrites; an `86 56` adds 1 to that id's steps only when no counter for it came after
  the redeem (else the game's own number stands); the app clamps steps to the card's step count. No double count if the game later
  resends the counter with the new steps.
- Consequences: a redeem made while the companion was closed shows at the next login (the table has it).

### ADR-8. Ids named by an explicit table, 9 digits
- Ids are the full 9-digit numbers (`24 T C NN 00`, e.g. 241210800) in the meter, the data file and the save's keys. Weekly cards
  are shown green (featured) first, so window order ≠ id order (Arena: Steady Efforts 241210800 shown second): every card lists its
  id. Ids seen moving or told apart by value are `confirmed: true`; the rest ship in window order, `confirmed: false` ("to confirm"
  on the card), fixed in the data file when they move.
- Ids kept: `24 T C NN 00` with T 0-4, C 1-2 (an id in 240-249 million not matching is dropped) and 220,000,100 (this week's trophies).
- Time missions count minutes (Peering 3,329 = 55 h 29 m, shown 55/60): `unit: "minutes"`, targets stored in minutes (Hometown 60).

### ADR-9. Weekly counters across the reset: a time per counter
- Each counter keeps its game time (`84 56` / `83 56` carry `ms u64`). A weekly card whose counter time is before the last weekly
  boundary (`lastBoundary("weekly")`, config.ts; compared with `<`, never `===`) counts as value 0, steps 0. Season cards as kept.

### ADR-10. The data file belongs to one season
- `season-missions.json` has `season` ("Season 1") and `end` (= `SEASON.end` in config.ts, TO VERIFY). Past `end` (or a name that
  differs from `SEASON.name`) the cards show by position and stay out of the totals until a new file ships.
- Step values as the window shows them; where the sheet's exact card total differs (the "K" rounding), the file lists it in
  `exactTotals` and the totals use it for "whole"; done / left use the steps (shown "≈" when the card has an exact total).

### ADR-11. Priorities = the planner's field (the player)
- `Task.priority` 3 / 2 / 1 shown as Must / Recommended / Optional (`format.ts` `PRIO` renamed to those words: the Planner too);
  `Goal.priority?` per goal. A badge only where set (task or goal), in daily, weekly and monthly lists. The planner keeps using
  `Task.priority` only (goals' priority is display only).

## Data model (part 2)
- `AppData.seasonMissions: Record<string, SeasonKept>` (character name, as `wallets`; `SeasonKept` in `domain/season.ts`):
  `{ atMs: number; counters: Record<string, [number, number, number]> /* 9-digit id → [value, steps, game ms] */; off: string[] /* ids
  not counted in "realistic" */ }` · `cleanSeasonMissions` (numbers only, ids matching the pattern) · default `{}`.
- `AppData.season` / `SeasonProgress` removed: `normalize` destructures `season` out of `raw` (it spreads `...raw`), `defaultData`
  and `types.ts` lose it, `characters.ts` drops its `delete data.season[id]`. Hand-ticked steps are lost (said in the release notes).
- `CURRENCIES` gains 930,100,019 "Season Oath Coins" (the coins now, exact; replaces the old typed `coins`).
- `config.ts` `SEASON` gains `start` (TO VERIFY) for the season's weeks; `seasonWeeks(start, end, c)` beside `weeksLeft`.
- Seed v6 (`patchTasks`: the v6 step runs before the `>= 5` / `>= 4` returns): the "Season Quests" rows removed (tasks with that
  category deleted once); priorities where unset, by name: Odyle Energy (Wind Breeze Shop) Must, goals Server 16 / Character 4;
  Morph Odyle Energy Must, goals Server 16 / Character 4 (the player: Morph is the game's craft); Abyss Command Stones goals Grey /
  Green Must, Blue Recommended, Gold Optional; Command Algard Quest Scroll Must; Soul Crystal (Wind Breeze Shop) Optional; Soul
  Codex (Nightmare Shop) Optional, goal 3; Lesser Abyssal Manastone / Soulstone Optional; Potential Stone goals Must 2 (Must) +
  Extra (Optional, target in Open questions); Merit Chests (Abyss Proof) Optional; Silver Medals Optional. Fresh installs' weekly
  ids shift without the Season Quests rows: tests that use weekly-30/31 look the command tasks up by name.
- `src/assets/season-missions.json`: `{ season, end, cards: { id, tab, cadence: "weekly" | "season", name, unit?, confirmed, steps:
  [target, trophies, coins, ap][] }[], exactTotals?: Record<id, { coins: number; ap: number }> }`.

## Features (part 2)

### F5a. Season mission counters from the meter
```rust
// missions.rs (companion code)
pub struct SeasonCounters { pub owner: Option<String>, pub at_ms: i64, pub counters: Vec<(u32, u32, u8, i64)> /* id, value, steps, game ms */ }
// Missions gains `pub season: Option<SeasonCounters>`; `latest` returns Some when season is set too; `11 56` clears it.
// `84 56`: one loop over the n × 17-byte entries feeds both the redeem counters (400100300 / 400100400) and the season ids.
```
```ts
export interface MeterSeason { owner: string | null; atMs: number; counters: { id: number; value: number; steps: number; ms: number }[] }
// domain/missions.ts MeterMissions gains `season: MeterSeason | null`
```
**Errors & edge cases:** the table before the self record → no owner until `33 36` · another character → cleared on `11 56` · an id never
seen → added · a redeem after which no counter came → steps + 1 · a later counter → overwrites · other ids in range → dropped.
**Tests (cargo, frames as `tap.rs` delivers them):** "the login table's season counters" (15:33 `83 56`: 240211100 78/0, 243210900 1/1),
"a live counter" (13:58: 240211100 1 → 10), "a redeem adds a step once, a later counter wins" (13:55 `86 56` 243210900), "the duty
counter in second place still counts" (`84 56` n = 2), "other ids ignored", "season alone is sent".
- [x] **T5a.1** `84 56` loop + season parse + owner + clear + snapshot — `missions.rs`, `engine.rs`, `domain/missions.ts`, `domain/meter.ts` — cargo

### F5b. Season 1 data bundled
```ts
// domain/season.ts (new types beside the old lists until T5d.2)
export const SEASON_TABS = ["Abyss", "Arena", "Transcendence", "Nightmare", "Challenge"] as const;
export type SeasonTab = (typeof SEASON_TABS)[number];
export interface SeasonStep { target: number; trophies: number; coins: number; ap: number }
export interface SeasonCard { id: number; tab: SeasonTab; cadence: "weekly" | "season"; name: string; unit?: "minutes"; confirmed: boolean; steps: SeasonStep[] }
export interface UnknownCard { id: number; tab: SeasonTab; cadence: "weekly" | "season"; position: number } // "Abyss · Season · card 3"
export interface SeasonFile { season: string; end: string; cards: SeasonCard[]; exactTotals: Record<number, { coins: number; ap: number }> }
export function loadSeason(json: unknown): SeasonFile | null;        // checks the shape
export function cardsFor(file: SeasonFile | null, ids: number[], now: number, season: { name: string; end: string }): (SeasonCard | UnknownCard)[];
```
**Tests:** `season.test.ts` "every card's id and steps from the data" (35 season + 31 weekly cards, every id matches the pattern), "an
unknown id shows by position and stays out of the totals", "past the season's end every card by position", "minutes shown in hours".
- [x] **T5b.1** `season-missions.json` from `season1-rewards.md` (ids: plan Analysis + design Open questions) + `loadSeason` / `cardsFor` — npm

### F5c. The Season page from the game
```ts
export interface SeasonKept { atMs: number; counters: Record<string, [number, number, number]>; off: string[] }
export interface Sum { trophies: number; coins: number; ap: number }
export interface CardState { card: SeasonCard | UnknownCard; value: number; done: number; ready: boolean; counted: boolean }
export function cardStates(file: SeasonFile | null, kept: SeasonKept | undefined, weekStart: number, now: number): CardState[];
export function seasonTotals(states: CardState[], file: SeasonFile | null, weeksTotal: number, weeksAfterThis: number): {
  weekly: { whole: Sum; done: Sum; left: Sum }; season: { whole: Sum; done: Sum; left: Sum }; all: { whole: Sum; done: Sum; left: Sum; leftCounted: Sum } };
export function seasonWeeks(start: string, end: string, c: ResetConfig): number;
// app/season.ts (rewritten)
export function takeSeasonMissions(data: AppData, m: MeterSeason | null | undefined, name: string, now: number): boolean; // ignores another owner
export function setCardCounted(data: AppData, name: string, id: number, on: boolean): void;
```
Weekly whole = weekly sum × `seasonWeeks`; weekly done = this week's redeemed steps (past weeks unknown: labelled "this week"); weekly
left = this week's unredeemed + weekly sum × `weeksLeft`. `ready` = value ≥ the next step's target. Season done = redeemed steps.
`main.ts` calls `takeSeasonMissions` for real updates only (`u.demo` skipped, as `gameMissions`); the page shows the demo meter's
`season` live without saving it (labelled demo). UI: KPIs (trophies / coins / AP: still possible, done, whole; coins now from the wallet),
`UnderlineTabs` for the 5 tabs, `ToggleGroup` Weekly / Season, cards as rows (name, value / target, step n/m pips, the next step's
rewards, ready badge, "to confirm" mark, Counted switch), "last seen in game <time>" when not live, a hint when nothing is kept.
Home's "Season coins left" KPI and the sidebar badge (`App.svelte`) use `all.left.coins`; `format.ts` `PAGE.season` text updated;
the Wiki (`wiki.ts` `seasonMissions`, `WikiDungeons.svelte`) matches cards by name.
**Tests:** `season.test.ts` "totals: whole, done, left", "a redeem moves done and left", "after the weekly reset a counter not resent
counts 0, one resent counts", "counted off leaves leftCounted", "no kept data → empty states", "seasonWeeks"; `app/season.test.ts`
"kept per character name, another owner ignored, demo never saved"; browser: the page with the demo season, kept-not-live time, no data.
- [x] **T5c.1** `cardStates` / `seasonTotals` / `seasonWeeks` + `SEASON.start` — `domain/season.ts`, `config.ts` — npm
- [x] **T5c.2** `takeSeasonMissions` / `setCardCounted` + `main.ts` + save field + `cleanSeasonMissions` + wallet currency — npm
- [x] **T5c.3** Season page rewrite + demo season (`infra/meter.ts`) + Home / sidebar / Wiki / `PAGE.season` — browser + check

### F5d. The old season tracking removed
**Tests:** `save-file.test.ts` "seed v6 removes Season Quests, keeps the rest", "an old save's season field is dropped";
`trophies.test.ts` "Oath keeper from the game's counters" (tiers up to the 35 season cards, the character's name looked up);
`app/missions.test.ts` command tasks by name.
- [x] **T5d.1** seed v6 removal + normalize + types + `characters.ts` + trophies + missions tests by name — npm
- [x] **T5d.2** delete `SEASONAL` / `WEEKLY` / `SeasonProgress` and the old hand-tick functions (`domain/season.ts`, `app/season.ts`) — tsc + check

### F7. Weekly priorities
```ts
export const PRIO = ["Optional", "Recommended", "Must"]; // format.ts, priority 1 / 2 / 3
// types.ts Goal gains `priority?: number`; app/tasks.ts `setGoalPriority(data, taskId, goal, p)`; `setTaskGoals` keeps priorities by label, else index
```
**Tests:** `save-file.test.ts` "seed v6 sets the listed priorities where unset, a player's choice stays", "goal priority clamped 1-3 on
load"; `app/tasks.test.ts` "a goal's priority kept, and across a goals edit"; browser: badges (Optional dimmed), Edit tasks selects, Planner.
- [x] **T7.1** seed priorities + `Goal.priority` + normalize + `setGoalPriority` + `setTaskGoals` — `seed.ts`, `types.ts`, `save-file.ts`, `app/tasks.ts` — npm
- [x] **T7.2** badges + selects — `TaskRow.svelte`, `EditRow.svelte`, `format.ts`, `Planner.svelte` — browser

## Deferred (part 2)
- Morph Odyle Energy ticked by the game: needs a recording of a Morph craft (see Open questions).

## Open questions (part 2)
- Weekly ids still at 0 on both characters recorded (login 15:33 `1796221983` + screenshots): Abyss weekly 240210900 = Hometown
  (minutes: 9 → 0/1 h), 240211000 = Bare Minimum (1/5), 240211100 = Purify (78/200) confirmed; 240211200-240211700
  (Guardian, Down, Watcher, Argo, Land, Dominator) in window order, to confirm. Transcendence weekly 242210900-242211300 all 0.
  Challenge weekly: {244210900, 244211300, 244211400} = {Daeva of Enduring 1/10, Daeva of Glorious 1/3, Shooting for the… 1/2},
  the other 7 at 0. Nightmare weekly 243210700 Friends (1/5), 243210800 Collecting (600), 243210900-243211100 3 Minutes / Buster /
  Eternal Rest confirmed. Arena weekly 241210800 Steady Efforts, 241210900 Me, Beyond Myself confirmed. Season cards: id order =
  window order (all five tabs; Transcendence season 242112700-242113400 = Deus 1-4, Arkanis 1-4, by order).
- A step reached but not redeemed (e.g. Bare Minimum at 5/5): does the table's byte stay at the redeemed count? (ADR-7, `ready`.)
- Potential Stone "Extra" goal's target (the player: "more optional").
- `SEASON.start` and `SEASON.end`: config.ts, TO VERIFY.
- Automating Morph Odyle (16 per server, 4 per character): a recording while crafting one Morph Odyle at the Morph station, with the
  time, and the window showing the server / character counts before and after.

## Plan changes (part 2)
- 2026-12-02 (review, the player's yes): F5b ids by an explicit table instead of "+100 a card / by position"; the data file tied
  to Season 1; Morph Odyle automation deferred (a recording needed); Soul Codex (Nightmare Shop) Optional with goal 3; Potential
  Stone two goals.

## Build changes
- 2026-12-02 (review): the weekly command tasks found by their seed name (older saves have them under other ids: weekly-28/29),
  also in the v5 patch; the duty task takes the game's count (never below the player's own ticks) instead of adding to it; the
  Kina cycle = the daily reset after the count's game time (`nextBoundary`, config.ts) instead of the board's or a hardcoded 07:00;
  the meter assigns no owner between `11 56` and `33 36`, gives each bag change and counter to the nearest redeem, and counts a
  purchase only when a command scroll came in the bag; saved under the app's character name; the Kina cap said once.
  Command redeems don't count in the board's "redeemed today" (12:54 board: still 2 after the 12:33 command redeem).
  T2.3 checked in the browser with saved sample data (the demo meter ticks nothing).
- 2026-12-02 (T5b.1, part 2): built before T5a.1 (the season recordings weren't in the new session; the weekly ones of 15:49-16:06
  came in place of them). From their login tables (16:00, two characters) and live counters: 244210800 = Hatched Bird (rose at
  the Ascension Trial's end, 16:01:26), 244211700 = Festival-Loving Daeva (2 → 3 at a Shugo run's end, 16:06:17, not its start),
  {244210900, 244211300, 244211400} = Shooting / Enduring / Glorious by value; the 5 other Challenge weekly cards still to confirm.
  Transcendence season targets 1 / 2 / 3 and Tower of Trials 1-8: the counter counts objectives / steps reached (3 and 8 with every
  step redeemed), not the score. Zikel's 11 coin values weren't transcribed (1.3K … 1.5K): a spread to the sheet's 15,150, in
  `exactTotals`. `exactTotals` = the sheet's card totals where the window's "K" rounding explains the gap (Purify, Land Grabs,
  Daeva's Book and Hand-to-Hand keep the window's). `fileFor` added (the file of the season running, shared by the cards and totals).
- 2026-12-02 (T5a.1): the login table `83 56` comes ~110 ms *before* `11 56` (both 16:00 recordings), so `11 56` keeps a table read
  within 2 s before it (`TABLE_BEFORE_ENTER_MS`) and drops the season counters otherwise; the table itself starts the wait for the
  self record (no owner from the character before). Tests on the 15:53 / 15:59 / 16:00 recordings' frames (the 13:55-15:33 season
  recordings weren't at hand): the 16:00 login table (67 counters: the 66 cards + this week's trophies), live counters (Hatched Bird,
  Festival-Loving Daeva, two Nightmare weekly cards, ids that are no card); the `86 56` redeem and the two-entry `84 56` written by
  hand from the recorded layouts. `MeterMissions.season` optional in TS (older meters send none).
- 2026-12-02 (T5c.2): the meter's wallet reads the Season Oath Coins too (`currencies.rs` `SEASON_COINS`; Randronirk's 16:00 login
  inventory: 10,620), so the wallet row is the game's amount. `takeSeasonMissions` takes the app's character `name` (as
  `takeMissions` saves under it), runs inside `main.ts` `gameMissions` after its demo guard (so the demo is never saved: no
  separate app test for it); `atMs` = when the game last changed a counter.
- 2026-12-02 (T5c.3): `ui/season.ts` (`SEASON_FILE`, `keptFor`, `seasonView`) shared by the page, Home's KPI and the sidebar badge;
  the browser's demo meter sends a labelled season (Randronirk's 16:00 counters + one id the file lacks) and the demo wallet the
  coins. `valueText`: a minutes card under an hour in minutes ("24 min", Hometown), else whole hours. The page's empty-state hint
  ("nothing from the game yet") can't show in the browser (the demo meter always sends counters): left for `tauri dev`.
- 2026-12-02 (T5d.1): the old hand-tick use cases in `app/season.ts` went here, not in T5d.2 (they used `AppData.season`, gone
  now); `trophies()` takes the season file (`SEASON_FILE` from the UI; null = no Oath keeper progress), its last tier = the file's
  season cards (35). The v6 step drops "Season Quests" before the `>= 5` return, so a player's own Season Quests task added
  later stays.
- 2026-12-02 (T7.1): Potential Stone's "Extra" goal = target 1 (the player: no number, a tick). The v6 goals replace a task's goals
  only while they are the old seed's (Odyle 20, Soul Codex 5, Potential Stone 2, Morph Odyle none); goals the player changed keep
  theirs, with the seed's goal priorities by label (else place) where unset. Tasks matched by category + name (two "Odyle
  Energy": Buy and Morph).
- 2026-12-02 (review): F5a's "the meter SHALL send the redeem (mission id, time), once" is met as ADR-7 has it: the redeem adds
  its step in the meter (after its 1 s burst, and not when the game's own counter for that card came within it), no separate
  redeem event. A login table no longer waits for the self record by itself: its counters get no owner for 2 s (a login's
  `11 56` comes within them), so a table sent mid-session can't stop every owner until the next login. Kept counters are
  written under the save's existing name in any case. Accepted as they are: the v6 Odyle goals turn a Wind Breeze task ticked
  to 20 this week undone until the weekly reset (once); `fileFor` reads `SEASON.end` as UTC midnight (the reset time zone's
  is an hour later in Berlin); whole ≠ done + left on cards with an exact total (ADR-10).
- 2026-12-02 17:37 (the player, after trying it): no trophies on the Season page (coins and AP only; the data keeps them);
  "season quests", not "cards", in the UI; "Season quests: whole season" spelled out as the one-time quests only (194k coins), with
  "Weekly season quests" × weeks and a new "All: whole season" row; the Season tab moved under Tasks in the sidebar.

