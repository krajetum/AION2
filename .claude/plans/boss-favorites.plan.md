# Field bosses: favourites, your order, a Map button and a favourites overlay

Status: ready for implementation · Type: feature · Planned: 2026-12-19

## Problem
On the Field bosses page the player wants a star on each boss. Starred bosses become favourites and go into a "Favourites"
section above the map sections, in the order the player drags them to (press and hold). Each boss also gets a "Map" button:
it opens the Map page with a temporary red skull pin on the boss's spawn point, gone when the map is left. An overlay (switched on
in Settings) shows the favourites a few minutes before they spawn, semi-transparent like the game's own, a skull with a timer under
it, and "Alive" with a changed icon once up.

## Analysis
- **Today:** `src/ui/pages/Bosses.svelte` = one Panel per map (`bossesByMap`, `domain/bosses.ts:40`), a table per map with the
  bell (`bossAlerts`), name, state; the right column (`App.svelte:290`) lists `bossBoard` (`bosses.ts:31`, due then up, max 6).
  `BossTimer` (`domain/meter.ts:45`) has no position: `capture/boss_map.rs:105` skips the 12 bytes `<x y z f32>` the game sends
  for a boss that is up. The Map page (`ui/pages/Map.svelte`) has world maps for the Asmodian side (`WORLD_MAP_ID`), Verteron
  (1010) and the Abyss (20), with game→pixel fits (`domain/map.ts`).
- **Gap:** no favourites, no order, no position kept for a boss, no way to open the Map at a point.
- **Constraints:** passive read only (the position is in a record the meter already reads); layers domain ← app ← ui;
  `boss_map.rs` is companion code (no A2Tools file touched); positions are game units, mapped with the existing fits.
- **Decisions (2026-12-19):**
  - a starred boss moves to Favourites (not shown in its map's section too); unstar = back in its map;
  - the right column shows favourites first (with a star), then the other next bosses;
  - press and hold then drag reorders, only inside Favourites; the map sections keep their automatic order;
  - spawn points are fixed except Kaira in the Abyss (the player): the app keeps each boss's last position seen (the game sends
    it only while the boss is up and the map is opened); Kaira's moves with each sighting;
  - Map button → the Map page on the boss's map with a red skull pin on that spot; leaving the Map page removes it (memory only);
  - spawn points bundled from the player's screenshots of the game's map (one per zone, boss icon visible): marked by hand on the
    app's map pictures, so the Map button works for every boss marked; a sighting in game (F2) overrides it (Kaira);
    a boss neither marked nor seen: the button is greyed out with a tooltip (nothing guessed);
  - favourites overlay: off by default, Settings › Overlays; lead time a dropdown 5 / 10 / 15 minutes (default 5); each favourite
    due within the lead shows as a skull with its name and countdown, side by side, soonest left; once up, "Alive" in place of the
    timer and the icon changes (skull with crossed swords / flames), until a map read says it is dead;
  - release: PR to beta.

## Features to implement
Ordered: implement top to bottom.

Clarify pass (2026-12-19): a favourite stays "Alive" until a map read says otherwise, even across an app restart (the save keeps
`up`); the overlay tiles are not clickable (the window is dragged only in Edit overlays, like the others); the drag reorder works
with the mouse (press 300 ms, then drag), the star stays a plain click; F4 waits for the screenshots, the rest does not.

