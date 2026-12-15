# Skill cooldown tracker overlay

Status: designed · Design: skill-tracker.design.md · Type: feature · Planned: 2026-12-15

## Problem
The player wants to pick skills to track and see their cooldowns in an overlay on screen (2026-12-15).

## Analysis
- **Today:** the meter sees your own skill uses (`cast_count`, skill ids and icons: `data/i18n/skills/en.json`, `skill_icons.json`);
  overlays are normal always-on-top windows (`meter.rs`, Edit overlays). No cooldown is in the bundled data (the skills table has
  names only).
- **Constraints:** passive traffic copy only (ToS): reading your own casts and a cooldown the server sends is fine; an overlay window,
  never hooks.
- **Decision (2026-12-15):** cooldowns from the game's traffic if it sends them (with the player's cooldown reductions).
- **Recording 2026-12-15 14:14 (Templar, `aion2-packets-1797340462.txt`, one cast each):** the cast record `02 38`
  (`<actor varint> 00 <skill u32> <seq u8> <flags> …`, not parsed by the meter today: it reads `04 38` hits and `06 38` cast ends)
  ends with a varint = the skill's cooldown in ms, already with the player's reduction; 0 for skills without one:
  Battlefield Banner 12450040 → 52,250 (tooltip 53 s) · Noble Armor 12230040 → 104,500 (tooltip "2 min": the game shows
  only minutes past 1 min) · Taunt 12120040 → 21,750 (tooltip 22 s) · Vicious Strike 12010340 → 0. Another player's casts
  carry theirs too (Rushing Smash 14,450, Dark Crush 4,800). No other record in the recording holds a cooldown.
  `01 38 00 00 00 <skill u32>` follows each of your casts with a cooldown (none on Vicious Strike) = probably "cooldown started".
- **Decisions (2026-12-15, round 1):** overlay = a row of skill icons like the hotbar, darkened with the seconds left on
  them; when a skill is ready again its icon flashes briefly, no sound; build now with the value found, the player checks
  in game that the overlay matches. Still open: how the player picks the skills to track.
- **Tooltips** show the base cooldown, without the reduction (the player).

## Features to implement
Ordered: implement top to bottom.

Clarify pass (2026-12-15): times are the capture's local clock, so no server-time shift; a cast seen before the app started
is unknown = shown ready; cooldowns stay across map loads and are cleared only when another character enters the world;
the overlay shows only with at least one skill picked and follows the game like the DPS overlay; resizable in Edit
overlays (`sized_by_hand`, icons scale); the flash lasts about 1 s.

- [ ] **F1. Meter: your casts with their cooldown** (M) — a companion file (`cooldowns.rs`, on the frame tap: no A2Tools file
  changed) reads your own `02 38` casts: skill id, cooldown ms (the last varint), time; the update carries each skill's last
  cast (`cooldowns: [{ skill, castMs, cdMs }]`), cleared on entering the world.
  - Acceptance (EARS):
    - WHEN you cast a skill with a cooldown THE meter SHALL send its id, the cast's time and the cooldown in ms
    - THE meter SHALL ignore other players' casts and casts with cooldown 0
  - Tests: `cargo test -p aion2-meter` on the 4 casts of the 2026-12-15 recording (Banner 52,250, Noble Armor 104,500,
    Taunt 21,750, Vicious Strike none)
  - Depends on: none
- [ ] **F2. Skills seen and picked, per character** (S) — `AppData.skillTracker[name]`: skills seen (id, last cooldown) and
  the picked ones in the order ticked; `domain` computes time left / ready per picked skill (times onto the local clock, never `===`).
  - Acceptance: WHEN a skill is cast for the first time THE app SHALL add it to that character's seen list ·
    THE time left SHALL be cast + cooldown − now, 0 = ready · old saves get an empty tracker (`normalize`)
  - Tests: `src/domain/skill-tracker.test.ts`
  - Depends on: F1
- [ ] **F3. Skill tracker overlay + picker** (M) — window `#skills` (always-on-top like the others, in Edit overlays,
  follows the game like the DPS overlay): a row of the picked skills' icons, darkened with the seconds left, a short flash
  when ready; Settings › Overlays: switch + the seen skills of the character played (icon, name, cooldown) to tick.
  - Acceptance: WHILE a picked skill cools down THE overlay SHALL show it dark with the seconds left · WHEN it is ready
    THE icon SHALL flash briefly · THE picker SHALL list only skills the meter saw that character use
  - Tests: browser pane (`web-ui`, a labelled demo outside Tauri); in game the player checks the timings
  - Depends on: F2

## Deferred
- **D1. Sound when ready** — not wanted now (round 1) · Revisit when the player asks.
- **D2. Cooldown resets / charges** — no record seen yet · Revisit with a recording that has one.

## Open questions
- ~~Does the game send a cooldown start / length on a cast?~~ Yes: the last varint of `02 38` (see Analysis).
- To confirm with a second recording: the value is the real wait (recast as soon as the skill is ready); whether
  something that shortens or resets a cooldown mid-way sends its own record; skills with charges.
