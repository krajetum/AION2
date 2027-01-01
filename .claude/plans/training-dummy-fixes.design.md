# Training Dummy fixes: live skill chart, compare view, time limit: design

Status: built · Plan: training-dummy-fixes.plan.md · Designed: 2027-01-01

## Overview
The meter's run (`dummy_run.rs`) keeps each skill's damage per second next to the total; `snapshot.rs` merges skills of
the same shown name and sends the top 8 + "Other" as `DummyRunLive.skillSeries`. `runFrom` stores them as the run's
`series` (skill name → seconds, `seriesKind: "skills"`), so saved runs and the live card draw the same stacked chart:
`FightChart` gets a `stacked` mode, used by the Training Dummy only. A goal changed while a run is armed is handed to the
meter with a new `dummy_set_goal` (no re-arm: no reset, no race with a run that just started). The existing compare
(summary, overlaid DPS curves through `Timeline`, `SkillCompare`) moves behind a "Compare (2)" button into its own view,
with a Run A / Run B stacked skill chart added.

```mermaid
flowchart LR
  A[append_damage] --> B[dummy_run.rs: per_second + SkillTotal.per_second]
  B --> C[snapshot.rs DummyRunLive.skill_series: top 8 + Other]
  C -->|meter-update 200 ms| D[ui.meter.dummyRun]
  D --> E[Dummy.svelte live card: SkillChart]
  D --> F[main.ts takeDummyRun → runFrom: series = skillSeries]
  F --> G[dummy-runs.json]
  G --> H[FightView skillChart / Compare view]
  P[Dummy.svelte goal change] -->|dummy_set_goal id goal| B
```

## Decisions
### ADR-1. Where skills are cut to top 8 + Other
- Options: in Rust before sending · in TS (send every skill's seconds)
- Chosen: Rust (`DummyRunLive::from_run`) — the reason is the 200 ms payload: ≤ 9 arrays instead of 20-30 (a 5-min run ≈ 2,700 numbers, a 20-min run with no limit ≈ 11k: acceptable, watched in `debug.mjs watch`).
- Consequences: the saved run keeps only the top 8 + Other by seconds; its skill table keeps every skill's totals, one row per code and DoT (a band = the name, it can match a direct and a DoT row: said in the chart's hint).

### ADR-2. Stacked chart
- Options: a `stacked` mode in `FightChart` · a new chart component
- Chosen: `stacked` mode in `FightChart` — reuses legend, setData, size handling. In stacked mode `data()` restacks the visible lines only (`hidden` read inside it, so a legend click restacks instead of `setSeries show`), the tooltip reads the raw values kept beside the plot data and adds a "Total" row; bands = uPlot `bands` between consecutive stacked series (bottom first). The DPS Log passes neither prop and stays as it is.
- Consequences: an overtake in the top 8 changes the series order → the plot is remade (key = names in order); `hidden` becomes keyed by name so toggles survive it.

### ADR-3. Changing the goal of an armed run
- Options: re-arm (new `dummy_arm`) · a new `dummy_set_goal(id, goal)` command
- Chosen: `dummy_set_goal` — a re-arm resets the run (a run that started in the last 200 ms would lose its hits) and clears the `QUIET_MS` guard (`dummy_run.rs:136`); setting the goal touches neither. Applied only while `Armed` with that id; while `Running` it's ignored, and the page's plan (already updated) is what `main.ts` re-arms the next run with. The page sends it on `change` (ToggleGroup pick, Input blur / Enter), never per keystroke.
- Consequences: one more command in `meter.rs` + `infra/meter.ts` `dummySetGoal`; the demo meter updates its armed goal too.

