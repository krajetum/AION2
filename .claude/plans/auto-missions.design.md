# Duties, commands and the Kina cap ticked by the game: design

Status: F1-F4 built; F5-F7 in design · Plan: auto-missions.plan.md · Designed: 2026-12-02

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
The meter keeps every season mission counter of the character (`83 56` at login, `84 56` live, `86 56` a redeem = one more step
done) and sends them in the snapshot. A bundled data file names each counter id (card, steps with target, trophies, coins, AP). The
app keeps the counters per character name; pure domain code turns them into cards and totals; the Season page is rebuilt on them.
The old hand-ticked lists and the weekly "Season Quests" tasks go. F7 shows the planner's priority as Must / Recommended / Optional.

```mermaid
flowchart LR
  F[83 56 login table, 84 56 counter, 86 56 redeem] --> M[missions.rs season counters]
  M --> S[snapshot.missions.season]
  S --> A[app/season.ts takeSeasonMissions]
  J[src/assets/season-missions.json] --> D[domain/season.ts cards, totals]
  A --> SV[AppData.seasonMissions by name]
  SV --> D --> UI[pages/Season.svelte]
```

## Decisions (part 2)
### ADR-7. Steps done counted in the meter
- Options: the meter adds a step on `86 56` · the app adds it from the redeem list.
- Chosen: the meter: the login table already carries "steps done"; a redeem in the same session raises it by one, so the app takes one
  plain map. The app never adds on its own: no double count on a resend.
- Consequences: a redeem while the companion is closed shows at the next login (the table has it).

### ADR-8. Ids named by an explicit table (not by window order)
- Found 2026-12-02 15:20: weekly cards are shown green (featured) first, so window order ≠ id order (Arena: Steady Efforts 2412108,
  shown second). The data file lists each card's id. Ids seen moving or told apart by value are `confirmed`; the rest wait for the
  player's login recording (Open questions).
- Time missions count minutes (Peering 3,329 = 55 h 29 m, shown 55/60): `unit: "minutes"`, shown in hours.

### ADR-9. Weekly counters across the reset
- The game zeroes weekly cards at the weekly reset; a kept counter older than the last weekly boundary (`lastBoundary("weekly")`,
  config.ts) counts as 0 value and 0 steps for weekly cards. Season cards are kept as they are.

### ADR-10. Priorities = the planner's field (the player, 2026-12-02)
- `Task.priority` 3 / 2 / 1 shown as Must / Recommended / Optional; `Goal.priority?` for goals (Abyss commands: Grey/Green Must, Blue
  Recommended, Gold Optional). The Planner's labels become the same words.

## Data model (part 2)
- `AppData.seasonMissions: Record<string, SeasonKept>` (character name, as `wallets`): `{ atMs: number; counters: Record<string, [number,
  number]> /* id → [value, steps done] */; off: string[] /* card ids not counted in "realistic" */ }` · `cleanSeasonMissions` · default `{}`.
- `AppData.season` (old `SeasonProgress`) and `season.ts` SEASONAL / WEEKLY removed: `normalize` drops `season`; `characters.ts`
  stops deleting it; `trophies.ts` "Oath keeper" counts season cards with every step done from `seasonMissions`.
- Seed v6: the "Season Quests" category removed once; priorities set on the player's listed weekly tasks where unset.
- `src/assets/season-missions.json`: `{ name, cards: { id, tab, cadence: "weekly" | "season", name, unit?: "minutes", confirmed:
  boolean, steps: [target, trophies, coins, ap][] }[], exactTotals?: Record<id, { coins: number; ap: number }> }` (the sheet's exact
  totals where "K" rounding differs; card totals then scaled to them).

## Features (part 2)

### F5a. Season mission counters from the meter
```rust
// missions.rs (companion code)
pub struct SeasonCounters { pub owner: Option<String>, pub at_ms: i64, pub counters: Vec<(u32, u32, u8)>, pub redeems: Vec<(u32, i64)> }
// Missions gains `pub season: Option<SeasonCounters>`; kept ids: 240_000_000..250_000_000 and 220_000_100.
```
```ts
// domain/missions.ts
export interface MeterSeason { owner: string | null; atMs: number; counters: { id: number; value: number; steps: number }[]; redeems: { id: number; atMs: number }[] }
// MeterMissions gains `season: MeterSeason | null`
```
**Errors & edge cases:** a login table before the self record → no owner until `33 36` (as the board) · entering the world clears the
counters (another character) · an `84 56` for an id never seen → added · a redeem for an unknown id → steps start at 1.
**Tests:** cargo "the login table's season counters" (13:55 frames: 243111000 11/11 …), "a live counter" (13:58: 240211100 1 → 10),
"a redeem adds a step once" (13:55 `86 56` 243210900), "other ids ignored".
- [ ] **T5a.1** parse `83 56` / `84 56` / `86 56`, owner, snapshot — `missions.rs`, `engine.rs`, `domain/missions.ts` types — cargo

### F5b. Season 1 data bundled
```ts
// domain/season.ts (rewritten)
export interface SeasonStep { target: number; trophies: number; coins: number; ap: number }
export interface SeasonCard { id: number; tab: Tab; cadence: "weekly" | "season"; name: string; unit?: "minutes"; confirmed: boolean; steps: SeasonStep[] }
export const TABS = ["Abyss", "Arena", "Transcendence", "Nightmare", "Challenge"] as const;
export function loadSeason(json: unknown): SeasonCard[];                 // checks the file's shape
export function cardsFor(cards: SeasonCard[], counterIds: number[]): (SeasonCard | Unknown)[]; // ids without a card by tab/cadence/position
```
**Tests:** `season.test.ts` "every card's id and steps from the data", "an unknown id shows by position", "minutes shown in hours".
- [ ] **T5b.1** `season-missions.json` from `season1-rewards.md` + `loadSeason` / `cardsFor` — npm

