# Raid plan reset week + Judgment Damage Stacks: design

Status: built · Plan: reset-week-judgment-stacks.plan.md · Designed: 2026-12-29

## Overview
The Raid plan's page week becomes a **reset week**: Wednesday 00:00 to the following Tuesday 24:00 in the plan's zone, keyed by its
Wednesday. Every-week hours stay as they are today, Monday-first on the Worker, so older app versions keep working.

First, a small backward-compatible Worker change, merged into `main` on its own. A `server/`-only merge runs just the `server` job:
no app release, no version bump. It lets a "only this week" entry be keyed by a Wednesday and keeps more entries.

The app (on beta) then stores each reset week's own hours under its Wednesday, already in view order (slot 0 = Wednesday 00:00):
one post per save, nothing spills into other weeks, all 4 calendar weeks. Old Monday-keyed entries (at most 4 weeks old) are still
read as a fallback until they expire. Every per-week helper runs on the view week; only the day names and the blocked hours are
rotated. Reset lines come from `RESET_CONFIG`, worked out on each view day in the plan's zone. For Judgment, a companion name
table in `buffs.rs` names abnormal 122400301 and caps it at 4 stacks.

```mermaid
flowchart LR
  W[Worker: slots Monday-first, weeks keyed by Wednesday (new) or Monday (old)] -->|getAvailability| V[domain viewHours(a, wed)]
  V --> P[RaidPlan.svelte grid Wed..Tue]
  P -->|draft, repeat| S[domain viewPost(a, wed, draft, repeat)]
  S -->|one post| W
  C[config RESET_CONFIG] --> L[domain resetLines(wed)] --> P
```

## Decisions
### ADR-1. How the Wed→Tue week is stored
- Options:
  - A. A view over the Monday keys: two posts per save. The review found leaks into the next week, wiped neighbours and a Tuesday refusal.
  - B. The Worker also takes Wednesday keys; reset weeks are stored under their Wednesday in view order.
  - C. The same Monday week with its columns reordered.
- Chosen: **B**, the player's choice of 2026-12-29 after the review.
  - It needs one post per save, nothing leaks, and the calendar keeps 4 weeks.
  - A `server/`-only merge into `main` deploys just the Worker.
  - It stays backward compatible: old apps never look up Wednesday keys, and every-week `slots` don't change.
- Consequences:
  - The Worker change ships first, as its own PR to `main`, merged only on the player's yes. It affects everyone's Worker, compatibly.
  - Members on old app versions don't see the "only this week" hours that new apps save; they see every-week hours.
  - Old Monday-keyed entries are read as a fallback until they expire, within 4 weeks.

### ADR-2. Where the Judgment name lives
- Options:
  - A. A companion table in `buffs.rs`, checked after `abnormals/en.json`.
  - B. Add the name to the vendored A2Tools data file.
- Chosen: **A**. A2Tools' data stays as vendored, and the table also carries the stack limit the game table lacks.
- Consequences: if the game's table names the buff later, its name wins.

## Data model
- No `AppData` change.
- Worker (`server/src/validate.ts`), no D1 migration (the `weeks` JSON column already holds any keys):
  - `isWeek` accepts a real date that is a Monday **or a Wednesday** (`RESET_UTC_DAY = 3`), in the same range: now − 8 days to now + 22 days. A reset week 3 ahead is at most 21 days away.
  - `MAX_WEEKS` goes from 4 to **8**: old Monday keys and new Wednesday keys mixed during the switch, each set within its range.
- `weeks[<Wednesday>]` = 42 hex digits in view order (slot 0 = Wednesday 00:00). `weeks[<Monday>]` = old entries, Monday-first.
- Skill tracker saves: "Judgment Damage Stacks" gets its own `buffKey`, so it is a new seen buff. An old pick of "Judgment" stays on abnormal 122400501. No migration.

## Features

### F0. Worker: Wednesday week keys
**Interfaces** (`server/src/validate.ts`)
```ts
export const MAX_WEEKS = 8;
const isWeek = (v: unknown, now: number): v is string; // Monday or Wednesday, now - 8 d .. now + 22 d
```
**Tests:** `server/src/validate.test.ts`:
- "parseAvailability takes a Wednesday week, refuses a Thursday"
- "parseGuest takes a Wednesday week"
- "mergeWeeks keeps Monday and Wednesday entries side by side, the latest MAX_WEEKS"

