# Skill and buff squares: in combat only or permanent

Status: built · Design: skill-squares-combat.design.md · Type: feature · Planned: 2026-12-16

## Problem
The player wants an option for the skill / buff squares overlay: shown only in combat, or always (permanent).

## Analysis
- **Today:** the squares show while the switch is on, something is picked and the game is in front (`meter.rs` `Auto::visible`, `skills`); the meter loop shows / hides them (`skill_squares::sync` / `hide`). The DPS overlay's activity watch (`idle_step`: a fight "moves" while damage, healing or damage taken grow; idle after `settings.dpsIdleSeconds`, 0 = never) already knows combat.
- **Gap:** no combat flag for other overlays: `Auto.wanted` is the DPS overlay's (its hide button clears it).
- **Constraints:** never Win32 window calls while holding `auto`; edit mode shows every overlay that is on.
- **Decisions:** combat ends like the DPS meter (its idle seconds, same setting); squares hide with the fight even if a cooldown or buff still runs; default "In combat only" for everyone (the player's choice); with idle 0 the fight never ends, so they stay once a fight started.

## Features to implement
- [x] **F1. Combat-only squares** (S)
  - Acceptance (EARS):
    - WHILE "In combat only" is set and no fight moves THE app SHALL hide the squares (kept open, hidden).
    - WHEN the fight moves (damage, healing or damage taken grow) or you cast anything THE app SHALL show them; WHEN the DPS idle time passes with no growth THE app SHALL hide them.
    - WHILE "Permanent" is set THE app SHALL show them as today.
    - WHILE Edit overlays is open THE app SHALL show them in either mode.
    - THE setting SHALL default to "In combat only" and be in the skill / buff panel of Settings › Overlays.
  - Where: `src-tauri/src/meter.rs` (`Auto.in_combat`, `skills_combat`, `visible`, `skill_overlay_mode` command), `src/domain/types.ts` / `save-file.ts` (`settings.skillOverlayMode`), `infra/meter.ts`, `main.ts`, `ui/parts/SkillPicker.svelte`.
  - Tests: `cargo test` meter.rs tests (visible with / without combat, edit, idle step sets combat), `npm test` save-file default, browser pane for the control.
  - Depends on: none
