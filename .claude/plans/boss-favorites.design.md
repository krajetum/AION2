# Field bosses: favourites, your order, a Map button and a favourites overlay: design

Status: built · Plan: boss-favorites.plan.md · Designed: 2026-12-19

## Overview
Favourites are a saved, ordered list of boss ids. The Field bosses page splits off a Favourites panel at the top, reordered by
press-and-hold drag, and the right column lists favourites first. The meter stops dropping the position the game sends for an up
boss. The app keeps each boss's last seen spot, and the player's screenshots give a bundled spot per boss on the app's map
pictures. A Map button hands a temporary pin to the Map page, which centres on a red skull until the tab changes. A new overlay
window shows the favourites due within 5 / 10 / 15 minutes, or up: the main window computes the tiles once a second and hands
them to Rust, which shows the window only when there is a tile and the game is in front.

```mermaid
flowchart LR
  F["01 91 boss map (pos when up)"] --> R["boss_map.rs BossOnMap.pos → BossTimer.pos"]
  R -->|meter-update| A["app/arena.ts: mergeBosses + takeBossSpots → AppData.bosses / bossSpots"]
  A --> P["Bosses page: favourites, star, drag, Map button"]
  P -->|"ui.mapPin"| M["Map page: skull pin, cleared on tab change"]
  A --> T["main.ts 1 s clock: overlayBosses(favorites, bosses, now, lead)"]
  T -->|"boss_overlay(tiles)"| W["Rust Auto: shown when tiles + switch + game in front"]
  W -->|"boss-overlay event / state"| O["#bossfav BossOverlay.svelte"]
```

## Decisions
### ADR-1. What a favourite is keyed by
- Options: boss id (as `bossAlerts`, `bossNames`) · `mapId:bossId`
- Chosen: boss id as text — the game's WorldMapFieldNamed ids are unique across maps, and the other per-boss settings already use it
- Consequences: one list `AppData.bossFavorites: string[]`

### ADR-2. Where the overlay's tiles are computed
- Options: in the overlay window from the save (reload like `EventsOverlay`) · in the main window, handed to Rust (like the skill picks)
- Chosen: the main window, on its 1 s clock — it has the merged timers (meter + Worker), the names and the favourites; Rust only needs
  "any tile?" for the window's visibility, which a lead time in minutes makes a clock question the overlay can't answer for Rust
- Consequences: commands `boss_overlay(show)`, `boss_tiles(tiles)`, `boss_tiles_state`; event `boss-tiles`; sent only when they change

### ADR-3. Bundled spots: pixels or game units
- Options: pixels on the app's map picture · game units through each map's fit
- Chosen: game units — the screenshot pixels are turned once into game units through the bundled picture's fit (`invertAffine`), so a
  spot lands right also on a map picture the player imported (its own fit), and seen and bundled spots share one shape
- Consequences: `BossSpot = { key: MapKey; x: number; y: number }`; a bundled fit redone later moves those spots with it

## Data model
- `AppData.bossFavorites: string[]` — boss ids in the player's order · migration: `normalize` keeps strings of digits, no duplicates, else `[]`
- `AppData.bossSpots: Record<string, { mapId: number; x: number; y: number; seenMs: number }>` — last position seen in game, by boss id ·
  migration: `{}` when missing; malformed entries dropped
