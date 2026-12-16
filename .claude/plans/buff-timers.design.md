# Buff timers in the skill overlay: design

Status: built · Plan: buff-timers.plan.md · Designed: 2026-12-16

## Overview
A new meter module keeps the timed abnormals on you now (from the records `capture::abnormal` already parses) and the
engine sends them as `Update.buffTimers`, named and with icons like the DPS Log's buffs. The app files each buff seen on
the character into `SkillList.buffs` (apart from `seen` skills); a picked buff joins the one ordered `picked` list as
`BUFF_ID + abnormal`, so it gets a square window like a skill (same labels, snapping, linking, size). The picker shows
two sections. A buff square shows the time left while the buff is on, a dimmed icon while it is not, and the stack count.

```mermaid
flowchart LR
  A[abnormal records 2a/2b/2c 38, 33 36] --> B[buff_timers.rs observe]
  B --> C[engine Update.buffTimers]
  C --> D[main.ts takeSkillBuffs]
  D --> E[SkillList.buffs / picked]
  E --> F[SkillPicker Buffs section]
  E --> G[skill_picks -> skill_squares.rs windows]
  C --> H[SkillSquare.svelte buff view]
```

## Decisions
### ADR-1. How buff picks sit next to skill picks
- Options: one `picked` list with buffs as `BUFF_ID` (1,000,000,000) + abnormal id · a second list `pickedBuffs` with `buff-<id>` windows
- Chosen: one list — the player's choice (2026-12-16): squares, labels (`skill-<id>`: `skill_base` leaves ids ≥ 20,000,000 alone), snapping and order need no change.
- Consequences: the pick path is i64 in Rust and number in TS: no overflow; `isBuff(id) = id >= BUFF_ID`; `skill_base` leaves such ids alone.

