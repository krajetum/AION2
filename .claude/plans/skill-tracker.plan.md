# Skill cooldown tracker overlay

Status: waiting for a recording · Type: feature · Planned: 2026-12-15

## Problem
The player wants to pick skills to track and see their cooldowns in an overlay on screen (2026-12-15).

## Analysis
- **Today:** the meter sees your own skill uses (`cast_count`, skill ids and icons: `data/i18n/skills/en.json`, `skill_icons.json`);
  overlays are normal always-on-top windows (`meter.rs`, Edit overlays). No cooldown is in the bundled data (the skills table has
  names only).
- **Constraints:** passive traffic copy only (ToS): reading your own casts and a cooldown the server sends is fine; an overlay window,
  never hooks.
- **Decision (2026-12-15):** cooldowns from the game's traffic if it sends them (with the player's cooldown reductions).
- **Needed:** a recording while casting the skills to track a few times each (some with cooldown reduction buffs if possible),
  with the times and each skill's cooldown as the tooltip shows it.

## Features to implement
To be written after the recording.

## Open questions
- Does the game send a cooldown start / length on a cast? Which record?
