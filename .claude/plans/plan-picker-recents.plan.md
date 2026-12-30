# Optimizers' character picker: Players' recent characters and a sensible server

Status: ready for implementation · Type: change · Planned: 2026-12-30

## Problem
Out of game, the Daevanion and Gear optimizers' picker lists only characters opened on those two pages, and a typed name is searched on
the first server of the list (Ariel), so a character from another server comes back "not found" (found while testing the app on the
player's PC, 2026-12-30: "Randronirk not found", though the Players page had just opened him).

## Analysis
- **Today:** `src/ui/parts/CharacterPicker.svelte`: `mine` = localStorage `aion2-plan-chars`; `serverShown` = the pick, else the
  in-game server, else `current`'s, else `servers[0]`. The Players page keeps its own recent list, localStorage `aion2-players-recent`
  (`Players.svelte` `RECENT_KEY`), same `Found` shape, cleaned by `domain/players.ts` `cleanRecent`.
- **Gap:** the two lists never meet, and with nothing in game or opened the server falls to the first one.
- **Constraints:** UI only, no save-file change; domain helper tested with `npm test`.
- **Decisions:** list both, merged (the optimizers' first, then Players', no duplicates by `sameCharacter`); the server starts on the
  in-game character's, else the newest character's in the merged list, else the first (the player, 2026-12-30).

## Features to implement
- [ ] **F1. Merged list and the server to start on** (S)
  - Acceptance (EARS):
    - THE picker SHALL list the optimizers' recent characters, then the Players page's, each character once
    - WHEN a character from the merged list is opened THE picker SHALL keep it in the optimizers' list as today
    - THE server select SHALL start on the player's pick, else the in-game character's server, else the opened character's, else the newest listed character's, else the first server
  - Where: `src/domain/players.ts` `mergeRecent(a, b)`; `src/ui/parts/CharacterPicker.svelte`
  - Tests: `src/domain/players.test.ts` "mergeRecent: first list first, no duplicates"; browser check of the picker
  - Depends on: none

## Deferred
None.

## Open questions
None.
