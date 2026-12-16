# Map: Cradle of Nihility (dungeon)

Status: planning · Type: feature · Planned: 2026-12-16

## Problem
A new dungeon, Cradle of Nihility, has no map: the Map page and the radar don't show where you are in it.

## Analysis
- **Today:** a dungeon = one `MAPS` entry in `domain/map.ts` (`dungeon: true`, its ids, a fit) + its picture in `ui/maps.ts` (`src/assets/ncsoft/`); fits from recorded spots matched to the player's screenshots (Ferocious Horn Den: capture times = recording times).
- **Recording 2026-12-16 21:17-21:32 (hard):** map id **600123** throughout; 243 positions, x -47,595…74,046, y -65,623…41,298; screenshots 1-2 = the whole map (start, 21:17:48 / :58), 3-7 zoomed with you on them at 21:19:14, 21:19:55, 21:23:38, 21:24:20, 21:28:32 (positions at those times: (51,650, 39,531), (59,419, 31,144), (-32,495, 3,534), (-33,527, -11,991), (-33,195, -47,707)); start (74,046, 19,484) = the right island's P cluster.
- **Other dungeons:** every difficulty had its own id and one layout (Krao Cave 600001/2/4, Urugugu 600011-13 …).
- **Gap:** no entry for 600123, no picture.

## Decisions
- Name "Cradle of Nihility" (the player's).

## Open questions
- The easy / normal mode's id and whether its layout is the same (the player sends its recording).
