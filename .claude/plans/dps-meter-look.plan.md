# DPS meter: a new look for the overlay and the page

Status: designed · Type: change · Planned: 2026-12-30 · Design: dps-meter-look.design.md

## Problem
The player likes the look of another meter's overlay (two screenshots, 2026-12-30: "In combat", the fight's time, Odyle energy, a lock;
the target's row with a red bar behind the name that shrinks with its HP, "25.893 / 119.700" and "21,6%"; each player with the class
icon, the name and the CP next to it, then DPS per second). Not a copy ("non deve essere uguale uguale"), but those elements, on the
overlay and on the DPS Meter page.

## Analysis
- **Today:** `src/ui/Overlay.svelte` (31 lines): header = target name, `clock`, Reset, Hide; a thin HP bar with %; rows = class icon,
  `displayName`, DPS/s, share %, a bar (`style.css` `.ov-*`, the legacy layer). The page = `src/ui/pages/Dps.svelte`.
  The meter already sends what the new look needs: `Fight.target` (`name`, `maxHp`, `currentHp`), `battleTimeMs`, `PlayerRow.combatPower`
  (the game sends it only for you and your party: others have 0), `odyle` (`basic`, `charged`). "In combat" exists only in Rust:
  `meter.rs` `Auto.fighting` (you dealt or took damage within the DPS idle seconds, `combat_activity.rs`, the skill squares' rule), not in
  `MeterUpdate`. The overlay is moved by its `data-tauri-drag-region` header; Edit overlays moves it too (`EditFrame`).
- **Gap:** the layout, no "in combat", no lock, no CP, no total damage on the overlay.
- **Constraints:** an overlay is a normal always-on-top window (no game hook); passive capture only; UI in English; move the touched
  `.ov-*` rules out of the legacy `style.css` (CLAUDE.md); no new dependency.
- **Decisions (the player, 2026-12-30):** both the overlay and the page; header = In combat / Out of combat, the fight's time, Odyle
  energy, a lock, Reset and Hide; the target row for any target (mobs too, the training dummy in the picture); rows = CP next to the name,
  DPS/s, share %, the class-coloured bar, total damage; the lock = the overlay can't be dragged, its buttons stay clickable, clicked again
  to unlock; "in combat" = you dealt or took damage recently (the skill squares' rule); the page gets the same target block on top and CP
  next to names in its table.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. "In combat" in the meter's update** (S)
  - Acceptance (EARS):
    - THE meter update SHALL carry `fighting` = you dealt or took damage within the DPS idle seconds (the same value as `Auto.fighting`)
    - WHILE the meter has no capture or no game THE update SHALL say not fighting
    - WHILE the meter is not connected THE header SHALL say why (the meter's status text) instead of the combat text
    - THE browser demo SHALL send `fighting` (true during its demo fight)
  - Where: `src-tauri/src/meter.rs` (added to the emitted value), `src/domain/meter.ts` `MeterUpdate.fighting?`, `src/infra/meter.ts` demo
  - Tests: `cargo build`; a `meter.test.ts` case for the text helper (F2); browser check of the demo
  - Depends on: none

- [ ] **F2. The overlay's new look** (M)
  - Acceptance (EARS):
    - THE overlay header SHALL show "In combat" (red mark) or "Out of combat", the fight's time, Odyle energy as "basic (+charged)" when known, a lock button, Reset and Hide
    - WHILE a target is known THE overlay SHALL show its row: the name over a red bar as wide as its HP left, "current / max" and the % left (one decimal; the app's number format, "119,700")
    - THE player rows SHALL show the class icon, the name, the CP next to it when the game sent one (none for players outside your party), total damage, DPS/s and share %, over the class-coloured bar; you highlighted as today
    - WHEN the lock is on THE overlay SHALL not move by dragging its header (Edit overlays still moves it), and the lock button SHALL show it locked; a click turns it off again; the choice is kept on this PC (localStorage `aion2-overlay-locked`, off by default)
    - THE healing / damage taken views SHALL keep working with the same layout
  - Where: `src/ui/Overlay.svelte`, its styles moved from `src/style.css` into the component; `src/domain/meter.ts` (formatting helpers: HP line, CP text, Odyle text); the lock in localStorage `aion2-overlay-locked`, owned by the overlay window
  - Tests: `src/domain/meter.test.ts` "hpLine / cpText / odyleText"; browser check of `#overlay` with the demo fight
  - Depends on: F1

- [ ] **F3. The page's target block and CP** (S)
  - Acceptance (EARS):
    - THE DPS Meter page SHALL show the same target block on top (in combat, time, the red HP bar with name, current / max and %)
    - THE page's table SHALL show the CP next to each name when the game sent one
  - Where: `src/ui/pages/Dps.svelte` (the block as a shared component with the overlay, `src/ui/parts/`)
  - Tests: browser check of the DPS page with the demo fight
  - Depends on: F2

## Deferred
None.

## Open questions
None.
