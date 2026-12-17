# Skill and buff squares: in combat only or permanent: design

Status: built · Plan: skill-squares-combat.plan.md · Designed: 2026-12-16

## Overview
`Auto` gets `in_combat` (set by the idle watch: `Step::Active` → true, `Step::Idle` → false; never touched by the DPS overlay's own show / hide) and `skills_combat` (the mode). `visible().skills` adds `&& (!skills_combat || in_combat)`. The app sends the mode with `skill_overlay_mode(combat)` at start and on change.

## Decisions
### ADR-1. Which flag is "in combat"
- Options: the DPS overlay's `wanted` · a new `in_combat` from the same idle watch
- Chosen: `in_combat` — `wanted` is cleared by the DPS overlay's hide button and set when it is turned on.

## Data model
- `settings.skillOverlayMode: "combat" | "always"` — default `"combat"`; `normalize`: anything else → `"combat"`.

## Interfaces
```rust
#[tauri::command] pub fn skill_overlay_mode(app: AppHandle, combat: bool);
```
```ts
export const skillOverlayMode = (combat: boolean) => Promise<void>; // infra/meter.ts
```
UI: a ToggleGroup "Show: In combat only / Permanent" under the switch.

## Tests
- `meter::tests::skill_squares_follow_combat_when_asked` (visible: combat mode hides out of combat, shows in, edit shows, always mode shows)
- `meter::tests::idle_watch_sets_combat` (Active → in_combat, Idle → false)
- `save-file.test.ts` default and a bad value → "combat"

## Tasks
- [x] **T1.1** Rust flag, mode, command + tests — files: `src-tauri/src/meter.rs`, `lib.rs`
- [x] **T1.2** setting, infra, main, Settings control + test — files: `types.ts`, `save-file.ts`, test, `infra/meter.ts`, `main.ts`, `SkillPicker.svelte`
- [x] **T1.3** CLAUDE.md

## Build changes
- 2026-12-16, review: in boss mode (the meter's default) the fight's rows stay empty against trash mobs and in PvP, so the idle watch alone saw no combat there: a cast of yours (`cooldowns::last_own_cast_ms`, any skill incl. basic attacks) within the idle time counts too (`Auto.casting`, `casting()`). Squares are built hidden before the first fight (`sync(app, on, show)`), not mid-fight. Paused: combat frozen as it was (the meter reads nothing while paused).
