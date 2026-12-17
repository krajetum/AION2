# Map: Cradle of Nihility (dungeon)

Status: built · Type: feature · Planned: 2026-12-16

## Problem
A new dungeon, Cradle of Nihility, has no map: the Map page and the radar don't show where you are in it.

## Analysis
- **Today:** a dungeon = one `MAPS` entry in `domain/map.ts` (`dungeon: true`, its ids, a fit) + its picture in `ui/maps.ts` (`src/assets/ncsoft/`); fits from recorded spots matched to the player's screenshots (Ferocious Horn Den: capture times = recording times).
- **Recording 2026-12-16 21:17-21:32 (hard):** map id **600123** throughout; 243 positions, x -47,595…74,046, y -65,623…41,298; screenshots 1-2 = the whole map (start, 21:17:48 / :58), 3-7 zoomed with you on them at 21:19:14, 21:19:55, 21:23:38, 21:24:20, 21:28:32 (positions at those times: (51,650, 39,531), (59,419, 31,144), (-32,495, 3,534), (-33,527, -11,991), (-33,195, -47,707)); start (74,046, 19,484) = the right island's P cluster.
- **Other dungeons:** every difficulty had its own id and one layout (Krao Cave 600001/2/4, Urugugu 600011-13 …).
- **Recording 2026-12-17 00:40 (normal, 50 s):** map id **600122**, entrance on the very spot of the hard one (74,046, 19,484, 10,026): one layout.
- **Gap:** no entry for 600122 / 600123, no picture.

## Decisions
- Name "Cradle of Nihility" (the player's). One entry, ids 600122 (normal) and 600123 (hard): one layout (same entrance). No id guessed for a mode not recorded (600121 likely; added when seen).
- Picture: the player's two whole-map screenshots (2026-12-16 21:17:48 / :58) joined; fit from the 5 zoomed screenshots' marker vs the recorded positions + the entrance.

## Features to implement
- [x] **F1. Cradle of Nihility on the Map page** (S)
  - Acceptance (EARS):
    - WHILE you are in map 600122 or 600123 THE Map page SHALL show the Cradle of Nihility picture with your marker where the game's map puts you (within ~2% of the picture's width at the 5 screenshot spots).
    - THE dungeon SHALL be listed in the Map menu's Dungeons tab as "Cradle of Nihility".
  - Where: `src/domain/map.ts` (`NIHILITY_FIT`, `NIHILITY_MAP_IDS`, `MAPS`), `src/ui/maps.ts`, `src/assets/ncsoft/cradle-of-nihility-map.webp`, `domain/arena.ts` `KNOWN_MAPS` (names 600122/600123), CLAUDE.md.
  - Tests: `npm test` `map.test.ts` (the fit puts the 5 recorded spots on their screenshot markers; ids on the entry; `mapLabel`); browser pane (the Map page with the picture).
  - Depends on: none

## Open questions
- None blocking.

## Build notes
- 2026-12-17: the picture = screenshots 1 and 2 joined 523 px apart (OpenCV SIFT, scale 1.000, no rotation), blended across the overlap; the zoomed ones (3-7) matched 1:1 (scale 1.000); the arrow's centre read by hand; fit residuals ≤ 12 px. `isMapKey` was a hard-coded list (the new map couldn't be picked in the Dungeon select): now any `MAPS` key, tested.
- 2026-12-17 12:51: a third difficulty, **600121** (the player's recording), entrance at (73,790, 19,740), 360 units from the hard one's: the same layout, added to the entry.
