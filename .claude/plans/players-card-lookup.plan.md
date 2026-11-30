# Players: "Gear and stats" from a card searches forever

Status: built · Type: bug · Planned: 2026-11-30

## Problem
Clicking "Gear and stats" on a player card (Arena kill history, Arena matches, Static members) opens the Players page,
which shows "Searching the region's servers…" forever and never opens the player (the player's report, 2026-11-29: S3CU, Fregion).

## Analysis
- **Today:** `PlayerCard.svelte:39` / `guild/Members.svelte:47` set `ui.lookup` and switch to Players; `Players.svelte:139`
  runs `search()` while the component's script is still being initialised. `search()` reads `pickingCompare` (line 99),
  declared with `let` only at line 157.
- **Root cause:** temporal dead zone. `search()` sets `searching = true`, then throws
  "Cannot access 'pickingCompare' before initialization" (seen as a page error in the browser demo, 2026-11-30); the async
  function's rejection is dropped (`void search()`), so `searching` is never reset and no request is ever sent. The search
  itself works: the official search answered at once in the same page. "My character" and "Search" run after the script is
  initialised, so only card lookups break. Introduced with Compare's "Other" picking.
- **Constraints:** UI only; no new dependency; layers unchanged.
- **Decisions:** the player asked to finish the fix (2026-11-30).

## Features to implement
- [x] **F1. Start a card's search after the page's state exists** (S) — move the `if (asked) …search()` start to the end of
  the script, after every declaration it reads.
  - Acceptance (EARS):
    - WHEN a player card's "Gear and stats" opens the Players page THE page SHALL search that name on that server and open the profile.
    - THE Players page SHALL not throw while starting a card's search.
  - Where: `src/ui/pages/Players.svelte`
  - Tests: browser check with `web-ui` (Arena kill history with the demo player "Demo Alt" → "Gear and stats" → the profile opens, no page error); `npm run check`.
  - Depends on: none

## Deferred
- **D1. Page requests waiting behind background lookups** — a page search reusing a cached background request still waits
  in the background queue (`infra/armory.ts` `kept`); not the cause here · Why later: not seen to break anything yet ·
  Revisit when: a profile is slow to open from a long kill history.

## Open questions
None.