### F5c. The Season page from the game
```ts
export interface Sum { trophies: number; coins: number; ap: number }
export interface CardState { card: SeasonCard; value: number; done: number; ready: boolean; counted: boolean }
export function cardStates(cards: SeasonCard[], kept: SeasonKept | undefined, weekStart: number): CardState[];
export function seasonTotals(states: CardState[], weeksTotal: number, weeksAfterThis: number): {
  weekly: { whole: Sum; done: Sum; left: Sum }; season: { whole: Sum; done: Sum; left: Sum }; all: { whole: Sum; done: Sum; left: Sum; leftCounted: Sum } };
// app/season.ts
export function takeSeasonMissions(data: AppData, m: MeterSeason | null | undefined, name: string, now: number): boolean;
export function setCardCounted(data: AppData, name: string, id: number, on: boolean): void;
```
Weekly whole = weekly sum × `weeksTotal` (season weeks: from `SEASON.start`/`end`, config.ts, TO VERIFY); weekly done = this week's
redeemed steps only (past weeks are not known: shown as "this week"); weekly left = this week's unredeemed + weekly sum ×
`weeksAfterThis` (`weeksLeft`, kept). UI: KPIs (trophies / coins / AP: still possible, done, whole), `UnderlineTabs` for the 5 tabs,
`ToggleGroup` Weekly / Season, cards as rows (name, value / target, step n/m with pips, rewards of the current step, ready badge, Counted
switch); the character = `ui.charId`'s name; "last seen in game <time>" when not live.
**Errors & edge cases:** no data kept for the character → a hint "enter the game with the companion running"; a card not confirmed →
a small "to confirm" mark; minutes ≥ target → ready.
**Tests:** `season.test.ts` "totals: whole, done, left", "a redeem moves done and left", "after the weekly reset weekly cards start
again and a week is gone", "counted off leaves leftCounted"; `app/season.test.ts` "kept per character name, another's ignored";
browser check with a labelled demo season in `infra/meter.ts`.
- [ ] **T5c.1** `cardStates` / `seasonTotals` — npm · [ ] **T5c.2** `takeSeasonMissions` + `main.ts` + save/clean — npm
- [ ] **T5c.3** Season page rewrite + demo season — browser

### F5d. The old season tracking removed
**Tests:** `save-file.test.ts` "seed v6 removes Season Quests, keeps the rest", "an old save's season field is dropped";
`trophies.test.ts` "Oath keeper from the game's counters".
- [ ] **T5d.1** seed v6 + normalize + `characters.ts` + trophies — npm · [ ] **T5d.2** remove `app/season.ts` hand ticks and old UI bits — tsc / check

### F7. Weekly priorities
```ts
export const PRIORITY_LABEL = ["Optional", "Recommended", "Must"]; // priority 1 / 2 / 3 (format.ts PRIO)
// Goal gains `priority?: number`
```
**Tests:** `seed.test.ts` / `save-file.test.ts` "seed v6 sets the listed priorities where unset, a player's choice stays"; browser check:
TaskRow badge (Optional dimmed), Edit tasks select, Planner labels.
- [ ] **T7.1** seed defaults + Goal.priority — npm · [ ] **T7.2** TaskRow badge + EditRow select — browser

## Open questions (part 2)
- Weekly ids still at 0 on both characters recorded (login 15:33 `1796221983` + screenshots): Abyss weekly 2402109 = Hometown
  (minutes: 9 → 0/1 h), 110 = Bare Minimum (1/5), 111 = Purify (78/200) confirmed; 112-117 (Guardian, Down, Watcher, Argo, Land,
  Dominator) unknown. Transcendence weekly 2422109-113 all 0. Challenge weekly: {2442109, 113, 114} = {Daeva of Enduring 1/10,
  Daeva of Glorious 1/3, Shooting for the… 1/2}, the other 7 at 0. Nightmare weekly 2432107 Friends (1/5), 108 Collecting (600),
  109-111 3 Minutes / Buster / Eternal Rest (steps 1 = redeemed: the login table carries redeemed steps, ADR-7) confirmed. Arena
  weekly 2412108 Steady Efforts (1/3), 109 Me, Beyond Myself confirmed. Ids not confirmed ship in window order, marked to confirm;
  each is confirmed when it moves while the player watches the game's window. Totals per tab are right whatever the order within it.
- `SEASON.start` (for the season's weeks) and `SEASON.end`: config.ts, TO VERIFY.

## Build changes
- 2026-12-02 (review): the weekly command tasks found by their seed name (older saves have them under other ids: weekly-28/29),
  also in the v5 patch; the duty task takes the game's count (never below the player's own ticks) instead of adding to it; the
  Kina cycle = the daily reset after the count's game time (`nextBoundary`, config.ts) instead of the board's or a hardcoded 07:00;
  the meter assigns no owner between `11 56` and `33 36`, gives each bag change and counter to the nearest redeem, and counts a
  purchase only when a command scroll came in the bag; saved under the app's character name; the Kina cap said once.
  Command redeems don't count in the board's "redeemed today" (12:54 board: still 2 after the 12:33 command redeem).
  T2.3 checked in the browser with saved sample data (the demo meter ticks nothing).
