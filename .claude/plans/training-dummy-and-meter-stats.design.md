# Training dummy runs, hit-quality stats, Compare gear lines, drag priorities: design

Status: built · Plan: training-dummy-and-meter-stats.plan.md · Designed: 2027-01-01

## Overview
Four independent features, built smallest first:
- **F1:** a pure `moveTo` plus a Pointer Events grip in `EffectList`.
- **F2:** a pure `pieceLines` pairing two pieces' lines; `PlayerCompare` opens a slot row on them.
- **F3:** the meter forwards the hit-quality counts A2Tools already keeps (`DetailSkillEntry.back/frontal/perfect/double/multi_hit_*`) on skills and rows, on bosses and dummies. The party switch becomes a three-way mode, saved in settings and kept in `MeterState` so it survives the engine starting later.
- **F4:**
  - A companion module `dummy_run.rs` is fed from A2Tools' `append_damage` (one added line next to `combat_activity::hit`, after the friendly / NPC returns and before the dummy DoT hold; actor resolved through `summon_resolver::resolve`, so spirits count as their owner). It keeps your own hits on training dummies with their own time, so a run is cut at the exact millisecond of the limit or at the hit that reaches the goal.
  - The engine sends the run in every update.
  - The app saves finished runs in `dummy-runs.json`, in the DPS Log's record shape plus name, group, goal and notes.
  - The page reuses the DPS Log's fight view, extracted as `FightView.svelte`.

```mermaid
sequenceDiagram
  participant Cap as capture (A2Tools apply_damage)
  participant DR as dummy_run.rs
  participant Eng as engine.rs
  participant Rs as meter.rs (Tauri)
  participant Main as main.ts
  participant App as app/dummy.ts
  participant UI as Dummy.svelte
  UI->>Rs: dummy_arm(id, goal, limit/damage)
  Rs->>Eng: arm
  Cap->>DR: hit(owner,target,mobCode?,skill,dot,dmg,flags,ts)
  Eng->>DR: set_dummies(ids) each tick (every hit target: mob code is a dummy, else HP-reset dummy)
  DR-->>DR: start at first own hit on a dummy, drop hits past start+limit, end at goal
  Eng->>Main: meter-update {..., dummyRun}
  Main->>App: run state "done"/"stopped" (new id) → takeRun; auto-start on → re-arm with a new id
  App->>UI: ui.dummyRuns (+ infra/dummy.ts save)
```

## Decisions
### ADR-1. Where a run is measured
- Options:
  - Rust, from every hit (`dummy_run.rs`, fed by `apply_damage`).
  - TS, from the 200 ms snapshots.
  - TS, from `get_target_details` hit timestamps.
