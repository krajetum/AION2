# Skill cooldown tracker overlay: design

Status: building · Plan: skill-tracker.plan.md · Designed: 2026-12-15

## Overview
The meter reads your own cast records `02 38` (a companion file on the frame tap, no A2Tools file touched) and keeps
each skill's last cast with the cooldown the server put at its end. Each `meter-update` carries them with the skill's
name and icon. The main window records every skill seen per character in the save file and keeps the player's picks;
a new always-on-top window `#skills` shows the picked skills as hotbar-like icons, dark with the seconds left, with a
short flash when ready.

```mermaid
flowchart LR
  F["02 38 frame (tap)"] --> C["meter cooldowns.rs: last cast per skill (ids, times)"]
  C --> S["Engine::update: cooldowns[] + name (SkillLookup), icon"]
  S -->|meter-update| M["main.ts → app/skill-tracker.ts takeCasts → AppData.skillTracker (seen)"]
  M --> P["Settings › Overlays picker (picked)"]
  P -->|"skill_picks command: kept in Rust + skill-picks event"| O["#skills overlay window"]
  S -->|meter-update| O
  O --> D["domain/skill-tracker.ts timeLeft / justReady"]
```

## Decisions
### ADR-1. How the overlay window learns the picks
- Options: reload the save every 30 s like `EventsOverlay` · a Tauri event from the main window + one load at start · picks kept in Rust like the soul popup's last combo
- Chosen: kept in Rust — the main window calls `skill_picks(picks)` on every change and whenever the played character changes; Rust keeps them (`Auto`) and emits `skill-picks`; a window made later asks `skill_picks_state` (as `souls_popup_state`). A tick shows at once, a new window is never empty
- Consequences: one command pair + one event; no save read in the overlay

### ADR-2. Which character's list
- Options: by the meter profile's name · by the sidebar's selected character
- Chosen: the meter profile's name (the character in game), lowercased like `keep.ts` `charKey` without the server — the casts are that character's; no profile = nothing recorded, the overlay shows nothing
- Consequences: an alt with the same name on another server shares the list (rare, accepted)

## Data model
- `AppData.skillTracker: Record<string, SkillList>` — key = character name lowercased · `SkillList = { seen: Record<string, SeenSkill>, picked: number[] }`,
  `SeenSkill = { name: string; icon?: string; cdMs: number; lastMs: number }` (key = skill id as text) · migration: `normalize` sets `{}` when missing or
  not an object; `cleanSkillTracker` drops malformed entries, `picked` ids not in `seen`, keeps at most `MAX_SEEN` 200 skills per character
  (oldest `lastMs` dropped). In the export like the rest of the save.
- `AppSettings.skillOverlay: boolean` (default false), `HUD_OVERLAYS` gets `{ label: "skills", name: "Skill cooldowns", setting: "skillOverlay" }`.
- `MeterUpdate.cooldowns?: Cooldown[]` (new, optional: old builds and the demo without it).

## Features

### F1. Meter: your casts with their cooldown
**Interfaces**
```rust
// src-tauri/meter/src/cooldowns.rs (companion code)
#[derive(Debug, Clone, Serialize, PartialEq)] #[serde(rename_all = "camelCase")]
pub struct Cast { pub skill: u32, pub cast_ms: i64, pub cd_ms: u32 }
pub fn observe(frame: &[u8], me: i32, now_ms: i64);   // in tap::install
pub fn snapshot() -> Vec<Cast>;
// engine.rs: Engine gets `skills: SkillLookup` (kept in `new` and `offline` next to `npcs`); Engine::update maps each Cast to
// snapshot::Cooldown { skill, name: skills.lookup_skill_name(skill as i32), icon: snapshot::skill_icon(skill as i32), cast_ms, cd_ms }
// (serde camelCase) = the update's `cooldowns`, as souls get their mob names there
fn parse_cast(frame: &[u8]) -> Option<(i32 /*actor*/, u32 /*skill*/, u32 /*cd ms*/)>; // `<len> 02 38 <actor varint> 00 <skill u32> …`, cd = last varint
```
`02 38` = `<actor varint> 00 <skill u32> <seq u8> <flags u8> …` ending with a varint (the last byte < 0x80 and the bytes before it ≥ 0x80);
kept only when actor = `position::me()` (≠ 0) and cd in 1..=3,600,000. One entry per skill (the last cast wins). Your entity id
changes on every map load, so nothing is cleared then; the map is cleared on `11 56` (entering the world: login or character select,
as `missions.rs`). Not tied to `Engine::reset` (the DPS idle reset). The cooldown = the trailing varint: checked on the recording's
flag 00 (Banner, Noble Armor) and flag 02 (Taunt, with a target and place) frames and on another class's casts (Rushing Smash,
Dark Crush); a frame whose trailing bytes don't form a varint is dropped.
**Errors & edge cases:** `me` 0 (meter started in game, no self record yet) → casts ignored until known · a frame too short / no trailing varint → ignored · cd 0 (Vicious Strike) → not kept · other players' casts → ignored.
**Tests** (EARS → test):
- WHEN you cast a skill with a cooldown THE meter SHALL send id, cast time and cd → `cooldowns.rs` `#[test] reads_your_casts_cooldown` (the 2026-12-15 frames: Banner 52,250, Noble Armor 104,500, Taunt 21,750)
- THE meter SHALL ignore other players' casts and cd 0 → `#[test] ignores_others_and_no_cooldown` (Vicious Strike frame, actor a717's Rushing Smash frame)
- map load (another `me`) keeps them, `11 56` clears → `#[test] kept_across_map_loads_cleared_on_entering_world`

