# Mascot facing + more cocoa

Status: built · Type: bug · Planned: 2026-12-01

## Problem
The player: "the mascot walks backwards". And the cocoa never showed up for him.

## Analysis
- **Today:** `scripts/mascots.py` draws the mascot facing right (the app mirrors it with `scaleX(dir)`), but every part that trails
  behind is drawn on the right, the side it walks towards: the Gladiator's plume, the Ranger's hood point, the Assassin's headband
  knot and scarf tail, the Chanter's band knot (and top knot), the Sorcerer's witch-hat tip, the winter Santa hat's tip and
  pompom, and the cape's flutter. The weapon and the fight's strike are on the right, the front, as they should be.
- **Root cause:** those parts were placed at `hx0 + k` / `+ hair_wind` from the start (before winter); the Santa hat's tip made it obvious.
- Cocoa: `COCOA_CHANCE` 5% per pause ≈ once every 3-4 min of free wandering, never asleep (5 min without input in the window).
- **Decisions (2026-12-01):** move the trailing parts to the back (mirrored about the head / body), in every sheet (normal +
  winter, 64 files); the rest unchanged. Cocoa 15% a pause, and always when it wakes up (winter).

## Features to implement
- [x] **F1. Trailing parts at the back** (S) — `mascots.py`: plume, hood point, knots, scarf tail, band knot, top knot,
  witch-hat tip, Santa tip + pompom, cape flutter mirrored to the back; all 64 sheets redrawn.
  - Acceptance (EARS): WHEN the mascot walks THE parts that trail SHALL be behind it; THE weapon SHALL stay in front.
  - Tests: the 4× walk frames of every class checked; rows/sizes unchanged (288 × 576 / 288 × 816).
- [x] **F2. More cocoa** (S) — `COCOA_CHANCE` 0.15; `wakeCocoa` when it wakes up in winter.
  - Acceptance (EARS): WHILE winter THE mascot SHALL drink in about 15% of its pauses; WHEN it wakes up (winter, on the ground, no mood, no snow) THE mascot SHALL drink.
  - Tests: `mascot.test.ts` "cocoa on waking"; the cocoa test with the new chance.

## Deferred
None.

## Open questions
None.