### ADR-4. Smooth / Average
- Smooth = per-second values smoothed over 5 s (today's `smoothing`); Average = `runningAverage` per skill (damage so far ÷ seconds so far), `smoothing` off. The tooltip says "avg" in Average mode. A ToggleGroup above the chart, remembered in localStorage `aion2-dummy-chart`.

### ADR-5. Colours
- `skillColor(name)` = a pure hash of the name into `SKILL_COLORS` (`--chart-1..5` + 4 hex); "Other" = `--muted-foreground`. A skill keeps its colour between updates and runs.

## Data model
- `DummyRunLive.skillSeries?: { name: string; values: number[] }[]` (meter update; biggest first by total, ties by name, "Other" last; absent from older meters).
- `DummyRun.series` (from `FightRecord`): now skill name → seconds incl. "Other", with `DummyRun.seriesKind?: "skills"`; older runs keep `{ <char>: perSecond }` and no `seriesKind`. No format bump: `RUNS_FORMAT` 1, `packFight` / `unpackFight` / `unpackRuns` spread the record (checked), `series` saved in thousands: skill-seconds under 500 round to 0, so a saved stack's top can differ a little from `timeline` (the live one adds up exactly).
- Nothing in `AppData`, nothing exported or uploaded.

## Features

### F1. The armed run follows the setup
**Interfaces**
```ts
// domain/dummy.ts
export function sameGoal(a: Goal, b: Goal): boolean; // local numbers: === fine
/** The plan with the new goal when it differs and the run isn't running yet; else null (nothing to send). */
export function goalChange(plan: DummyPlan | null, goal: Goal | null, liveState: DummyRunLive["state"] | undefined): DummyPlan | null;
export interface DummyPlan { id: number; name: string; group: string; goal: Goal } // = ui.dummyPlan's type (state.svelte.ts uses it)
// infra/meter.ts
export function dummySetGoal(id: number, kind: "time" | "damage", limitMs: number | null, damage: number | null): Promise<void>;
```
```rust
// dummy_run.rs
impl DummyRun { pub fn set_goal(&mut self, id: i64, goal: Goal) }   // only State::Armed && self.id == id
pub fn set_goal(id: i64, goal: Goal)
// meter.rs: #[tauri::command] dummy_set_goal(id, kind, limit_ms, damage)
```
```svelte
<!-- Dummy.svelte: on each setup control's change -->
function applyGoal() { const p = goalChange(ui.dummyPlan, goal, live?.state); if (p) { ui.dummyPlan = p; dummySetGoal(p.id, …).catch(…); } }
```
**Errors & edge cases:**
- invalid goal (Custom "1:") → null, nothing sent;
- the meter already running (page still says armed) → Rust ignores it; this run keeps its goal, the next one gets the new one through `main.ts` `plan.goal`;
- the setup card isn't shown while running (today's layout): nothing to lock;
- meter not connected → the plan updates, the command fails quietly.
**Tests** (EARS → test):
- goal change on an armed run → `src/domain/dummy.test.ts` "goalChange: new limit on an armed plan", "goalChange: same goal → null", "goalChange: running → null", "goalChange: invalid goal → null"; "sameGoal: none vs 60 s, time vs damage"
- the meter uses the new limit → `cargo test -p aion2-meter` "set_goal on an armed run: the run ends at the new limit", "set_goal keeps the pause guard", "set_goal while running is ignored"
- auto re-arm keeps 1:00 → browser demo: auto-armed 2:00, pick 1:00, the demo run ends at 1:00, the next armed run shows 1:00.

**Tasks**
- [x] **T1.1** `sameGoal`, `goalChange`, `DummyPlan` type + tests — files: `src/domain/dummy.ts`, `dummy.test.ts`, `src/ui/state.svelte.ts` — proves: "goalChange …", "sameGoal …"
- [x] **T1.2** `DummyRun::set_goal` + global + tests; `dummy_set_goal` command — files: `src-tauri/meter/src/dummy_run.rs`, `src-tauri/src/meter.rs`, `lib.rs` (handler list) — proves: "set_goal …"
- [x] **T1.3** `dummySetGoal` (+ demo), `applyGoal` on the setup controls' change — files: `src/infra/meter.ts`, `src/ui/pages/Dummy.svelte` — proves: browser demo