**Tasks**
- [x] **T1.1** `cooldowns.rs` with `parse_cast`, `observe`, `snapshot` + the three tests (frames copied from the recording as hex) — files: `src-tauri/meter/src/cooldowns.rs`, `lib.rs` (mod), `src-tauri/meter/NOTICE.md` (companion file listed) — proves: the tests above
- [x] **T1.2** wire it: `tap::install`, `Engine.skills` (new + offline), update field `cooldowns` with names and icons; `replay` prints `COOLDOWN: name cd` — files: `tap.rs`, `engine.rs`, `snapshot.rs` (`Cooldown`), `examples/replay.rs` — proves: `cargo run -p aion2-meter --example replay -- <the recording>` lists Battlefield Banner 52250, Noble Armor 104500, Taunt 21750; `cargo build`

### F2. Skills seen and picked, per character
**Interfaces**
```ts
// src/domain/skill-tracker.ts (pure)
export interface Cooldown { skill: number; name: string; icon?: string | null; castMs: number; cdMs: number }
export interface SeenSkill { name: string; icon?: string; cdMs: number; lastMs: number }
export interface SkillList { seen: Record<string, SeenSkill>; picked: number[] }
export const MAX_SEEN = 200;
export const FLASH_MS = 1_000;
export const trackerKey: (name: string) => string;                       // trim + lowercase
export function takeCasts(lists: Record<string, SkillList>, name: string, casts: Cooldown[]): boolean; // adds / updates seen; true if changed
export function cdText(ms: number): string;                               // "1:45" from 60 s, whole seconds under, rounded up
export function togglePick(list: SkillList, skill: number): void;       // add at the end / remove
export function timeLeft(c: Cooldown | undefined, nowMs: number): number; // max(0, castMs + cdMs − now); undefined = 0
export function justReady(c: Cooldown | undefined, nowMs: number): boolean; // 0 ≤ now − (cast + cd) < FLASH_MS
export function cleanSkillTracker(v: unknown): Record<string, SkillList>;
// src/app/skill-tracker.ts
export function takeSkillCasts(data: AppData, profileName: string | undefined, casts: Cooldown[] | undefined): boolean;
export function setSkillPick(data: AppData, name: string, skill: number): void;
```
`takeCasts` updates `cdMs` (the reduction can change) and `lastMs` only on a newer `castMs`, so the same cast in every 200 ms update saves nothing; a real cast saves once.
**Errors & edge cases:** no profile → nothing recorded · demo meter (`u.demo`) → never recorded (as `gameMissions`) · cast older than the app start = still shown with its time left (it comes with its own time) · cast time and `now` are both this machine's clock (the capture's), so plain arithmetic is fine; no `===` on times anywhere.
**Tests:** `src/domain/skill-tracker.test.ts`
- WHEN a skill is cast for the first time THE app SHALL add it → "takeCasts adds a new skill to that character, under the lowercased name"
- resent unchanged cast → "takeCasts changes nothing for the same cast"
- time left → "timeLeft is cast + cooldown − now, 0 once ready" · "justReady only within FLASH_MS after ready" · "cdText: 1:45, 59, 1"
- old saves → `save-file.test.ts` "normalize gives an empty skill tracker" · "cleanSkillTracker drops picks not seen"

**Tasks**
- [x] **T2.1** domain + tests — files: `src/domain/skill-tracker.ts`, `.test.ts`, `types.ts` (`skillTracker`, `skillOverlay`), `meter.ts` (`MeterUpdate.cooldowns`), `save-file.ts` (+ test) — proves: the tests above
- [x] **T2.2** app use cases + `main.ts` feeds each real meter update (not `demo`) into `takeSkillCasts` (saved through `act` only when it changed) — files: `src/app/skill-tracker.ts`, `src/main.ts` — proves: `npm test` (`app/skill-tracker.test.ts` "no profile records nothing"), `tsc`