- [ ] **F1. Favourites and their order** (M) — `AppData.bossFavorites: string[]` (boss keys `mapId:bossId`, in the player's order);
  a star button on every boss row; Favourites Panel above the maps; press-and-hold drag to reorder inside it; the right column's
  list puts favourites first.
  - Acceptance (EARS):
    - WHEN the player clicks a boss's star THE page SHALL move it to Favourites (last) and remove it from its map's section
    - WHEN the player clicks a favourite's star THE page SHALL put it back in its map's section
    - WHEN the player presses and holds a favourite and drops it elsewhere in Favourites THE order SHALL follow and be saved
    - THE right column SHALL list favourites first, in their order, then the other bosses as today
    - THE Favourites section SHALL not show when there are none; old saves get an empty list (`normalize`)
  - Where: `domain/bosses.ts` (`toggleFavorite`, `moveFavorite`, `favoriteSplit`, `bossBoard` favourites first), `types.ts`,
    `save-file.ts`, `app/bosses.ts`, `ui/pages/Bosses.svelte`, `App.svelte`
  - Tests: `src/domain/bosses.test.ts` (toggle, move, split, board order), `save-file.test.ts`; browser pane (the demo's bosses)
  - Depends on: none
- [ ] **F2. Boss positions** (S) — the meter keeps the `<x y z>` of an up boss (`BossOnMap.pos`), the update's `BossTimer.pos`;
  the app saves each boss's last position (`AppData.bossSpots[mapId:bossId] = { x, y, z, seenMs }`).
  - Acceptance:
    - WHEN the map record holds an up boss THE meter SHALL send its position
    - WHEN a position comes THE app SHALL keep it as that boss's spot (a newer one replaces it: Kaira)
  - Where: `src-tauri/meter/src/capture/boss_map.rs`, `field_bosses.rs` / engine snapshot, `domain/meter.ts`, `domain/bosses.ts`,
    `app/bosses.ts` (or where boss timers are taken)
  - Tests: `cargo test -p aion2-meter` (a frame with an up boss → its position); `bosses.test.ts` (spot kept / replaced)
  - Depends on: none
- [ ] **F3. Map button with a temporary skull pin** (M) — on each boss row; opens the Map tab on the map holding that spot with a
  red skull pin and the boss's name; the pin lives in memory (`ui`) and is cleared when the tab changes away from Map.
  - Acceptance:
    - WHEN the player clicks Map on a boss with a spot THE app SHALL open the Map page on that map, centred on a red skull pin
    - WHEN the player leaves the Map page THE pin SHALL be gone
    - IF the boss has no spot, or its map is not one the Map page draws, THEN the button SHALL be disabled with a tooltip saying why
  - Where: `ui/state.svelte.ts` (`mapPin`), `ui/pages/Bosses.svelte`, `ui/pages/Map.svelte`, `ui/icons.ts` (skull)
  - Tests: browser pane (a demo boss with a spot); `map.ts` reuse for game→pixel
  - Depends on: F2

- [ ] **F4. Bundled spawn points** (S) — `src/assets/boss-spawns.json`: per boss key `mapId:bossId`, the spot on the app's map
  picture (pixels, transcribed from the player's screenshots, dated); `spotOf(boss)` = the seen position (F2) else the bundled one.
  - Acceptance: THE Map button SHALL work for every boss in the file · WHEN a sighting exists THE pin SHALL use it
  - Where: `src/assets/boss-spawns.json`, `domain/bosses.ts`, `ui/pages/Map.svelte` (a pixel spot needs no fit)
  - Tests: `bosses.test.ts` (`spotOf` order), a file shape test
  - Depends on: F2, F3; the screenshots
- [ ] **F5. Favourites overlay** (M) — a new always-on-top window `#bossfav` (in Edit overlays, follows the game like the others):
  semi-transparent, one tile per favourite due within `settings.bossOverlayLead` (5 / 10 / 15 min) or up: skull icon + short name +
  `formatCountdown`; up = "Alive" and the alive icon (original shapes in `ui/icons.ts`); empty = the window hides.
  - Acceptance:
    - WHILE a favourite's respawn is within the lead THE overlay SHALL show its skull, name and countdown
    - WHILE a favourite is up THE overlay SHALL show "Alive" with the alive icon, until a map read says it is dead
    - WHEN no favourite is due or up THE window SHALL hide · THE lead SHALL be a dropdown 5 / 10 / 15 min, default 5
  - Where: `domain/bosses.ts` (`overlayBosses(favorites, bosses, now, leadMs)`), `ui/BossOverlay.svelte`, `src-tauri/src/meter.rs`
    (window `bossfav`, switch, sized by hand), `domain/hud.ts`, `ui/hud.ts`, `infra/meter.ts`, Settings › Overlays, `types.ts` /
    `save-file.ts` (`bossOverlay`, `bossOverlayLead`)
  - Tests: `bosses.test.ts` (`overlayBosses`: lead, alive, order), `hud.test.ts` (labels), `cargo test` (visibility), browser pane
  - Depends on: F1

## Deferred
None.

## Open questions
- Which map ids the Elyos side's bosses come on besides Verteron 1010: a boss on a map the Map page doesn't draw gets the
  disabled button (no guess).
