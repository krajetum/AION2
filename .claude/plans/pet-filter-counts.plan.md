# Pets: done / total under each map and type filter

Status: built · Type: feature · Planned: 2026-11-30

## Problem
On the Pets page the player wants to see, under each filter chip, how many pets of that section are done out of all of
them (e.g. under "Dungeons": 3/20 = 3 pets at level 3 of the 20 whose soul points drop in dungeons).

## Analysis
- **Today:** `src/ui/pages/Pets.svelte`: three ToggleGroup rows (`seg` snippet, l.89-91): Show (`FILTERS`), Where it drops
  (`WHERE`, `placed` l.36: a pet's maps from its spots, "Dungeons" = any dungeon map, "Chests / Merchant" = no spot), Type
  (`KINDS`, `PET_TYPE`). The pet list = owned pets + every known pet not owned (`rows` l.53-56). Done = `maxed` (`domain/pets.ts`).
  The panel title already shows "N owned · N at level 3".
- **Gap:** no per-section count.
- **Constraints:** UI + a pure helper in `domain/pets.ts`; no new dependency; existing shadcn ToggleGroup.
- **Decisions (2026-11-30):** counts under the map chips and the type chips (not under Show); each chip counts on its own,
  whatever the other filters picked (Dungeons is always all dungeon pets); done = level 3.

## Features to implement
- [x] **F1. Count under each map and type chip** (S) — a small "done/total" line under each chip of the Where and Type rows,
  "All maps" / "All types" included.
  - Acceptance (EARS):
    - THE Pets page SHALL show under each Where and Type chip the pets at level 3 and all pets of that section, as "done/total".
    - WHEN another filter or the search changes THE counts SHALL stay the same.
    - WHEN a pet reaches level 3 (a new collection read or soul points) THE counts SHALL update.
    - THE Show row SHALL have no count.
  - Where: `src/domain/pets.ts` (`tally`), `src/ui/pages/Pets.svelte`.
  - Tests: `src/domain/pets.test.ts` "tally counts pets at level 3 of a section"; browser check with `web-ui` (demo collection).
  - Depends on: none

## Deferred
None.

## Open questions
None.