### F3. Skill tracker overlay + picker
**Interfaces**
```ts
// src/infra/meter.ts
export const skillOverlay: (show: boolean) => Promise<void>;          // invoke("skill_overlay")
export const sendSkillPicks: (picks: SeenPick[]) => Promise<void>;    // invoke("skill_picks"); browser: a local in-page channel
export const skillPicksState: () => Promise<SeenPick[]>;              // invoke("skill_picks_state")
export const onSkillPicks: (fn: (p: SeenPick[]) => void) => Promise<() => void>; // "skill-picks"
export const onSkillOverlay: (fn: (on: boolean) => void) => Promise<() => void>; // "skill-overlay" (window closed / tray / HUD → the switch saved)
export interface SeenPick { skill: number; name: string; icon?: string }
// src/ui/SkillsOverlay.svelte (#skills): the played character's picks in order; per icon timeLeft → dark + seconds
//   (`cdText`: "1:45" from 60 s, whole seconds under, rounded up), justReady → flash class; nothing picked = empty
// src/ui/parts/SkillPicker.svelte (Settings › Overlays): switch + the played character's seen skills (icon, name, cd "52 s"), Checkbox each
```
```rust
// src-tauri/src/meter.rs: const SKILLS: &str = "skills"; in OVERLAYS; Auto.skills; `skill_overlay(show)` like `net_overlay`;
// visible while the game is in front (like net); sized_by_hand → Both; default size 260 × 56 in build();
// `skill_picks(picks)` keeps them in Auto + emits "skill-picks"; `skill_picks_state`; "skill-overlay" emitted like "net-overlay";
// Visible gets `skills` (visible(), any(), Default, the test literal at the end of meter.rs); capabilities/default.json gets the label
```
**Errors & edge cases:** browser (`npm run dev`) → the demo update carries 3 labelled demo cooldowns; the picker shows the demo profile's skills from them in memory (`ui/skill-tracker.ts` `demoSeen`, never saved, as the season page's demo) (the browser's `#skills` page shows the three demo skills; it is its own page, the picker's ticks can't reach it) · no profile / nothing picked → the window shows nothing (transparent) · a picked skill never cast this session → shown ready · Edit overlays shows its frame even when empty.
**Tests:**
- WHILE cooling down dark + seconds · WHEN ready flash → browser pane `web-ui` on `#skills` with the demo cooldowns (and `domain` tests of F2)
- THE picker SHALL list only skills seen → browser pane: Settings › Overlays lists the demo profile's seen skills
- `hud.test.ts` new "the skill cooldowns overlay is last, as in meter.rs OVERLAYS" (labels order) + the existing layout tests pass

**Tasks**
- [x] **T3.1** Rust window `skills` (last in `OVERLAYS`) + commands `skill_overlay`, `skill_picks`, `skill_picks_state` + follow-game visibility + `sized_by_hand` + `skill-overlay` emit — files: `src-tauri/src/meter.rs`, `lib.rs` (commands), `src-tauri/capabilities/default.json` — proves: `cargo build`, `cargo test` (meter.rs tests with the new `Visible` field)
- [x] **T3.2** infra + demo cooldowns + `main.ts` route `#skills`, startup switch, `onSkillOverlay`, picks sent on change and on character change; `hud.ts` entry (last) + test — files: `src/infra/meter.ts`, `src/main.ts`, `src/domain/hud.ts` (+ test), `src/ui/hud.ts`, `src/ui/skill-tracker.ts` — proves: `npm test`, `tsc`
- [x] **T3.3** `SkillsOverlay.svelte` — files: `src/ui/SkillsOverlay.svelte`, `src/app.css` (flash keyframes) — proves: browser pane on `#skills`
- [x] **T3.4** `SkillPicker.svelte` in Settings › Overlays — files: `src/ui/parts/SkillPicker.svelte`, `src/ui/pages/Settings.svelte` — proves: browser pane, `npm run check`

## Risks
- The trailing varint is not the cooldown for some skill kinds (charges, toggles) → the player checks in game (plan decision); D2 covers resets/charges.
- A patch renumbers `02 38` → the overlay goes quiet, nothing breaks; update with the other opcodes.
- `me` unknown when the app starts mid-game → casts ignored until the next self record; same limit as souls/gather.

## Plan changes
None.

## Build changes
- 2026-12-15, T1.2: the replay lists Noble Armor and Taunt but not Battlefield Banner: the recording starts mid-game and the
  meter learns your id (`position::me`, from A2Tools' `local_player_id`) only after 10.4 s, the design's "me unknown" case.
  Kept as designed. (`01 38 00 00 00 <skill>` follows only your own casts with a cooldown: a possible fallback, not built.)
- 2026-12-15, T3.2: `picksOf` (domain, tested) builds the picks sent to the overlay; in the browser `onSkillPicks` gives the demo
  skills directly (the overlay is its own page, an in-page channel can't reach it). `hud.test.ts`'s settings fixture gets the new switch.

- 2026-12-15, code review: the window shows only with a skill picked (`Auto.skills_picked`, from `skill_picks`), as the plan's
  clarify pass says; a recast with the same cooldown is not saved (only a new skill or another cooldown); `parse_cast` needs the
  `01` that ends the field before the cooldown in every cast seen.

## Review (2026-12-15)
A subagent found: clearing on `me` changes would wipe cooldowns on every map load (now `11 56`); `Engine::reset` is the idle DPS
reset (no longer used); names need the engine's `SkillLookup` (names added in `Engine::update`); `MeterUpdate` is in `meter.ts`;
the browser checks needed demo picks; T3.1's missing files (capabilities, `Visible`, test literal, emit); `NOTICE.md`; picks resent
on character change and kept in Rust for a new window. All fixed above.

## Open questions
- Whether a cooldown reduction proc or reset sends its own record (D2) — no task depends on it.