**Tasks**
- [x] **T0.1** `isWeek` + `MAX_WEEKS` + tests. Files: `server/src/validate.ts`, `validate.test.ts`, the `MAX_WEEKS` comment. Proves: the tests above.
- [x] **T0.2** Its own branch and PR to `main` (server only). Merged on the player's yes, before the app part reaches beta users. Files: none more.

### F1. Raid plan reset week
**Interfaces** (`src/domain/raidplan.ts`)
```ts
export type Block = { day: number; from: number; to: number; label: string };          // now exported
/** Monday-based index (0 = Monday) of the reset day in the plan's zone, from RESET_CONFIG.weekly (the zoned instant of a reset). */
export const RESET_DAY: number;                       // 2 = Wednesday
export const VIEW_DAYS: readonly string[];            // ["Wed","Thu","Fri","Sat","Sun","Mon","Tue"]
export const VIEW_DAY_NAMES: readonly string[];       // full names in the same order
/** Monday-based day → view day, and back. */
export const toView: (day: number) => number;
export const fromView: (day: number) => number;
/** RAID_PLAN.blocked on view days. */
export const VIEW_BLOCKED: Block[];
/** Rotate a Monday-first week into view order, and back (every-week hours). */
export function rotateToView(w: Week): Week;
export function rotateFromView(w: Week): Week;
/** The reset day on or before `now`'s day in the plan's zone / on or before a calendar date, "YYYY-MM-DD". */
export function resetWeekOf(now: number, tz?: string): string;
export function resetWeekOfDate(date: string): string;
/** A date whose reset week is this one or one of the next PLAN_WEEKS - 1 (4 weeks, as today). */
export function isPickableReset(date: string, thisWeek: string): boolean;
/** The view hours of a reset week, blocked hours out:
 *  its own entry, else the old Monday entries' parts (Wed-Sun of the Monday before, Mon-Tue of the one after), else every week's rotated. */
export function viewHours(a: Pick<Availability, "slots" | "weeks"> | null | undefined, wed: string): Week;
/** Every week's hours in view order (the grid's "usual" colours), blocked hours out. */
export function viewUsual(a: Pick<Availability, "slots"> | null | undefined): Week;
/** Whether the reset week's hours differ from every week's (an own Wednesday entry, or old Monday parts that differ). */
export function ownView(a: Pick<Availability, "slots" | "weeks"> | null | undefined, wed: string): boolean;
/** The one post that saves `hours` for the reset week.
 *  repeat: every week's hours = rotateFromView(hours), plus { week: wed, slots: null } when it had an own entry; if old Monday parts
 *  still differ, { week: wed, slots: hours } instead, so the view shows what was saved.
 *  only this week: { week: { start: wed, slots: hours } }. */
export type AvailPost = { slots?: Week; week?: { start: string; slots: Week | null } };
export function viewPost(a: Pick<Availability, "slots" | "weeks"> | null | undefined, wed: string, hours: Week, repeat: boolean): AvailPost;
/** The hour `now` is in within the reset week, or -1. */
export function viewSlotNow(wed: string, now: number, tz?: string): number;
// readers and names passed in, defaults unchanged:
export function freeBySlot(members: MemberAvailability[], week: string, read?: (m: MemberAvailability, week: string) => Week): Who[][];
export function bestDays(members: MemberAvailability[], week: string, read?: (m: MemberAvailability, week: string) => Week): DayPeak[];
export function callupFor(d: DayPeak, week: string, now: number, tz?: string, names?: readonly string[]): ...; // names = DAY_NAMES by default
// setRange / setDay already take `blocked`: the page passes VIEW_BLOCKED; blockOf(s, VIEW_BLOCKED).
```
**Page (`RaidPlan.svelte`)**
- `week` / `thisWeek` = the reset day (`resetWeekOf`); `DAYS`/`DAY_NAMES` → `VIEW_*`.
- `blockOf(s)` and the hint → `VIEW_BLOCKED`; `setRange` / `setDay` / `dayFull` / guests' days with `VIEW_BLOCKED`.
- `hoursFor`/`ownWeek` → `viewHours`/`ownView`; `usual` → `viewUsual`; `slotNow` → `viewSlotNow`.
- The calendar's `isPickable` / `weekOfDate` / day highlight / `maxValue` → the reset versions.
- `freeBySlot` / `bestDays` with `viewHours`; `callupFor` with `VIEW_DAY_NAMES`.
- Saves (`save`, `backToEvery`, guests' save and rename) → `viewPost` through `saveAvailability` / `saveGuest`. Back to every week = `viewPost(a, wed, viewUsual(a), true)`.
- `slotStart`, `dayWindow`, `weekTag`: unchanged.

**Errors & edge cases:**
- The Worker not yet updated: a Wednesday post gets a 400. The page shows the error, and nothing is half-saved: one post. T0.2 ships first.
- Today is Monday or Tuesday: the reset week is last Wednesday's, which `isWeek` takes (6 days back at most).
- Old Monday entries: read as a fallback; never written again.
- DST weeks: slots are the day's hours, as today.

**Tests** (EARS → test, `src/domain/raidplan.test.ts`):
- order Wed..Tue → "view days start on the reset day"
- Mon/Tue belong to the Wednesday before → "resetWeekOfDate / resetWeekOf: Monday and Tuesday belong to the Wednesday before"
- only this week round-trip incl. Mon/Tue → "viewPost only this week is one Wednesday entry that viewHours reads back"
- saved hours keep their weekday → "rotateToView: Monday-first every-week hours land on their weekday's view column", "viewHours reads old Monday entries' parts"
- the neighbouring weeks untouched → "viewPost touches only its Wednesday key"
- repeat clears only its own entry → "viewPost repeat: every week rotated back, the own Wednesday entry cleared"
- blocked hours follow → "VIEW_BLOCKED: Wednesday maintenance on view day 0"
- 4 weeks offered → "isPickableReset offers this reset week + 3"
- call-up names → "callupFor names the view's day" (the existing "Tuesday" test stays on the default)
- browser pane: grid Wed..Tue with dates; a save and reload (demo or a mocked Worker answer)

**Tasks**
- [x] **T1.1** `Block` export, `RESET_DAY`, `VIEW_*`, `toView`/`fromView`, `VIEW_BLOCKED`, `rotateToView`/`rotateFromView`, `resetWeekOf(Date)`, `isPickableReset`, `viewSlotNow` + tests. Files: `src/domain/raidplan.ts`, `raidplan.test.ts`.
- [x] **T1.2** `viewHours`, `viewUsual`, `ownView`, `viewPost`, `read` on `freeBySlot` / `bestDays`, `names` on `callupFor` + tests. Files: same.
- [x] **T1.3** `RaidPlan.svelte` on the view: every call site above. Files: `src/ui/pages/guild/RaidPlan.svelte`. Proves: `npm run check` + browser pane.

### F2. Reset lines on the grid
**Interfaces**
```ts
/** Per view day, where the reset falls in the plan's zone: the hour boundary (hour + minute / 60) and whether it is the weekly one. */
export interface ResetLine { day: number; at: number; weekly: boolean }
export function resetLines(wed: string, tz?: string, cfg?: ResetConfig): ResetLine[];
```
The UI puts a `.reset-line` at `top: at / 24` of each day column in both grids: red (`--destructive`) and labelled "Weekly reset" for `weekly`, a thin amber line otherwise, titled "Daily reset". A red "Weekly reset" caption sits above the Wednesday column head. Colours come from the tokens; amber is an existing token or a new `--reset-daily` in `app.css`.

**Errors & edge cases:** a reset on a minute that isn't 0 → the line sits inside the hour, at that fraction. The weekly flag comes from the reset's zoned instant (the day the weekly reset falls on in the plan's zone), not from the UTC weekday. A day holds one line: the weekly one replaces the daily one.

**Tests:**
- winter week → "resetLines: 07:00 UTC is 08:00 in Paris in winter, the weekly one on Wednesday"
- summer week → "resetLines: 09:00 in a summer week"
- browser pane: the caption and lines

**Tasks**
- [x] **T2.1** `resetLines` + tests. Files: `raidplan.ts`, `raidplan.test.ts`.
- [x] **T2.2** Lines and caption in both grids; `CLAUDE.md` for F1 + F2 (raidplan.ts, RaidPlan.svelte, the Worker's Wednesday keys). Files: `RaidPlan.svelte` (+ `app.css` token), `CLAUDE.md`. Proves: browser pane, `design.test.ts` (tokens only).

### F3. Judgment Damage Stacks
**Interfaces** (`src-tauri/meter/src/buffs.rs`)
```rust
/// Buffs the game's table doesn't name, named by us: (abnormal id, name, stack limit).
const OUR_BUFFS: &[(u32, &str, u32)] = &[(122_400_301, "Judgment Damage Stacks", 4)];
pub fn our_stack_limit(id: u32) -> Option<u32>;
// buff_name: the game's name, else OUR_BUFFS, else the applying skill's ... (as before)
```
`buff_timers.rs` line 164: `stack_limits().get(&abnormal).copied().or_else(|| buffs::our_stack_limit(abnormal))`. Any change to an A2Tools file is listed in `src-tauri/meter/NOTICE.md`; `buff_timers.rs` and `buffs.rs` are companion files.

**Errors & edge cases:** more than 4 instances → the oldest is pushed out as for any capped buff. The game naming the buff later → its name wins.

**Tests:**
- first, `replay` on the whole recording printing the stacks on every update: where the count drops below the instances held (`put` dropping a `2b 38` that isn't timed, renewals of instances added before `me` was known, …); the fixture is built around that
- name, 4 stacks, end ~3 s after the last hit → `cargo test -p aion2-meter` `buff_timers::judgment_damage_stacks_from_the_recording`. The fixture holds the recording's eight `2a 38` / `2b 38` frames for 122400301 with their times, and checks the name through `buffs::buff_name`.
- why `replay` said ×2 → the same test asserts 4 at 6.6 s; the fix, if any, goes in `buff_timers.rs` within this task. (`replay` prints per abnormal id, so the app's merge by name can't explain the ×2 there.)
- picker apart from "Judgment" and Power of Judgment → `src/domain/skill-tracker.test.ts` "takeBuffs keeps Judgment Damage Stacks apart from Judgment, both Class"
- DPS Log name → `buffs.rs` test "by_player names 122400301 Judgment Damage Stacks"
- `replay` prints the name → a check by hand on the recording

**Tasks**
- [x] **T3.1** The per-update stack print on the recording, then the fixture and test (red), then `OUR_BUFFS`, `our_stack_limit` and the `stack_limits` fallback (green). Files: `src-tauri/meter/src/buffs.rs`, `buff_timers.rs`, `src-tauri/meter/src/testdata/` if hex. Proves: the test above.
- [x] **T3.2** The skill-tracker and `by_player` tests; `replay` on the recording prints "Judgment Damage Stacks … ×4"; `CLAUDE.md` notes the table. Files: `src/domain/skill-tracker.test.ts`, `buffs.rs`, `CLAUDE.md`.

## Risks
- The app part reaching players before the Worker change → Wednesday posts refused (400, shown, nothing half-saved). Mitigation: T0.2 merges first; the build checks the live Worker accepts a Wednesday key before the beta PR.
- Old app versions in a static don't show new "only this week" hours (they read Monday keys). Mitigation: they see every-week hours; it clears up once they update.
- Reset config is TO VERIFY → the lines follow `config.ts`.

## Plan changes
- F0 added: the Worker takes Wednesday week keys and keeps 8 entries (ADR-1, the player's choice, 2026-12-29). The calendar keeps 4 weeks.

## Build changes
- 2026-12-29, T3.1: traced on the whole recording: `buff_timers` counts 1→2→3→4 and ends them together 3 s after the last hit; the ×2 in `replay` is the recording's: it began before the meter knew your id, so the first adds weren't yours (`mine`). The live app knows your id; no fix needed. The fixture test feeds the recording's ten frames with your id.
- 2026-12-29, T2.2: the CLAUDE.md part moves to the final gate's docs commit (one update for the whole build).
- 2026-12-29, T0.1/T0.2: built on `feat/worker-wednesday-weeks` off `main` (PR #256, merged with the player's yes; the `server` job deployed the Worker, no release).

## Build review (2026-12-29)
The subagent's code review found no bugs, only nits. Fixed:
- `resetLines` now places a reset by its instant in the plan's zone (a test with 23:30 UTC);
- a guest's save looks the guest up by the name saved, so typing an existing guest clears their own week on a repeat save;
- stale comments.

Accepted as they are:
- while an old Monday entry still differs, a repeat save keeps the reset week's own entry (at most 4 weeks);
- the Worker takes only Monday or Wednesday keys, so moving the weekly reset day in `config.ts` needs a Worker change too;
- the tooltip sits on the hour cell, not on the line;
- the old Monday helpers stay for their tests.

## Design review (2026-12-29)
The subagent found that the first draft's ADR-1 (a view over Monday keys) leaked "only this week" hours into the next week, wiped the neighbouring week's own hours on a repeat save, and was refused on Tuesdays. It also found the missed Worker-first approach, now chosen. Other fixes folded in:
- `callupFor`'s Monday-first day names;
- the page's call sites `backToEvery`, `setRange` / `setDay` / `dayFull` and the calendar limits;
- `Block` exported;
- the reset day from the zoned instant;
- the missing F3 tests;
- the ×2 to be traced on the whole recording first.

## Open questions
- Why the meter showed ×2 for 122400301. T3.1 answers it.
- Whether a fifth hit pushes out a stack or only renews. Capped at 4 either way.
