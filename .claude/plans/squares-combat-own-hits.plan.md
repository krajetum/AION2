# Skill squares: combat = your own hits

Status: built · Type: bug · Planned: 2026-12-17

## Problem
With "In combat only", some players' squares never hide (v0.3.158). A Cleric has them up all the time.

## Analysis
- **Today:** squares show while `Auto.in_combat` (the DPS idle watch: the shown fight's damage + **heal** + damage taken grow) or `Auto.casting` (any cast of yours within the idle time).
- **Cause (the player's report, a Cleric):** heals grow the fight's total and a healer casts heals and buffs out of combat: both signals stay on.
- **Decision (the player, 2026-12-17):** combat for the squares = only your own activity, never heals or the DPS meter's fight. Chosen signal: a damage hit (damage > 0) you dealt or took (`data_storage::append_damage`, the one place every damage packet passes), within the DPS idle seconds. Casts no longer count (a healer casts out of combat). Idle 0 unchanged (never hides once in combat).

## Features to implement
- [x] **F1. Combat = your hits** (S)
  - Acceptance (EARS):
    - WHEN you deal or take damage (> 0) THE app SHALL count you in combat for the DPS idle seconds.
    - WHILE you only heal, buff or cast without hitting or being hit THE app SHALL hide the squares after the idle seconds.
    - THE DPS overlay SHALL work as before (its own idle watch).
  - Where: `src-tauri/meter/src/combat_activity.rs` (new), `combat/data_storage.rs` (one call, NOTICE.md), `src-tauri/src/meter.rs` (`casting` → `fighting`, `visible`), CLAUDE.md.
  - Tests: `cargo test -p aion2-meter combat_activity`, `cargo test --lib meter::tests`.