### F2. Per-skill seconds from the meter
**Interfaces**
```rust
// dummy_run.rs
pub struct SkillTotal { …, pub per_second: Vec<i64> }   // filled in apply(), same slot as RunState.per_second
// snapshot.rs
pub const SKILL_SERIES: usize = 8;
pub const OTHER: &str = "Other";
#[derive(Serialize)] pub struct SkillSeries { pub name: String, pub values: Vec<i64> }
pub struct DummyRunLive { …, pub skill_series: Vec<SkillSeries> }
pub fn skill_series(skills: &[SkillTotal], name: &impl Fn(i32) -> String, len: usize) -> Vec<SkillSeries>
// merged by shown name, sorted by total damage then name, top SKILL_SERIES, the rest summed into OTHER (only when non-empty), each padded to len
```
```ts
// domain/meter.ts
export interface DummyRunLive { …; skillSeries?: { name: string; values: number[] }[] }
// domain/dummy.ts
export const OTHER = "Other";
export interface DummyRun extends FightRecord { …; seriesKind?: "skills" }
// runFrom: skillSeries?.length → series = Object.fromEntries(skillSeries.map(s => [s.name, s.values])), seriesKind: "skills"; else today's
```
**Errors & edge cases:** two codes with one name → summed; no hits → empty list → today's single series; a late second extends every series (padded to `per_second.len()`). Cost: `live()` clones skills each 200 ms under the run mutex; `skill_series` is built from that clone in the engine, outside the lock.
**Tests** (EARS → test):
- per skill per second → `cargo test -p aion2-meter` "skill seconds add up to the total"
- top 8 + Other → "skill_series keeps 8 and sums the rest into Other", "skill_series merges one name", "skill_series order is stable on ties"
- saved / old run → `src/domain/dummy.test.ts` "runFrom keeps skill series and seriesKind", "runFrom without skillSeries keeps the total line"

**Tasks**
- [x] **T2.1** `SkillTotal.per_second` filled in `apply` + test — files: `src-tauri/meter/src/dummy_run.rs`
- [x] **T2.2** `skill_series` + `DummyRunLive.skill_series` + tests — files: `src-tauri/meter/src/snapshot.rs`
- [x] **T2.3** TS types, `OTHER`, `runFrom` series + `seriesKind` + tests, demo meter sends `skillSeries` (4 labelled demo skills + Other) — files: `src/domain/meter.ts`, `src/domain/dummy.ts`, `dummy.test.ts`, `src/infra/meter.ts`

### F3. Stacked skill chart, live and saved
**Interfaces**
```ts
// domain/timeline.ts
export function stackSeries(values: number[][]): number[][];   // row i = sum of rows 0..i, per second
export function runningAverage(v: number[]): number[];         // [i] = sum(v[0..i]) / (i + 1)
export const SKILL_COLORS: string[];
export function skillColor(name: string): string;              // hash into SKILL_COLORS; OTHER → "--muted-foreground"
export function skillLines(series: Record<string, number[]>): { name: string; values: number[]; color: string }[]; // insertion order, OTHER last
```
```svelte
<!-- FightChart.svelte: new props -->
stacked?: boolean                 // ADR-2
mode?: "smooth" | "average"       // ADR-4: "average" = runningAverage, smoothing off
<!-- parts/SkillChart.svelte -->
{ series: Record<string, number[]>; height?: number }   // the Smooth/Average ToggleGroup + FightChart stacked (skillLines)
<!-- FightView.svelte: new prop -->
skillChart?: boolean  // Damage tab: SkillChart from f.series; no party tile, no Healing / Taken / Deaths tabs, no phases, no drag window
```
**Errors & edge cases:** an old run (no `seriesKind`) → `SkillChart` draws its one line (one band); a live run with 1 s of data → one point; a hidden legend entry → the stack is rebuilt without it; an overtake → plot remade, hidden kept by name.
**Tests** (EARS → test):
- `src/domain/timeline.test.ts` "stackSeries", "runningAverage", "skillLines puts Other last", "skillColor is stable and Other is muted"
- live chart grows during the run, opened run shows bands, no Party DPS, switch works, DPS Log unchanged → browser demo (`web-ui`).

