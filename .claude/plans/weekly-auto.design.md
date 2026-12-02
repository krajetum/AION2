# Weekly tasks ticked by the game: design

Status: built · Plan: weekly-auto.plan.md · Designed: 2026-12-02

## Overview
The meter keeps, per character played, this week's purchase totals of the shops it sees (`8e 56` / `8f 56` / `07 8c` / `09 8c`)
and the instanced runs that ended (`2e 92` names the event, `2d 92` state 3 ends it). The app sets the Buy tasks' goals to the
game's weekly totals (never below the player's own count), counts each finished run once on its Content task, and shows the
Nightmare tickets and Shugo keys left from the bag (two more item codes the app asks the meter to keep, as for Crafting), counting
a Shugo key used each time that stack drops. Morph, Chaotic and the Ascension tickets wait for their recordings (plan Deferred).

```mermaid
flowchart LR
  F[8e 56 · 8f 56 · 07 8c · 09 8c · 2e 92 · 2d 92] --> M[missions.rs: shop totals, finished runs]
  B[11 56 · 1b 56 + item codes from the app] --> C[currencies.rs Wallet.items]
  M --> S[snapshot.missions.shop / runs]
  S --> A[app/missions.ts takeMissions: shopSteps, runSteps]
  C --> W[AppData.wallets items] --> K[app/missions.ts takeKeys: Shugo keys used]
  A --> P[progress: setCount, undoable] --> N[main.ts tickedByGame toast]
  W --> UI[TaskRow: N tickets / keys left]
```

## Decisions
### ADR-1. Shop counts: the game's weekly total, never below the player's
- Options: add each purchase (+count, a mark to skip resends) · set the goal to the game's total (max with the player's count)
- Chosen: the total, applied only when it is above the last total applied for that goods this week (`MissionMark.shop`, like
  `dutyStep`): a resend, a restart or an opened list change nothing, an undo or a count lowered by hand stays, and the lists
  catch up purchases made with the companion off (the task takes max(own, total)). Wind Breeze carries its total and the next reset (`8f 56`, `8e 56`: 2026-12-09 07:00 UTC); the Abyss /
  Nightmare list `07 8c` carries the goods bought this week, a purchase `09 8c` adds its count to what the meter knows (a lower
  bound until the shop is opened again).
- Consequences: a total from before the weekly reset is ignored (its reset time passed, or, without one, it was read before the
  last weekly boundary); the meter drops a merchant's totals read before the boundary before adding a purchase to them (an
  `at_ms` per list read, `list_ms`), so a purchase after Wednesday's reset never lands on last week's list.

### ADR-2. Runs: counted at their end, once
- The meter keeps the event names from `2e 92` and hands on a finished run when `2d 92` for that event says state 3 (body byte 4:
  2 = running, 3 = ended; 15:53 Nightmare, 15:59 Ascension, 16:23 Daily Dungeon: two runs, `DungeonWave_0001` and
  `Dungeon_Daily_0002`). An event ends once until its next `2e 92` (a second run of the same event id counts again).
  `_Sub_` / `_Prepare_` events are not runs.
- The app counts runs after `MissionMark.runMs` (like `buyMs`): +1 on the task's first goal.
- Shugo runs are not counted on a task: the run moves the season quest (Season page); the "Shugo Keys" task counts the keys used to
  redeem a run's rewards (the player: 3 a day, at most 21 held, carried over) — ADR-3.

### ADR-3. Tickets and keys from the bag
- Nightmare tickets = item 530716060 (10 left after the 15:55 run), Shugo keys = 530116010 (Randronirk's 21 = the player's keys;
  no use recorded yet: to confirm). The app adds both codes to the item codes it sends the meter (`meter_item_codes`, today the
  Crafting items), so `currencies.rs` keeps them in `Wallet.items` per character: no Rust change.
- A Shugo key used = the keys held (bag + warehouse, `wallet.ts` `owned`: a move to the warehouse is no use) dropping between two
  readings of the same character (the wallet found by name in any case): +drop on "Shugo Keys", once per reading
  (`MissionMark.keys` = the amount last taken). No `items` read = nothing; `items` read without the code = 0 (the last key used);
  the first reading after this update only sets the mark (older `items` were read before the code was asked for). Known limit:
  keys sold or discarded count as used.

## Data model
- `MissionMark` gains `runMs?: number` (last finished run taken), `keys?: number` (Shugo keys last seen) and `shop?: { weekMs:
  number; totals: Record<string, number> }` (the last total applied per `${shop}:${goods}` this week, dropped when `weekMs` is
  before the last weekly boundary); `cleanMissionMarks` keeps them when well-formed. No new `AppData` field.