### ADR-3. A buff is its name
- Options: by abnormal id · by id merged per skill · by name
- Chosen: by name — the player's choice (2026-12-16, review finding): nine-digit buff ids carry the applying skill's specializations (a respec would kill the tick) and one buff has several ids (Frenzy: 9). `buffKey(name)` = `BUFF_ID` + FNV-1a of `trackerKey(name)` mod 100,000,000: the seen map's key and the pick id.
- Consequences: two different buffs with one name are one square (as the DPS Log's "one name"); a hash clash between two names is possible but very unlikely.

### ADR-2. Local end time
- Options: `end` as is (server = local clock) · local ends from the records' own lengths
- Chosen (review): a fresh add (`2a 38`, or `2b 38` restarted) ends at `now + length`; a renewal moves the kept end by `end_new − end_old`; only an instance never seen (self record, a renewal of one from before) uses `end − gap`, the gap = server start − now of the latest fresh add (0 before one, over 10 min ignored).

## Data model
- `SkillList.buffs?: Record<string, SeenBuff>` (by `buffKey(name)` as text, ADR-3) — `SeenBuff { name; icon?; lengthMs; lastMs }` · migration: `cleanSkillTracker` reads it when present (malformed entries dropped), else left absent (created on the first buff); `trim` keeps the newest `MAX_SEEN` buffs and drops picks of buffs no longer seen.
- `SkillList.picked`: unchanged type; may now hold `BUFF_ID + id`.
- Meter update (TS `MeterUpdate.buffTimers?: BuffTimer[]`): `{ abnormal, name, icon?, endMs, lengthMs?, stacks }` (no start: `lengthMs` from fresh adds only).

## Features

### F1. Your timed buffs in the meter
**Interfaces**
```rust
// src-tauri/meter/src/buff_timers.rs
pub struct Timer { pub abnormal: u32, pub skill: u32, pub end_ms: i64, pub length_ms: Option<i64>, pub stacks: u32 }
pub fn observe(frame: &[u8], me: i32, now_ms: i64);
pub fn snapshot(now_ms: i64) -> Vec<Timer>;
// snapshot.rs
#[serde(rename_all = "camelCase")] pub struct BuffTimer { pub abnormal: u32, pub name: String, pub icon: Option<String>, pub end_ms: i64, pub length_ms: Option<i64>, pub stacks: u32 }
// engine.rs Update
pub buff_timers: Vec<crate::snapshot::BuffTimer>  // buffs::buff_name / buff_icon
```
**Errors & edge cases (review fixes):** your id = the self record's entity (`Listed own`), trusted at once (position::me lags until the next update; until a self record, `me` from the caller); the self record replaces the list; stacks capped by `abnormal::stack_limits` (newest kept); expired instances pruned on snapshot; `length_ms` sent only from fresh adds (a renewal keeps the start: its length grows); the inner struct is `OnYou`, the sent one `snapshot::BuffTimer`; passive (no end) or > 3 h or hidden → ignored; changed record without restart → end moves, offset not re-measured; a record that doesn't parse → ignored.
**Tests** (EARS → test):
- added / changed timed abnormal listed with local start/end → `buff_timers::tests::a_buff_on_you_counts_down_and_ends`
- removed or past its end → `removed_and_passives`, `a_buff_on_you_counts_down_and_ends`
- self record replaces the list; stacks once with latest end → `stacks_show_once_with_the_latest_end_and_a_new_map_starts_over`, `the_self_record_lists_what_is_on`
- offset → `a_buff_on_you_counts_down_and_ends` (300 ms ahead)
- real frame → `executor_from_the_recording` (2026-12-15 19:5x, you = 175)

**Tasks**
- [x] **T1.1** module + tests — files: `meter/src/buff_timers.rs`, `meter/src/lib.rs` — proves: `cargo test -p aion2-meter buff_timers`
- [x] **T1.2** fed from the tap, sent in `Update.buffTimers`, `replay` prints `BUFF:` — files: `tap.rs`, `engine.rs`, `snapshot.rs`, `examples/replay.rs` — proves: replay of the 2026-12-15 recording prints Executor

### F2. Buffs seen and picked per character
**Interfaces**
```ts
export const BUFF_ID = 1_000_000_000;
export const isBuff = (id: number) => id >= BUFF_ID;
export interface BuffTimer { abnormal: number; name: string; icon?: string | null; endMs: number; lengthMs?: number | null; stacks: number }
export interface SeenBuff { name: string; icon?: string; lengthMs: number; lastMs: number }
export interface SkillList { seen: Record<string, SeenSkill>; buffs?: Record<string, SeenBuff>; picked: number[] }
export function takeBuffs(lists: Record<string, SkillList>, name: string, buffs: BuffTimer[]): boolean;
export function buffOf(timers: BuffTimer[], pickId: number): BuffTimer | undefined;
// picksOf: a buff pick → { skill: BUFF_ID + id, name, icon }
// app/skill-tracker.ts: takeSkillBuffs(data, profileName, timers): boolean
```
**Errors & edge cases:** no profile name → nothing; a buff seen again with the same length → kept in memory, no save; old saves without `buffs` → `{}`.
**Tests:** `skill-tracker.test.ts` "takeBuffs files a buff once and saves only on news", "picks hold skills and buffs in one order", "cleanSkillTracker keeps buffs and drops bad ones", "buffOf finds the buff of a pick".

**Tasks**
- [x] **T2.1** domain: types, `buffKey`, `takeBuffs`, `buffOf`, `picksOf`, `trim` (keeps buff picks of seen buffs), `cleanSkillTracker` — files: `domain/skill-tracker.ts`, test — proves: the tests above + "a buff pick survives takeCasts and a reload"
- [x] **T2.2** app + main: `takeSkillBuffs` on each real update, `MeterUpdate.buffTimers` type — files: `app/skill-tracker.ts`, `domain/meter.ts`, `main.ts`

### F3. Buffs section in the picker
**Interfaces:** `SkillPicker.svelte`: `seenSkills`, `seenBuffs` derived; two lists under "Skills" / "Buffs" headings, each with its hint; `pick(id)` unchanged.
**Errors & edge cases:** no buff seen yet → "No buff seen on X yet: …"; demo → one labelled demo buff (`demoSeen`, `infra/meter.ts` demo update carries `buffTimers`).
**Tests:** browser pane (`web-ui`): both sections, ticking the demo buff shows #n.
**Tasks**
- [x] **T3.1** picker sections + demo buff — files: `ui/parts/SkillPicker.svelte`, `ui/skill-tracker.ts`, `infra/meter.ts`

### F4. Buff squares
**Interfaces:** `SkillSquare.svelte`: `isBuff(base)` → `timer = buffOf(buffTimers, base)`; on = `timer && timer.endMs > now`; text = `cdText(endMs - now)`; class `off` (grayscale, opacity .4) when not on; stack badge when `stacks >= 2`.
**Errors & edge cases:** the buff never seen this session → dimmed; label route `#skill-\d+` already matches.
**Tests:** browser pane `#skill-<BUFF_ID+demo>`: on with time, then dimmed; stacks badge.
**Tasks**
- [x] **T4.1** square view — files: `ui/SkillSquare.svelte`
- [x] **T4.2** CLAUDE.md + plan status — files: `CLAUDE.md`, plan, design

## Risks
- Server clock gap wrong on the first add (lag) → off by the latency only (tens of ms), next add re-measures.
- Many short procs flood the seen list → `MAX_SEEN` trims; only ticked ones get squares.

## Build changes
- 2026-12-16, review: no start sent (`lengthMs` instead); the caller's id counts beside the self record's; server-only ends use the gap as of each snapshot; exact ends survive a self record; pushed-out stacks dropped; the applying skill remembered per buff (one name); `takeBuffs` one entry per name per update (no save loop).

## Plan changes
- Buffs keyed by name (ADR-3), the player's yes 2026-12-16.

## Open questions
None blocking (which Frenzy id is the Templar's: the picker shows the game's own).