**Tasks**
- [x] **T3.1** `stackSeries`, `runningAverage`, `skillColor`, `skillLines` + tests — files: `src/domain/timeline.ts`, `timeline.test.ts`
- [x] **T3.2** `FightChart` `stacked` + `mode` (restack on hidden, raw values in the tooltip, Total row, hidden by name) — files: `src/lib/components/charts/FightChart.svelte` — proves: browser demo, DPS Log chart unchanged
- [x] **T3.3** `SkillChart.svelte`; `FightView` `skillChart`; the live card's chart; opened runs pass `skillChart` — files: `src/ui/parts/SkillChart.svelte`, `FightView.svelte`, `Dummy.svelte` — proves: browser demo

### F4. Compare view
**Interfaces**
```svelte
<!-- Dummy.svelte -->
let view = $state<"list" | "compare">("list");
// Runs header: <Button disabled={pair.length !== 2} onclick={() => view = "compare"}>Compare (2)</Button> + hint "Tick two runs to compare them."
// view "compare": Back · the summary table (today's) · Timeline runs=[A, B] (today's overlaid DPS curves + burst/opener/downtime)
//   · ToggleGroup Run A / Run B → SkillChart of that run · SkillCompare
```
**Errors & edge cases:** a ticked run deleted or un-ticked while in compare (`pair.length < 2`) → back to the list; runs of different lengths → the shorter line ends (FightChart pads); the inline compare card above the list is removed.
**Tests** (EARS → test): button disabled with < 2, opens the view, Back keeps the ticks, overlay and switch visible → browser demo with two demo runs (no new domain logic: the curves are `Timeline`'s).

**Tasks**
- [x] **T4.1** Compare button + view, the inline card removed — files: `src/ui/pages/Dummy.svelte` — proves: browser demo
- [x] **T4.2** CLAUDE.md (dummy.ts `goalChange` / `seriesKind`, `dummy_set_goal`, timeline.ts helpers, FightChart `stacked` / `mode`, `SkillChart`, snapshot `skill_series`) — files: `CLAUDE.md`

## Risks
- Payload grows with a run with no limit → ≈ 11k numbers at 20 min; if `debug.mjs watch` shows it, send `skill_series` every 5th update only (not built now).
- uPlot bands with many series → restacking in `data()` keeps fills simple (each band between two drawn series).

## Build changes
- 2027-01-01, T3.1: `skillLines` resolves hash collisions (a name takes its hashed colour, else the next free one, names in alphabetical order): 9 names hashed into 9 colours often shared one.
- 2027-01-01, review: `dummy_set_goal` returns whether it took the goal; refused (the run had started) = `DummyPlan.nextGoal` for the next arm (`goalAfter`), so this run's timer, save and toast keep its real goal.
- 2027-01-01, review: colours by a session-wide memo in `SkillChart` (`skillLines(series, memo)`: a skill keeps one colour live, saved and on both compare sides) and `keepOrder` (bands keep their places while ranks swap, so the plot isn't remade each swap); FightChart's non-stacked legend toggles back to by place and cleared on a new plot (two compare lines can share a name, and the DPS Log stays as it was).
- 2027-01-01, T4.1: the button reads "Compare (n/2)" (how many are ticked), not "Compare (2)".

## Plan changes
- F1: the meter takes the new goal through `dummy_set_goal` instead of a re-arm (the review: a re-arm could wipe a run that just started and clears the pause guard); the "setup locked while running" criterion dropped (the setup isn't shown while running).
- F4: the overlaid DPS curves already exist (`Timeline` in the compare card, `Dummy.svelte:195`); the player couldn't find the compare. F4 = move it into its own view behind "Compare (2)" and add the Run A / Run B skill chart; `compareCurves` dropped.

## Open questions
None.