- Seed v7: the `SEED` rows themselves get the goals (fresh installs) and `patchTasks` (its v7 step before the `>= 6` return) gives
  them where a task has none — Daily Dungeon 14, Nightmare Tickets "Runs" 14, Shugo Keys 21, Ascension Trial 3 (the player,
  2026-12-02); no note changes (a player's note and "1x under 1 min" stay).
- Snapshot: `Missions.shop: Vec<ShopCount>`, `Missions.runs: Vec<RunDone>` (≤ 50 kept, like purchases).

## Features

### F1. Shop purchases tick the Buy tasks
**Interfaces**
```rust
// missions.rs (companion code)
pub struct ShopCount { pub owner: Option<String>, pub shop: u32 /* 0 = Wind Breeze, else the merchant */, pub goods: u32,
  pub bought: u32 /* this week, as far as seen */, pub reset_ms: i64 /* the week's end the game sent, 0 = none */, pub at_ms: i64 }
// 8e 56: 00 00 <n u8> n × (<goods u32> <bought u32> <reset ms u64>) · 8f 56: <goods u32> <bought u32> <reset ms u64>
// 07 8c: 00 00 <merchant u32> <n u8> n × (<goods u32> <bought u32>) <ms u64>: the merchant's goods not listed = 0
// 09 8c: 00 06 <merchant u32> <n u8> n × (<goods u32> <count u32>): bought += count · 11 56 drops them (another character)
```
```ts
// domain/missions.ts
export interface MeterShop { owner: string | null; shop: number; goods: number; bought: number; resetMs: number; atMs: number }
export const SHOP_GOODS: Record<string, { task: string; goal: number }>; // key `${shop}:${goods}`
export function shopTargets(counts: MeterShop[], name: string, weekStart: number, now: number): { key: string; task: string; goal: number; total: number; atMs: number }[];
export function shopStep(mark: MissionMark | undefined, key: string, total: number, weekStart: number): boolean; // above the last applied this week
```
Table: Wind Breeze 1210 → Odyle Energy (Wind Breeze Shop) Server, 1209 → Character (to confirm), 1172 → Soul Crystal (Wind Breeze
Shop); merchant 990001 (0x0f1b31, Abyss): 0x1ddce259 Potential Stone (Must goal first, then Extra), 0x1ddce245 Lesser Abyssal
Manastone, 0x1ddce244 Lesser Abyssal Soulstone; merchant 990003 (0x0f1b33, Nightmare): 0x1dec248f Soul Codex (Nightmare Shop).
(The plan's 989,489 / 989,491 were 0x0f1b31 / 0x0f1b33 read wrong.) Potential Stone: total split Must (up to 2)
then Extra.
**Errors & edge cases:** an unknown goods → ignored · a total under the player's count → no change · `resetMs` ≤ now, or no
`resetMs` and `atMs` < `weekStart` → ignored · no owner (between `11 56` and `33 36`) → not taken · demo meter → never.
**Tests:**
- cargo `missions.rs` "Wind Breeze purchases and list" (15:49 frames: 1210 → 1 → 12, 1172 → 5, reset 2026-12-09 07:00 UTC),
  "a merchant list and purchases" (15:53: 07 8c list of 4, Potential Stone bought → listed 1; 09 8c adds), "another character drops them".
- cargo "a purchase after the weekly boundary doesn't land on last week's list".
- npm `app/missions.test.ts` "a Wind Breeze total sets its goal", "a list catches up", "never below the player's count",
  "an undo stays: the same total again changes nothing", "a restart (same totals, new marks object) counts nothing twice",
  "last week's total ignored", "Potential Stone fills Must then Extra", "unknown goods ignored".

**Tasks**
- [x] **T1.1** meter shop counts + snapshot + TS types — files: `missions.rs`, `missions_frames.hex`, `domain/missions.ts` — proves: cargo tests
- [x] **T1.2** `SHOP_GOODS`, `shopTargets` + `takeMissions` (max with own) — files: `domain/missions.ts`, `app/missions.ts` — proves: npm tests

### F2. Runs counted
**Interfaces**
```rust
pub struct RunDone { pub owner: Option<String>, pub event: u32, pub name: String, pub at_ms: i64 }
// 2e 92 <event u32> <len u8> <name> …: remembered · 2d 92 <event u32> <state u8> …: state 3 → RunDone once per event
```
```ts
export interface MeterRun { owner: string | null; event: number; name: string; atMs: number }
export function runTask(name: string): string | null; // BossChallenge_ → "Nightmare Tickets", Dungeon_Awaken_ → "Ascension Trial",
//   DungeonWave_ / Dungeon_Daily_ → "Daily Dungeon"; _Sub_ / _Prepare_ / SF_ / others → null
export function runSteps(runs: MeterRun[], name: string, sinceMs: number): { task: string; atMs: number }[];
```
**Errors & edge cases:** the same end resent (two `2d 92` state 3 at 162657) → one run · a run left before its end → none · Sub
event ends with the main one → not counted · a run's start before the meter started → its end has no name: not counted · the
same event id started again → counts again.
**Tests:** cargo "runs end once, Sub ignored" (15:53 Nightmare 1, 15:59 Ascension 1, 16:23 Daily Dungeon 2), "a run left
before its end counts nothing" (a `2e 92` and no state 3), "the same event id run twice counts twice"; npm "each kind counts its
task once", "Sub / Prepare / Shugo ignored", "a new week counts from 0 (the app's weekly reset)", "seed v7 goals where none and
in a fresh seed, a player's stay".
**Tasks**
- [x] **T2.1** meter runs + snapshot + types — `missions.rs`, `missions_frames.hex`, `domain/missions.ts` — cargo
- [x] **T2.2** `runTask`, `runSteps`, `MissionMark.runMs`, `takeMissions` — `domain/missions.ts`, `app/missions.ts` — npm
- [x] **T2.3** seed v7 goals + notes — `seed.ts` — npm (`save-file.test.ts`)

### F3. Tickets and keys left
**Interfaces**
```ts
export const NIGHTMARE_TICKET = 530_716_060, SHUGO_KEY = 530_116_010; // domain/missions.ts
export function keysUsed(mark: MissionMark | undefined, held: number | undefined): number; // the drop since the last reading (≥ 0)
// infra/meter.ts meterItemCodes: always adds [NIGHTMARE_TICKET, SHUGO_KEY] (set_item_codes replaces the whole set; main.ts and
//   Crafting.svelte both call it)
// app/missions.ts takeKeys(data, wallet, charId, name, now): Task[] — "Shugo Keys" +drop
```
UI: `TaskRow` on "Nightmare Tickets" / "Shugo Keys": "N left" (the selected character's wallet items; "seen <time>" out of game).
**Errors & edge cases:** no whole inventory read yet → nothing shown, nothing counted · first reading → mark only · a rise →
mark only · another character → its own mark.
**Tests:** npm "a drop counts keys used, a rise doesn't", "first reading only marks", "a move to the warehouse is no use (owned)",
"the last key used (code gone from a read bag) counts", "no bag read: nothing"; browser: the "left" line with the demo wallet.
**Tasks**
- [x] **T3.1** `keysUsed` + `takeKeys` (called from `main.ts` `gameMissions`) + the two codes inside `infra/meter.ts` `meterItemCodes` — `domain/missions.ts`, `app/missions.ts`, `infra/meter.ts`, `main.ts` — npm
- [x] **T3.2** TaskRow "left" lines + demo wallet items — `TaskRow.svelte`, `infra/meter.ts` — browser
- [x] **T3.3** (redo) meter attempt counters `0c 61` + types — `missions.rs`, `missions_frames.hex`, `domain/missions.ts` — cargo "attempt counters from the game", "a field left out keeps its value"
- [x] **T3.4** (redo) attempts kept per name, Shugo keys used from them, the bag-item version removed — `domain/missions.ts`, `app/missions.ts`, `infra/meter.ts` — npm
- [x] **T3.5** (redo) TaskRow "N (+M) left" / Chaotic time left + demo attempts — `TaskRow.svelte`, `infra/meter.ts` — browser

## Risks
- 09 8c may be the request, not the server's yes → the next opened list sets the total right (an over-count stays until the
  week ends; the player can lower it by hand, and the mark keeps it lowered).
- 530116010 not the Shugo key → nothing moves; confirmed or fixed with one recording of a key used.
- A patch renumbers opcodes → cargo tests on recorded frames fail.

## Plan changes
- 2026-12-02 (the player): Shugo Keys counts the keys used to redeem (3 a day, at most 21, carried over), not the runs (the run
  moves the season quest); its keys left join F3 (out of D3, which keeps the Ascension tickets). Goals: Daily Dungeon 14,
  Nightmare 14, Shugo 21, Ascension 3.

## Review
- 2026-12-02 (subagent): merchant ids corrected (990001 / 990003); per-goods marks so an undo stays; keys counted on bag +
  warehouse with "missing code = 0 once read"; the item codes inside `meterItemCodes`; an event counts again on its next start;
  merchant lists from before the weekly boundary dropped; seed goals in the fresh seed too; tests for every EARS criterion.

## Open questions
- Wind Breeze 1209 = Odyle's Character goal (T1.2) · 530116010 = the Shugo key (T3.1) · `07 8c` = the week's total (T1.1) ·
  Soul Codex Reset's goods id (not in the table until seen).

## Build changes
- 2026-12-02 (T1.1): the meter doesn't know the weekly reset, so it can't drop a merchant's list from before it; each count
  carries `since_list` (purchases since the merchant's list) and `list_ms` instead, and the app takes `bought` when the list was
  read this week, else `since_list` when the purchase was (T1.2). `ShopCount` gains both fields.
- 2026-12-02 (T3.1): the keys are taken inside `takeMissions` (it already holds the character's name, marks and the "ticked by
  the game" flow; it reads the wallet the previous update saved), not a separate `takeKeys`; the code list is `domain/missions.ts`
  `itemCodes` (tested), used by `infra/meter.ts` `meterItemCodes`.
- 2026-12-02 18:10 (F3 redone, the player's yes): tickets and keys are no bag items but the game's attempt counters, `0c 61 00
  <mask u8> <content u32> [mask & 1: ms left u64] [mask & 4: base varint] [mask & 8: bonus varint] <u8>`, sent when one changes
  (the player's screenshots 18:03-18:05 + recording 18:00): content 1 = Shugo Festival keys (5 (+16) → 4 (+16) at the 18:06 key),
  4 = Nightmare (base only seen), 101 = Daily Dungeon (13 (+24) → 12 (+24) after a run; screen 12 (+24)/14), 80000001 = Ascension
  Trial (2 (+3); screen 2 (+3)/3), 13 = Chaotic Outer Reshanta (ms left, 3 h). A field the record leaves out keeps its last value.
  F3 = the meter's `attempts` → kept per character name (`MissionMark.attempts`), "N (+M) left" / "2 h 49 m left" on the tasks,
  Shugo keys used = a drop of base + bonus on content 1 (D2 Chaotic's time comes in with it). The bag-item version (530716060,
  530116010, `itemCodes`, `keysUsed` on the wallet) is removed. Review: one Potential Stone purchase was already one undo step
  (`pushUndo` merges the same moment); merchant purchases kept with their times (`buys`) so last week's stay out.
- 2026-12-02 (T3.4-T3.5): one commit (the task rows used what T3.4 removed); checked in the browser with saved sample
  attempts (the demo meter is never saved, as for T2.3). Chaotic's time left is shown from the entry's number: it doesn't count
  down while you stay in (the game sends it on a change).
- 2026-12-02 (review of F3): the game leaves out the fields at 0 (the other player's keys as base 8 alone, the Daily Dungeon's
  bonus 24 resent unchanged): a record replaces the last one whole and a field left out is 0 (a Chaotic time once seen and left
  out = 0); a mask bit not known refuses the record; Shugo keys used add the daily refills between two readings (+3 a day up to
  21, the player) so the first key of a day counts; numbers from before today's reset say their day on the task row.

## Additions (2026-12-02 18:42, the player's recordings and words)
- Wind Breeze 1209 = Odyle's Character goal confirmed (1 → bought → 1 of 4; 1210 13 → 14 of 16).
- Morph (D1 out of Deferred): `8b 8d` (a craft's result) carries the recipe's weekly total: u32 at 33 = Morph Odyle per server
  (32070001), u32 at 37 = per character (32070002) (`morph_2_su_16`: 1 → 2, `morph_2_su_4`: 1 → 2); the meter hands it on as a
  `ShopCount` of shop `MORPH` 1, the app's `SHOP_GOODS` sends it to "Morph|Odyle Energy" Server / Character (tasks by category
  and name: two weekly tasks are named "Odyle Energy").
- Chaotic Outer Reshanta countdown (D2 out of Deferred, the player): the time the game sends on entering counts down on the
  companion while you are in map 23 with the game running; leaving the map or the game closing stops it (the time left kept);
  the next time the game sends it, it starts from that.
- [x] **T4.1** meter Morph totals — `missions.rs`, `missions_frames.hex` — cargo "a Morph craft's weekly totals"
- [x] **T4.2** `SHOP_GOODS` Morph + task by category — `domain/missions.ts`, `app/missions.ts` — npm
- [x] **T4.3** Chaotic countdown: `chaoticLeft` / `settleChaotic` + `main.ts` + TaskRow live — `domain/missions.ts`, `app/missions.ts`, `main.ts`, `TaskRow.svelte`, `ui/state.svelte.ts` — npm + browser
- 2026-12-02 (T4.3): the countdown can't be seen in the browser (the demo meter never counts): the static line was checked,
  the live one is for `tauri dev`. Started with the companion already inside, it counts from the app's start.