- `AppSettings.bossOverlay: boolean` (false) · `bossOverlayLead: 5 | 10 | 15` (5; any other value → 5)
- `BossTimer.pos?: [number, number, number] | null` (meter; absent from the Worker's timers and old builds); stripped before the
  timers are saved (`app/arena.ts`: it lives in `bossSpots`), so it never reaches the save's `bosses` or the Worker
- `src/assets/boss-spawns.json`: `{ "source": "…", "date": "YYYY-MM-DD", "spawns": { "<bossId>": { "map": "<MapKey>", "x": n, "y": n } } }` (x, y in game units)
- HUD: `{ label: "bossfav", name: "Boss timers", setting: "bossOverlay" }`, last in `HUD_OVERLAYS` and Rust `OVERLAYS`
- The overlay windows are shown by the meter loop: the boss overlay works while the meter runs (as every overlay)

## Features

### F1. Favourites and their order
**Interfaces**
```ts
// src/domain/bosses.ts
export function toggleFavorite(favs: string[], bossId: number): string[];          // add at the end / remove
export function moveFavorite(favs: string[], from: number, to: number): string[];  // indexes in favs
export function favoriteSplit(bosses: BossTimer[], favs: string[], now: number):
  { favorites: BossTimer[]; maps: ReturnType<typeof bossesByMap> };                 // favourites in favs order, out of their maps
export function bossBoard(bosses: BossTimer[], now: number, max = 6, favs: string[] = []): BossTimer[]; // favourites first
export function cleanFavorites(v: unknown): string[];
// src/app/bosses.ts
export function setFavorite(data: AppData, bossId: number): void;
export function reorderFavorite(data: AppData, from: number, to: number): void;
```
UI: a star button (`@lucide/svelte/icons/star`, filled = favourite) at the start of each row; a "Favourites" Panel above the maps with the same table
plus a grip; press 300 ms on a favourite's row → it lifts; moving over another row shows where it lands; release → `reorderFavorite`;
Esc or release outside cancels. Pointer events only (no new dep). `App.svelte` passes `ui.data.bossFavorites` to `bossBoard` and stars them.
**Errors & edge cases:** a favourite with no timer now (map not read since) → listed in Favourites as "not read yet", still movable ·
a click shorter than 300 ms on a row does nothing new · the bell, name and other buttons keep working inside the favourite rows.
**Tests:** `src/domain/bosses.test.ts` "toggleFavorite adds at the end and removes" · "moveFavorite moves an id" · "favoriteSplit takes
favourites out of their maps, in order" · "bossBoard lists favourites first" · `save-file.test.ts` "normalize gives empty boss favourites
and spots" · "favoriteSplit with no favourites gives none" (the panel hides) · browser pane (demo bosses): star, panel, drag.

**Tasks**
- [x] **T1.1** domain + save fields + tests — files: `domain/bosses.ts` (+ test), `types.ts`, `save-file.ts` (+ test) — proves: the tests above
- [x] **T1.2** app + Bosses page star and Favourites panel + right column — files: `app/bosses.ts`, `ui/pages/Bosses.svelte`, `ui/App.svelte` — proves: `npm run check`, browser pane
- [x] **T1.3** press-and-hold drag reorder — files: `ui/pages/Bosses.svelte` — proves: browser pane (Playwright: hold, move, release → new order saved)

### F2. Boss positions
**Interfaces**
```rust
// capture/boss_map.rs
pub struct BossOnMap { pub id: u32, pub up: bool, pub time_ms: i64, pub pos: Option<[f32; 3]> } // read where it was skipped
//   `Eq` dropped from BossOnMap / BossMap (f32); boss_map.rs and field_bosses.rs listed in NOTICE.md's companion files
// engine.rs BossTimer: pub pos: Option<[f32; 3]>   (serde camelCase "pos")
```
```ts
// src/domain/bosses.ts
export function takeBossSpots(spots: AppData["bossSpots"], bosses: BossTimer[]): boolean; // newer seenMs replaces; true if changed
```
**Errors & edge cases:** a down boss has no position → nothing kept · a NaN / huge float → dropped (|v| ≤ 1e6) · Worker timers (no pos)
never erase a spot.
**Tests:** `boss_map.rs` `#[test] reads_an_up_bosss_position` on `boss_map_v1.hex` (Blooming Korin 101007 ≈ (-34622, -36461, 5899)) · `bosses.test.ts`
"takeBossSpots keeps the newest position, ignores timers without one".

**Tasks**
- [x] **T2.1** Rust: position read, `BossTimer.pos` — files: `src-tauri/meter/src/capture/boss_map.rs`, `engine.rs`, `src-tauri/meter/NOTICE.md` — proves: `cargo test -p aion2-meter`
- [x] **T2.2** domain `takeBossSpots` + wiring in `app/arena.ts` (spots kept, `pos` stripped from the saved timers) + `BossTimer.pos` type — files: `domain/bosses.ts` (+ test), `domain/meter.ts`, `app/arena.ts` (+ test "takeMeterData keeps the spot and saves timers without pos") — proves: `npm test`

### F3. Map button with a temporary skull pin
**Interfaces**
```ts
// src/domain/bosses.ts
export type BossSpot = { key: MapKey; x: number; y: number }; // game units
export function spotOf(bossId: number, seen: AppData["bossSpots"], bundled: Record<string, BossSpot>): BossSpot | null;
//   seen first (key = `mapOf(seen.mapId)`, none = skipped), else bundled, else null
// src/ui/state.svelte.ts
ui.mapPin: { spot: BossSpot; name: string } | null
```
Bosses page: a "Map" button per row (disabled with a tooltip when `spotOf` is null). Click → `ui.mapPin = …; ui.tab = "map"`.
Map page: an `$effect` on `ui.mapPin` switches `current` to its key, turns `follow` off, centres on the spot (as `focusPet`), draws a
red skull marker with the name; `App.svelte`: any `ui.tab` change away from "map" sets `ui.mapPin = null`. The map's own "follow
your map id" switch (`Map.svelte:90`) is skipped while a pin is set.
**Errors & edge cases:** the seen map id on no `MAPS` entry and no bundled spot → disabled ("this map isn't drawn in the app") ·
choosing another map in the Map menu keeps the pin but it only shows on its own map.
**Tests:** `bosses.test.ts` "spotOf: seen first, else bundled, else null" · browser pane: Map on a demo boss → Map tab, skull visible,
going to Home and back → no skull.

**Tasks**
- [x] **T3.1** `spotOf` + tests — files: `domain/bosses.ts` (+ test) — proves: test
- [x] **T3.2** `ui.mapPin`, Map button, skull on the Map page (through the shown picture's fit), cleared on tab change, skull icon (`@lucide/svelte/icons/skull`), a demo boss on map 1110 with a `pos` — files: `ui/state.svelte.ts`, `ui/pages/Bosses.svelte`, `ui/pages/Map.svelte`, `ui/App.svelte`, `infra/meter.ts` — proves: browser pane

### F4. Bundled spawn points
**Interfaces**
```ts
// src/domain/bosses.ts
export function loadSpawns(raw: unknown): Record<string, BossSpot>; // shape checked, unknown maps dropped
```
`src/assets/boss-spawns.json` imported by `ui/pages/Bosses.svelte` (and passed to `spotOf`).
**Tests:** `bosses.test.ts` "loadSpawns keeps well-formed spots on known maps" · a file test: the bundled file loads with every entry kept.

**Tasks**
- [x] **T4.1** `loadSpawns` + an empty `boss-spawns.json` + tests — files: `domain/bosses.ts` (+ test), `src/assets/boss-spawns.json` — proves: tests
- [x] **T4.2** fill `boss-spawns.json` from the player's screenshots: the Asmodian world came 2026-12-20 (a composite of 7 game
  map screenshots, `/mnt/user-data/uploads/896adf94-image.png`, skulls with the player's red labels): each screenshot registered to
  `world-map.webp` (OpenCV features + RANSAC, run once in the session: no script or dependency added to the repo), skull centres
  mapped through it to the picture's pixels, then to game units by `invertAffine(BUNDLED_FIT)`, names matched to
  the boss ids by the game's names (the engine's `FIELD_BOSSES` + npc names; a label that matches none is asked) — files:
  `src/assets/boss-spawns.json` — proves: the file test; browser pane on a few bosses. Verteron / Abyss when those screenshots come

### F5. Favourites overlay
**Interfaces**
```ts
// src/domain/bosses.ts
export interface BossTile { bossId: number; name: string; up: boolean; timeMs: number } // timeMs = respawn (due) or since (up)
export const BOSS_LEADS = [5, 10, 15] as const;
export function overlayBosses(bosses: BossTimer[], favs: string[], names: Record<string, string>, now: number, leadMin: number): BossTile[];
//   favourites that are up, or due within leadMin; soonest first (up ones first); a due one whose time passed counts as up
// src/infra/meter.ts
export const bossOverlay: (show: boolean) => Promise<void>;
export const sendBossTiles: (tiles: BossTile[]) => Promise<void>;
export const onBossTiles: (fn: (t: BossTile[]) => void) => Promise<() => void>;   // boss_tiles_state first, then "boss-tiles"; browser: demo tiles
export const onBossOverlay: (fn: (on: boolean) => void) => Promise<() => void>;   // "boss-overlay": the switch turned off from the window / HUD
export function tilesChanged(a: BossTile[], b: BossTile[]): boolean;              // domain: ids, up, or a time moved ≥ 60 s (never ===)
// src/ui/BossOverlay.svelte (#bossfav): 96 px tiles side by side, semi-transparent; grey skull + short name + formatCountdown(timeMs − now),
//   up = red horned skull + "Alive" (as the game's map marks them: grey = dead, red with horns = up; our own drawing, ui/icons.ts)
```
```rust
// src-tauri/src/meter.rs: const BOSSFAV: &str = "bossfav"; last in OVERLAYS; Auto.bossfav (switch), Auto.boss_tiles (Option<Value>),
// Auto.bossfav_any; Visible.bossfav = bossfav && bossfav_any && front (edit: shown); commands boss_overlay(show), boss_tiles(tiles),
// boss_tiles_state; "boss-overlay" emitted like "net-overlay"; sized by hand (Both), default 300 × 110 (three 96 px tiles); capabilities label
```
main.ts: on the 1 s clock, `overlayBosses(...)`; `sendBossTiles` only when `tilesChanged`; startup switch;
`onBossOverlay` saves the switch. Settings › Overlays: a switch + a NativeSelect 5 / 10 / 15 min.
**Errors & edge cases:** no favourites → no tiles, window hidden · a passed respawn never confirmed by a map read stays "Alive" (the
player's choice) · demo in the browser: two labelled demo tiles (one due, one alive).
**Tests:** `bosses.test.ts` "overlayBosses: due within the lead, alive, soonest first, non-favourites left out" · "tilesChanged: a time a
few ms off is the same, 2 min off is a change" · `save-file.test.ts` "bossOverlayLead other than 5/10/15 becomes 5" · `hud.test.ts` labels
order · `cargo test` in meter.rs "the boss overlay shows only with a tile" · browser pane on `#bossfav`.

**Tasks**
- [x] **T5.1** `overlayBosses`, `tilesChanged` + settings fields + tests — files: `domain/bosses.ts` (+ test), `types.ts`, `save-file.ts` (+ test) — proves: tests
- [x] **T5.2** Rust window + commands + visibility test — files: `src-tauri/src/meter.rs` (`OVERLAYS` 7 → 8, `Visible` + both literals, `any()`, `Default` / test `auto()`, the show/hide loop list, `build()`, `sized_by_hand`), `lib.rs`, `capabilities/default.json` — proves: `cargo test`, `cargo build`
- [x] **T5.3** infra + HUD entry + main.ts clock (+ the `page` map of overlay routes) + Settings switch and lead select + `BossOverlay.svelte` + skull icons — files: `infra/meter.ts`, `domain/hud.ts` (+ test), `ui/hud.ts`, `main.ts`, `ui/pages/Settings.svelte`, `ui/BossOverlay.svelte`, `ui/icons.ts` — proves: `npm test`, `npm run check`, browser pane

## Risks
- The drag inside a table row on a laptop touchpad → the 300 ms hold is pointer-based (works with mouse, pen and touch).
- The 12 bytes are x y z f32 in another order → checked against the player's position read near an up boss (replay) before T4.2.
- Overlay tiles every second → sent only when the set changes; the window counts down locally.

## Plan changes
- 2026-12-20: favourites and spots keyed by boss id alone, not `mapId:bossId` (the ids carry their map; `bossAlerts` uses them).

## Review (2026-12-20)
A subagent found: `Eq` on the boss map structs (f32), NOTICE.md's companion list, pixel spots wrong on an imported picture (now game
units), the plan's key, stale countdowns (`tilesChanged` with a 60 s tolerance), no demo boss on a drawn map, `spotOf` via `mapOf`,
icons from Lucide, the full list of Rust places an overlay touches, the fixture that already has positions, `pos` stripped from the
saved timers, two missing tests. All fixed above.

## Build review (2026-12-20)
A subagent review of the branch found: a favourite with no timer hidden and shifting the drag's indexes (now a "Not read yet" row),
the right column's 00:00:00 for a boss past its time ("Should be up" / "—"), the disabled Map button's tooltip (on a span now, with
the cause), `tilesChanged`'s 60 s slack ("Alive" up to 59 s early: 5 s now), duplicate ids across maps (newest read only), the pin
changing the Map page's remembered map, a raw radius. Fixed in `review:` commits. The alive skull keeps the same shape, red and glowing.

## Open questions
- T4.2 (2026-12-20): 23 of the 24 Asmodian bosses placed; one unlabelled skull in the screenshots (east of the Asmodian map's south-east land, map picture ≈ (2488, 2310)) is probably Drakan Battalion Weapon Guruta (111016), the only boss without a label: left out until the player confirms. Verteron and the Abyss: waiting for screenshots.
- The screenshots for Verteron (Elyos) and the Abyss (T4.2 covers the Asmodian world first).
