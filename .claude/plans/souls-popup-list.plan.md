# Soul points popup: every pet of a chest / multi-pet combo

Status: ready for implementation · Type: feature · Planned: 2026-11-30

## Problem
Opening a chest of soul points (or killing mobs of several pets in one combo) shows only the last pet in the popup
("+60 soul points · Elite Poisonous Spore Fungen 10/25 · ON FIRE ×12"): the player wants every pet listed, and the popup
to stay a few seconds longer when there are many (2026-11-30, screenshots of a chest giving 5 points to 12 pets).

## Analysis
- **Today:** `domain/soul-pop.ts` `addGain` / `popGains` sum points and keep only the last gain's `label`; `main.ts` (~l.138)
  adds `progress` for the last gain's pet; `ui/SoulsOverlay.svelte` shows the total, that label and progress, combo;
  `src-tauri/src/meter.rs` `souls_popup` = a fixed window `SOULS_SIZE` 220 × 84 × the size setting; content zooms with the height.
- **Gap:** the other pets' names and points are dropped in `addGain`; the window can't hold a list.
- **Constraints:** domain pure + tested; no new dependency; overlay = normal window (ToS).
- **Decisions (2026-11-30):** the window grows, one row per pet (name, +points, progress), all rows; +1 s per pet beyond the
  first, at most +10 s; a single pet = the popup as today.

## Features to implement
- [x] **F1. Per-pet lines in the combo** (S) — `SoulPop.pets` = each pet's points in this combo (merged by pet number,
  first seen first), `progress` per pet filled in `main.ts`; `popShowMs(base, pop)` = base + 1 s per pet beyond the first, ≤ +10 s.
  - Acceptance (EARS):
    - WHEN gains for several pets come within one combo THE popup data SHALL keep every pet with its own points.
    - WHEN two gains are for the same pet THE popup data SHALL add them on one line.
    - THE popup SHALL stay the setting's seconds + 1 s per pet beyond the first, at most + 10 s.
  - Where: `src/domain/soul-pop.ts`, `src/main.ts`. Tests: `src/domain/soul-pop.test.ts`.
  - Depends on: none
- [ ] **F2. The list in the popup window** (M) — from 2 pets the popup lists them (name, +points, progress) under the total;
  the window grows to fit the rows (`souls_popup` `rows`), width and zoom by the size setting; one pet: unchanged.
  - Acceptance (EARS):
    - WHEN the combo has 2 or more pets THE popup SHALL show one row per pet and a window tall enough for all of them.
    - WHEN the combo has one pet THE popup SHALL look as before.
  - Where: `src/ui/SoulsOverlay.svelte`, `src/infra/meter.ts`, `src-tauri/src/meter.rs`. Tests: browser demo (`web-ui`, `#souls`), `cargo build`.
  - Depends on: F1

## Deferred
None.

## Open questions
None.