- Chosen: Rust from every hit. Only there does each hit carry its own time and damage together: `hit_timestamps` has times without damage, and the snapshots are 200 ms apart. This gives the exact cut, "only your own damage" and "any dummy" in one place, and it is independent of A2Tools' idle reset (a run never ends on it). The hook sits in `append_damage` before A2Tools' dummy DoT hold (`held_dot_ticks`), so a run counts each DoT tick when it lands, inside the window; the DPS page keeps A2Tools' own rule.
- Consequences:
  - One line added to A2Tools' `combat/data_storage.rs` (`append_damage`), listed in `src-tauri/meter/NOTICE.md`. `new_cast` isn't known there: `dummy_run` counts casts itself with the same 400 ms gap (`CAST_GAP_MS`).
  - The logic lives on a plain `DummyRun` struct (tested directly, no globals in tests); the global is a thin `Mutex<DummyRun>` wrapper. `hit` runs under the storage write lock, so `live` / `set_dummies` never touch storage or the calculator while holding the run's lock.
  - A Time run ends at the first hit past the limit, or `END_GRACE_MS` 1,500 ms after start+limit by the wall clock (hits timed inside the limit can be parsed up to ~1 s late: TCP reordering, NOTICE item 12).
  - `battleTimeMs` of a Time run = the limit (or the last hit's offset when stopped early); of a Damage run = the reaching hit's offset.
  - The first hit may arrive before the engine has tagged the target as a dummy. `dummy_run` keeps your last 3 s of hits on any target while armed, and starts from the first of them on an id the engine tags within that window.

### ADR-2. A run's record and file
- Options:
  - `DummyRun` = `FightRecord` + extra fields, in `dummy-runs.json`.
  - Runs inside `fights.json`, flagged.
  - Save file.
- Chosen: their own file, in the FightRecord shape (the player's answer). It reuses `packFight` / `unpackFight` and the DPS Log's view and compare. The file goes through `savefile.rs` (allow-list += `dummy-runs.json`) like `fights.json`.
- Consequences: not in the export or the Worker. No cap: deleted by hand.

### ADR-3. The opened fight view
- Options: extract `parts/FightView.svelte` from `Fights.svelte` · copy it into the Dummy page.
- Chosen: extract. One view, with props for what differs: notes, back button, no boss HP.
- Consequences: `Fights.svelte` is refactored (behaviour unchanged, checked in the browser pane).

### ADR-4. Filter mode
- Options: engine mode `"all" | "party" | "me"` · filtering in the page only.
- Chosen: the engine mode, replacing `party_only`, so shares are recomputed over the rows kept as `keep_party` does. The overlay follows it as it follows the party switch today, with no new UI there (the player: "the overlay stays the same").
- Consequences: `settings.meterWho` is saved and sent at start; `meter.rs` keeps it in `MeterState` (like `meter_idle`) and applies it when the engine starts, so a call before `meter_start` resolves isn't lost.

## Data model
- `Settings.meterWho: "all" | "party" | "me"` — the DPS page's filter. Migration: `normalize` fills `"all"` when absent or invalid (`save-file.ts` defaults).
- `fights.json`: `FIGHTS_FORMAT` stays 2 (bumping it would leave every saved log packed: `infra/fights.ts:22` unpacks only the current format). `packFight` / `packSkill` spread the record, so `q` passes through; fights without it show "—".
- `dummy-runs.json` (new, `savefile.rs` FILES `[&str; 3]` += it): `{ format: 1, runs: packed DummyRun[] }`. `DummyRun.id` = `String(live.id)` (the app's `Date.now()` at arming); `takeRun` dedups on it.
  - `DummyRun = FightRecord & { name: string; group: string; goal: "time" | "damage"; limitMs: number | null; damageGoal: number | null; notes: string }`.
  - `group` = the group's id = its first run's start time as a string; the group's label = "Group from <date>" of that time.
- Meter update: `MeterUpdate.dummyRun?: DummyRunLive`, and `Target.isDummy?: boolean`.

## Features

### F1. Drag-and-drop priorities
**Interfaces**
```ts
// src/domain/daevanion.ts
// src/domain/bosses.ts moveFavorite generalised: export function moveTo<T>(list: readonly T[], from: number, to: number): T[] in src/domain/order.ts; moveFavorite = moveTo (callers unchanged)
// src/ui/parts/EffectList.svelte — same props; Priorities rows get <button data-slot="grip" aria-label="Drag to reorder">⋮⋮</button>
```
**Errors & edge cases:**
- A drop on the same place → no `onorder` call.
- Esc or a release outside the list → no change.
- One effect only → grip shown but inert.
- Touch and pen go through the same Pointer Events (`setPointerCapture`), as `Bosses.svelte`'s favourite drag does (copied pattern, Esc cancel).
- The drop keeps the keys of other boards: `[...moved, ...order.filter(k => !byKey.has(k))]`, as `move` does today.
- Near the list's top / bottom edge (it scrolls, `max-h-80`) the list scrolls while dragging.

**Tests** (EARS → test):
- Drag moves the effect and re-runs once → `src/domain/order.test.ts` "moveTo moves an item to any index" (+ `bosses.test.ts` still green) + a browser-pane drag check (one `onorder` call).
- Esc / outside = unchanged → a browser-pane check.
- No ↑/↓ buttons; order still in presets → a browser-pane check (presets untouched in code).

**Tasks**
- [x] **T1.1** `moveTo` in `domain/order.ts`, `moveFavorite` delegates to it — files: `src/domain/order.ts`, `order.test.ts`, `bosses.ts` — proves: "moveTo moves an item to any index", bosses tests
- [x] **T1.2** Grip + drop line in Priorities, arrows removed — files: `src/ui/parts/EffectList.svelte` — proves: browser-pane drag on `#daevanion`
- [x] **T1.3** Esc / drop outside cancel — files: same — proves: browser-pane check

### F2. Compare: a gear slot's lines
**Interfaces**
```ts
// src/domain/compare.ts
export type LineKind = "main" | "sub" | "stone" | "skill";
export interface LinePair {
  kind: LineKind; name: string;
  a: string | null; b: string | null; // shown values ("+30", "4.5%"; main = value + extra), null = that side has none
  better: "a" | "b" | null;           // by gearstats' `amount` of the value (main: value + extra); null = equal, not comparable, or one side missing
  added?: { a?: boolean; b?: boolean }; // Philosopher's line
}
export function pieceLines(a: ItemDetail | null, b: ItemDetail | null): LinePair[]; // grouped by kind in that order, paired by the site's stat id (skills by name); godstones and set bonuses left out on purpose (not comparable lines)
// PlayerCompare.svelte: each slot row a button (aria-expanded); open row renders pieceLines + ideal ticks from checkBis per side
```
**Errors & edge cases:**
- Details `undefined` = "Reading…" on that side.
- `null` (failed) = "Not read".
- An empty slot = "—".
- Duplicate ids (two manastones of one stat) are paired in order.
- Skill lines compare by level.

**Tests:**
- Lines paired, higher green, missing marked → `src/domain/compare.test.ts` "pieceLines pairs by name and marks higher / missing", "pieceLines pairs duplicate manastones in order", "pieceLines with one side null".
- Row opens with both pieces' lines, Reading…, "—" → a browser-pane check: Players › "Demo Alt" › Compare › Other "Demora".

**Tasks**
- [x] **T2.1** `pieceLines` + tests — files: `src/domain/compare.ts`, `compare.test.ts` — proves: the three cases
- [x] **T2.2** Slot rows open in `PlayerCompare` (one open at a time, ideal ticks, colours) — files: `src/ui/parts/PlayerCompare.svelte` — proves: browser-pane check
- [x] **T2.3** Reading / Not read / empty states — files: same — proves: browser-pane check with "Demo Broken"-style failures (demo)

### F3. Hit-quality stats + Everyone / My party / Just me
**Interfaces**
```rust
// src-tauri/meter/src/snapshot.rs
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq)] #[serde(rename_all = "camelCase")]
pub struct HitCounts { pub direct: i32, pub back: i32, pub front: i32, pub perfect: i32, pub double: i32, pub multi: i32, pub multi_hits: i32 }
// SkillRow.q / PlayerRow.q: Option<HitCounts> with #[serde(skip_serializing_if = "Option::is_none")] (absent, never null): None on DoTs and off bosses/dummies
impl HitCounts { pub fn add(&mut self, e: &DetailSkillEntry) } // direct += time when !is_dot; back/frontal/perfect/double/multi_hit_count/multi_hit_hits
impl Fight { pub fn keep_me(&mut self) } // only is_you, share 100
// engine.rs: Who { All, Party, Me } replaces party_only; Engine::set_who(&str); Update.who: "all"|"party"|"me" (partyOnly kept = who == "party" for older code paths)
// src-tauri/src/meter.rs: MeterState.who kept and applied in start(), like meter_idle
// the boss-only block runs when target.is_boss || target.is_dummy (Target gets is_dummy, F4 uses it too)
```
```rust
// src-tauri/src/meter.rs
#[tauri::command] pub fn meter_who(app: AppHandle, who: String) // replaces meter_party_only (lib.rs registration swapped)
```
```ts
// src/domain/meter.ts
export interface HitCounts { direct: number; back: number; front: number; perfect: number; double: number; multi: number; multiHits: number }
// SkillRow.q?: HitCounts; PlayerRow.q?: HitCounts; Target.isDummy?: boolean; MeterUpdate.who?: MeterWho
export type MeterWho = "all" | "party" | "me";
export interface HitRates { back: number; front: number; perfect: number; double: number; multi: number }
export function hitRates(q: HitCounts | undefined): HitRates | null; // each / direct; null when no direct hits
export function sumCounts(qs: (HitCounts | undefined)[]): HitCounts | undefined;
export const pctText = (x: number | null | undefined) => string; // "31%" / "—"
// src/infra/meter.ts: meterWho(who) (demo: "me" keeps DEMO_PARTY[0]); src/domain/fights.ts FIGHTS_FORMAT = 3
```
**Errors & edge cases:**
- Older saved fights → `q` absent → "—".
- DoTs → no `q`, left out of the rate (like crit).
- The "Others" row → no `q`.
- "Just me" with no row of yours yet → empty message "No damage from you yet.".
- Meter started before your id is known → "Just me" shows nothing until it is; the empty message says so.

**Tests:**
- Counts sent on boss / dummy → `cargo test -p aion2-meter` "snapshot forwards hit-quality counts" (sum_skills + add_totals on entries with back/perfect/double/multi), "dummy target counts as detailed".
- % of direct hits, "—" → `src/domain/meter.test.ts` "hitRates over direct hits", "hitRates null without direct hits".
- "Just me" = your row at 100% → `cargo test -p aion2-meter` "keep_me keeps only your row at 100%".
- Kept across restarts → `src/domain/save-file.test.ts` "normalize fills meterWho"; `main.ts` sends it at start (browser check via the demo).
- Saved fights keep counts; older fights load → `src/domain/fights.test.ts` "pack/unpack keeps q", "a record without q still loads".

**Tasks**
- [x] **T3.1** Rust `HitCounts` on skills and rows, `Target.is_dummy`, the detailed block on dummies — files: `snapshot.rs`, `engine.rs` — proves: cargo "snapshot forwards hit-quality counts", "dummy target counts as detailed"
- [x] **T3.2** `Who` mode + `keep_me` + `meter_who` command (kept in `MeterState`, applied on start) — files: `engine.rs`, `snapshot.rs`, `src-tauri/src/meter.rs`, `lib.rs` — proves: cargo "keep_me keeps only your row at 100%"; `cargo build`; the overlay following the filter checked with `debug.mjs`
- [x] **T3.3** TS types, `hitRates`, `sumCounts`, `pctText` — files: `src/domain/meter.ts`, `meter.test.ts` — proves: the two hitRates tests
- [x] **T3.4** `q` survives pack/unpack (format unchanged) — files: `src/domain/fights.test.ts` (code only if a test fails) — proves: "pack/unpack keeps q", "a record without q still loads"
- [x] **T3.5** `settings.meterWho` + `meterWho` in infra (demo) + sent at start — files: `domain/types.ts`, `save-file.ts`, `save-file.test.ts`, `infra/meter.ts`, `main.ts` — proves: "normalize fills meterWho"
- [x] **T3.6** UI: three-way toggle on the DPS page; columns Perfect / Double / Multi-hit / Back / Front in the DPS page's player row and skills table and in `PlayerDetail` (DPS Log, Static pulls) — files: `ui/pages/Dps.svelte`, `ui/parts/PlayerDetail.svelte`, `ui/parts/PlayerStats.svelte`, demo data in `infra/meter.ts` — proves: browser-pane check on the demo fight

### F4. Training Dummy section
**Interfaces**
```rust
// src-tauri/meter/src/dummy_run.rs (companion)
pub enum Goal { Time(Option<i64>), Damage(i64) }   // Time(None) = no limit
pub struct Arm { pub goal: Goal, pub id: i64 }     // id = run id from the app (ms), echoed back
pub fn arm(a: Arm); pub fn stop(); pub fn cancel();
pub struct Hit { pub actor: i32 /* owner-resolved */, pub target: i32, pub skill: i32, pub dot: bool, pub dmg: i64, pub crit: bool, pub back: bool, pub front: bool, pub perfect: bool, pub double: bool, pub multi_hits: i32, pub ts: i64 }
pub struct DummyRun { /* all logic; tested directly */ }
impl DummyRun { pub fn arm(&mut self, a: Arm); pub fn stop(&mut self); pub fn cancel(&mut self); pub fn hit(&mut self, h: Hit, me: i32); pub fn set_dummies(&mut self, ids: &[i32]); pub fn live(&mut self, now: i64) -> Option<RunState> }
pub fn hit(h: Hit);                                 // global wrapper; returns at once unless armed/running (one atomic load)
pub fn set_dummies(ids: &[i32]);                    // engine, each tick, computed before taking the run's lock
pub fn live(now: i64) -> Option<RunState>;          // a Time run ends at the first hit past the limit, or at now >= start+limit+END_GRACE_MS
// RunState = raw totals by skill code (damage, hits, crit, q, casts by 400 ms gap) + per_second; the engine turns it into DummyRunLive
// with names (Engine.skills) and icons (snapshot::skill_icon), every skill (no TOP_SKILLS cut)
#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct DummyRunLive {
  pub id: i64, pub state: &'static str /* "armed"|"running"|"done"|"stopped" */, pub start_ms: i64, pub elapsed_ms: i64,
  pub damage: i64, pub hits: i32, pub crit: i32, pub q: HitCounts, pub skills: Vec<SkillRow> /* with q, casts, icons */,
  pub per_second: Vec<i64>, pub target: String, pub buffs: Vec<BuffUp>,
}
// rules: only actor == me; target tagged a dummy; start = first such hit's ts; a hit with ts - start > limit dropped;
// Damage goal: the hit that reaches it ends the run, elapsed = its ts - start; stop() = "stopped" with elapsed = last hit - start;
// cancel() = cleared; the 3 s pre-tag buffer (ADR-1); "done"/"stopped" kept until the next arm or cancel.
// engine.rs: Update.dummy_run = named dummy_run::live(now); set_dummies over every target hit (not the page's selection): mob code is_training_dummy, else data_storage.is_hp_reset_dummy;
//   buffs: live_fight_buffs(first dummy) = the DPS fight's window, shown as approximate ("Buffs (fight)"): the run window isn't tracked by A2Tools
// combat/data_storage.rs append_damage: + one line `crate::dummy_run::hit(Hit{ actor: summon_resolver::resolve(actor_id, &inner.summon_storage), … })` next to combat_activity::hit (NOTICE.md)
```
```rust
// src-tauri/src/meter.rs
#[tauri::command] pub fn dummy_arm(app: AppHandle, id: i64, goal: String, limit_ms: Option<i64>, damage: Option<i64>)
#[tauri::command] pub fn dummy_stop(app: AppHandle)
#[tauri::command] pub fn dummy_cancel(app: AppHandle)
```
```ts
// src/domain/meter.ts
export interface DummyRunLive { id: number; state: "armed" | "running" | "done" | "stopped"; startMs: number; elapsedMs: number;
  damage: number; hits: number; crit: number; q: HitCounts; skills: SkillRow[]; perSecond: number[]; target: string; buffs: BuffUp[] }
// src/domain/dummy.ts
export type Goal = { kind: "time"; limitMs: number | null } | { kind: "damage"; damage: number };
export interface DummyRun extends FightRecord { name: string; group: string; goal: "time" | "damage"; limitMs: number | null; damageGoal: number | null; notes: string }
export const TIME_LIMITS = [null, 30_000, 60_000, 120_000, 180_000, 300_000] as const; // None … 5:00; Custom = parseClock
export function parseClock(s: string): number | null;           // "1:30" → 90_000, "90" → 90_000, bad → null
export function runFrom(live: DummyRunLive, meta: { name: string; group: string; goal: Goal; char: string; gearScore: number | null; combatPower: number | null; job: string; mapId: number | null }): DummyRun;
  // one row (you): damage, dps over elapsed, skills, q, buffs; timeline = perSecond; series {[char]: perSecond}; no hp
export function takeRun(runs: DummyRun[], live: DummyRunLive, meta: …): DummyRun[] | null; // new list when live is done/stopped with an id (String(live.id)) not saved yet, else null
export function nextArm(s: { auto: boolean; group: string | null; now: number; runs: DummyRun[] }): { id: number; group: string; name: string } | null; // after a run is taken: auto on = the next run's id, group (kept or new), name; off = null
export function startGroup(now: number): string;   // "New group" = String(now); Continue = that group's id
export function nextName(runs: DummyRun[], group: string): string;  // "Run N" = runs in the group + 1
export function groupsOf(runs: DummyRun[]): { id: string; startMs: number; runs: DummyRun[] }[]; // newest group first, runs in order; the UI makes the label
export interface SummaryRow { key: string; label: string; a: number | null; b: number | null; diff: number | null; better: "a" | "b" | null; lowerBetter?: boolean }
export function summary(a: DummyRun, b: DummyRun): SummaryRow[]; // DPS, damage, duration (damage goal: lower better), crit, perfect, double, multi, back, front, casts/min
export function packRuns(runs: DummyRun[]): unknown; export function unpackRuns(x: unknown): DummyRun[]; // packFight per run + extras checked
// src/domain/alerts.ts: CHANNELS += { id: "dummy", name: "Training dummy (time up)", sound: ["dummy", "event"], on: true }
// src/infra/dummy.ts: loadRuns(): Promise<DummyRun[]>; saveRuns(runs): Promise<void>; dummyArm / dummyStop / dummyCancel (browser: demo run in infra/meter.ts)
// src/app/dummy.ts: renameRun, setNotes, deleteRun, deleteGroup — pure list → list (tested), the caller sets ui.dummyRuns and calls saveRuns
// src/ui/state.svelte.ts: Tab += "dummy" (Combat: dps, fights, dummy, arena); ui.dummyRuns: DummyRun[] (raw state, replaced), ui.dummyGroup: string | null
// src/ui/parts/FightView.svelte: { f: FightRecord; notes?: Snippet; onback: () => void } — the DPS Log's opened fight, chart without HP when f.hp is absent
// src/ui/pages/Dummy.svelte: setup card, live card (timer, DPS, Stop and save, Cancel, the DPS page's row view of live), runs list by group, opened run (FightView + name/notes), compare (summary table + SkillCompare + Timeline)
// main.ts: on each meter-update, takeRun(...) → save + alert("dummy") when state was "done" (time up / goal), not for "stopped"; then nextArm → dummy_arm; lastSave also awaits the dummy-runs save
```
**Errors & edge cases:**
- Meter not connected → the page says so; Start disabled.
- Browser → a labelled demo run (10 s, scripted hits).
- Your id not known yet (meter started in game) → the status line says "Waiting for your character"; nothing starts.
- Several dummies → all count.
- Another player's hits → ignored.
- Idle reset / Reset button → no effect on `dummy_run` (it keeps its own hits; A2Tools' `flush` clears its dummy ids, so the engine re-tags by mob code).
- A map change during a run → the run continues until the limit. Your id changes on map load; `set_dummies` passes the current `me`, and hits keep counting.
- App closed mid-run → the run is lost (memory only until done). Quit / update: `lastSave` waits for a pending dummy-runs save.
- Meter paused → packets dropped (`engine.rs` pause): hits during a pause don't count; the run's clock goes on.
- Quiet hours / muted → the time-up sound is silenced like every channel (intended: the toast still shows).
- Limit None → only Stop ends it.
- Damage goal never reached → Stop.
- A run already saved (same id) → `takeRun` returns null, so no duplicate on repeated updates.
- Times: all offsets from the run's own first hit; no `===` on absolute meter times; the run id is the app's own `Date.now()`.

**Tests:**
- Auto-start on first dummy hit / armed start → cargo `dummy_run` "starts on first own hit on a dummy", "pre-tag buffer starts at the first hit".
- Only your damage, any dummy → cargo "ignores other players and non-dummies", "counts every dummy", "summon hits count as the owner's".
- Idle reset / pauses never end a run → cargo "a gap longer than the idle reset keeps the run going".
- Exact cut at the limit → cargo "drops hits past start+limit at the ms", "late-parsed hits inside the limit still count (grace)".
- Damage goal ends at the reaching hit → cargo "damage goal ends at the reaching hit".
- Stop saves / Cancel drops → cargo "stop keeps, cancel clears"; `src/domain/dummy.test.ts` "takeRun saves done and stopped once".
- Record fields → `dummy.test.ts` "runFrom builds one row with timeline and q".
- Groups new / continue, names, auto re-arm → `dummy.test.ts` "groupsOf newest first", "nextName counts the group", "nextArm: auto keeps the group, off returns null", "startGroup / continue".
- Rename, notes, delete → `src/app/dummy.test.ts` "rename / notes / delete run / delete group".
- Compare summary signs → `dummy.test.ts` "summary marks better, duration lower is better on damage goal".
- Own file, not export → `dummy.test.ts` "packRuns/unpackRuns round trip, bad entries dropped"; Rust `savefile.rs` test "checked allows dummy-runs.json".
- Sound channel → `src/domain/alerts.test.ts` "dummy channel exists"; toast / sound in `debug.mjs`.
- Page, not connected, demo → a browser-pane check on `#dummy` with the demo run.

**Tasks**
- [x] **T4.1** `dummy_run.rs`: `DummyRun` struct + thin global + tests (start, buffer, filter, summons, cut, grace, goal, idle gap, casts, stop/cancel) — files: `src-tauri/meter/src/dummy_run.rs`, `lib.rs` — proves: the cargo tests above
- [x] **T4.2** Hook in `append_damage` + engine `set_dummies` / named `Update.dummy_run` / buffs + NOTICE entry — files: `combat/data_storage.rs`, `engine.rs`, `src-tauri/meter/NOTICE.md` — proves: cargo test suite green, `replay` of a dummy recording prints the run (manual)
- [x] **T4.3** Tauri commands + `savefile.rs` allow-list — files: `src-tauri/src/meter.rs`, `lib.rs`, `savefile.rs` — proves: cargo "checked allows dummy-runs.json"; `cargo build`
- [x] **T4.4** `domain/dummy.ts` (`parseClock`, `runFrom`, `takeRun`, `nextArm`, `startGroup`, `nextName`, `groupsOf`, `summary`, pack/unpack) + tests — files: `src/domain/dummy.ts`, `dummy.test.ts`, `domain/meter.ts` (`DummyRunLive`) — proves: the dummy.test.ts cases
- [x] **T4.5** Channel `dummy` + sound fallback — files: `src/domain/alerts.ts`, `alerts.test.ts` — proves: "dummy channel exists"
- [x] **T4.6** `infra/dummy.ts` (file + commands + browser demo run) and `app/dummy.ts` — files: `src/infra/dummy.ts`, `src/infra/meter.ts`, `src/app/dummy.ts`, `src/app/dummy.test.ts` — proves: "rename / notes / delete run / delete group"; the demo run shows in the browser
- [x] **T4.7** Extract `FightView.svelte` from `Fights.svelte` (a pure move) — files: `src/ui/parts/FightView.svelte`, `src/ui/pages/Fights.svelte` — proves: browser-pane check of the DPS Log's opened fight
- [x] **T4.7b** `FightView`: the damage chart also without `f.hp` (FightChart's `hp` is optional; no HP axis) — files: `FightView.svelte` — proves: browser check on a record without `hp`
- [x] **T4.8** Wiring: tab `dummy` in Combat after DPS Log, `ui.dummyRuns` load at start, `main.ts` takeRun + alert + nextArm + `lastSave` — files: `ui/state.svelte.ts`, `ui/App.svelte`, `main.ts` — proves: browser check (demo run saved once)
- [x] **T4.9** `Dummy.svelte`: setup (name, Time/Damage switch, limits + Custom, damage input, auto-start switch, Start run, New group, status), live card, runs list by group (Continue, tick two, rename, delete run / group) — files: `src/ui/pages/Dummy.svelte` — proves: browser-pane check
- [x] **T4.10** Opened run (FightView + notes) and Compare (summary table + SkillCompare + Timeline) — files: `Dummy.svelte` — proves: browser-pane check with two demo runs

## Build changes
- 2027-01-01, T4.9: `parseAmount` added to `domain/dummy.ts` (the damage goal typed as "10M" / "500k"); auto-start arms once per page visit when the meter connects, so Cancel stays cancelled.
- 2027-01-01, T4.4: `groupsOf` returns each group's `startMs` instead of a label (the date text is the UI's, the domain stays locale-free).

- 2027-01-01, review: the meter no longer filters rows: `domain/meter.ts` `keepWho` in the DPS page and the overlay (ADR-4 changed: a saved "Just me" emptied the DPS Log's records and the static's uploads). `dummy_run`: a re-arm waits `QUIET_MS` 2 s without your hits; Stop = the time pressed; dummy ids per map; the commands use the global without the engine. `ui.dummyGroup` for New group / Continue with auto-start; the finished run cancelled in the meter when no re-arm follows.

## Risks
- `append_damage` is a hot path (every hit). → The hook returns at once unless a run is armed or running (one atomic load), and the buffer is capped at 3 s of your hits.
- A2Tools' back / front / perfect / double might not match the game's numbers. → An open question; checked on a live fight after F3. The UI only shows the meter's counts.
- `Fights.svelte` refactor regressions. → T4.7 is a pure move, checked in the browser on the demo and on saved fights.
- Skill rows truncated at `TOP_SKILLS` 12. → Runs keep every skill (`dummy_run` aggregates all; no truncation), since the reference lists 14.

## Plan changes
- F3: no `fights.json` format bump (the review: it would break every saved log); counts pass through the current format.
- F4: a run counts DoT ticks as they land (hook before A2Tools' dummy DoT hold); buffs on a run are the DPS fight's window, labelled approximate.
- Filter: DPS page only; the overlay gets no new UI and follows the meter's rows as today. The choice is saved in `settings.meterWho` (today's switch was not kept). The player's answers in the design round, 2027-01-01.

## Open questions
- A2Tools' hit-quality counts against the game (F3 display only; no task blocked).
- The exact ms cut relies on each hit's capture time (`pdp.timestamp()`): packets bundled in one TCP segment share a time. Acceptable, and it is the best the traffic gives (T4.1/T4.2).
