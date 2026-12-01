# Winter mascots: design

Status: built · Plan: winter-mascots.plan.md · Designed: 2026-12-01

## Overview
`scripts/mascots.py --winter` draws a second sheet per class × gender × faction: every frame of the normal sheet with a
Santa hat over the headgear, a knitted scarf instead of the collar, fur trim and mittens, then five winter rows. The app
picks it while the winter theme is on (`settings.winterTheme` and `winterActive`). Cocoa, skates and the snowball throw
are body "acts" (`Body.act`) set by `step` / `throwSnowball`, only in winter; gift and sparkler come through `mood`
(a `gift` cue from today's Advent door, `newYear`), only in winter; the snowman and the snowball's flight are extras
drawn by `scripts/mascot-extras.py` and placed by `Mascot.svelte`, the flight computed by a pure `snowballAt`.
F3: in winter a click on the mascot throws a snowball at it from the nearer window edge; a pure `Snow` state counts the
hits into layers (`snowcover.png` drawn over the mascot), melts them `SNOW_MELT_MS` after the last hit or at once when
shaken, and the mascot throws one back after shaking free.

```mermaid
flowchart LR
  S[settings.winterTheme + winterActive(winterNow(ui.now))] --> W{winterOn}
  W --> SF[sheetFor(job, g, server) + '-winter' when rendering]
  W --> ST[step(…, winter): act cocoa / skate]
  AD[AdventCalendar open(today)] --> CU[cue('gift')] --> MO[mood(winter) → gift]
  NY[newYearShow] --> MO
  CL[click, winter] --> IN[Throw edge → mascot] -->|arrives| HS[hitSnow → layers] --> OV[snowcover overlay]
  HS -->|melt 20 s / shaken| SO[shakeOff → throwSnowball] --> AN
  ST --> AN[animOf(body, mood, winter)]
  MO --> AN
  AN -->|snowball act at SNOWBALL_RELEASE_MS| SB[snowballAt(throw, now, width)] --> UI[Mascot.svelte: ball + splat]
  SL[asleep && winter] --> SM[snowman extra]
```

## Decisions
### ADR-1. One sheet with every row vs a separate winter-rows sheet
- Options: winter sheet = the 12 normal rows (dressed) + 5 winter rows · normal sheet + a small winter-only sheet
- Chosen: one winter sheet with all 17 rows — the clothes must be on every frame (walk, thrown, dizzy…), so the normal rows are redrawn anyway; one background image per mascot as today.
- Consequences: 32 more PNGs (~1 MB); `SHEET_ROWS` stays the normal sheet's 12, `sheetRows(winter)` for drawing.

### ADR-2. Cocoa, skates, throw: where the "now and then" lives
- Options: in `step` (domain, `rand` injected, tested) · in `Mascot.svelte` with timers and flags
- Chosen: `step` and a `Body.act` — testable with a fixed random, and the body already decides idle/walk there; the throw as an act keeps it still and can't fire late.
- Consequences: with `winter` false `step` calls `rand` exactly as today (a test pins it); every state change clears `act`.

### ADR-3. The click in winter (second round, the player's choice)
- How a click works today: pointerup with < 5 px and < 300 ms → `release(body, 0, 420)` = a hop through `air` (~0.47 s).
- Options: each click throws a snowball at it (no hop) · double-click throws, a click hops
- Chosen: each click (winter only) — 15 hits make the snowman; with double-clicks that would be 30 clicks and 30 hops. Outside winter a click hops as today.

### ADR-5. The snow layers: drawn over the mascot vs a row per class
- Options: one class-independent overlay `snowcover.png` (legs / body / head, the mascots share one body shape) · snow rows in every class sheet
- Chosen: the overlay — one 4-frame file; wings and weapons poking out of the snow read as "the mascot in there". The shake-off is the overlay's burst frames over the `dizzy` row's wobble.

### ADR-4. The hat over the class headgear
- Options: Santa hat replaces the headgear top (helm, plume, mitre…) · drawn over it
- Chosen: replaces the top of the head (the helm's cheek guards, the ninja mask and the robin hood's sides stay; hooded heads get the hat over the hood's top), so the class still reads from colours, weapon and face. The preview (T1.3) is where the player judges it.

## Data model
- No `AppData` change: the winter look follows the existing `settings.winterTheme`; nothing saved, nothing shared.
- New files: `public/mascots/<class>-<m|f>-<elyos|asmo>-winter.png` (32, each 288 × 816), `public/mascots/snowman.png` (4 frames, 192 × 48), `public/mascots/snowball-fx.png` (6 frames, 288 × 48), `public/mascots/snowcover.png` (F3: 0 legs, 1 + body, 2 + head (a snowman's face), 3 head blinking, 4-6 the snow bursting off: 7 frames, 336 × 48).
- F3's `Snow` lives in the component (memory only), like the body.

## Features

### F1. Winter sheets + preview
**Interfaces** (`scripts/mascots.py`)
```
python3 scripts/mascots.py [--winter]                                   # batch: every sheet; flags passed to each run
python3 scripts/mascots.py OUT CLASS m|f elyos|asmo [--winter] [--preview]
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]             # batch when ARGS is empty
WINTER = "--winter" in sys.argv
frame(..., prop=None)            # ("mug", sip) | ("skates",) | ("gift", stage) | ("sparkler", t) | ("snowball", stage): drawn last
ORDER_WINTER = ORDER + ["cocoa", "skate", "gift", "sparkler", "snowball"]; assert ORDER_WINTER[:12] == ORDER
→ OUT/<class>-<g>-<faction>-winter.png   (6 cols × 17 rows of 48 px); --preview: DUR for the 5 new rows, GIF over ORDER_WINTER
```
Winter clothes inside `frame()` when `WINTER`: Santa hat (red `#d23a3a`/`#9e2424`, white fur band and pompom, tip
swinging with `hair_wind`/`flap`) in place of the headgear top; knitted scarf (class `r` colour with white stripes) and
a tail behind instead of the collar; white fur trim at the torso hem and cuffs; mittens in the hat red instead of skin
hands. Rows: `cocoa` 6 (mug out, two sips with eyes closed, steam wisps), `skate` 6 (one leg pushing, arms out, blades
under the boots, ice trail), `gift` 6 (box with ribbon, lid off, sparkles, happy), `sparkler` 4 (arm up, sparks around
the tip), `snowball` 6 (scoop, pack, wind up, throw on frame 4: the ball leaves the frame there, the app draws its flight).
`scripts/mascot-extras.py`: `snowman.png` 4 frames (bob, scarf flutter, a blink), `snowball-fx.png` 6 frames (0-1 the
ball spinning, 2-5 the splat).

**Errors & edge cases:** every head kind (plume, helm, witch, mitre, circlet, band, ninja, robin) gets the hat at its top: all 8 classes checked in the 4× sheets at T1.4.

**Tests** (EARS → test):
- Winter sheets keep every normal row in place, then the winter rows → `src/domain/mascot.test.ts` "winter rows come after the normal ones" (rows 0-11 as today, 12-16 winter, `SHEET_ROWS` 12, `sheetRows(true)` 17) + the script's `assert ORDER_WINTER[:12] == ORDER`.
- Other sheets only after the preview is approved → process: T1.3 stops for the player's yes.

**Tasks**
- [x] **T1.1** `mascots.py`: flag parsing (batch with flags), `--winter` clothes in `frame()`, the 5 winter rows, `-winter.png`, preview over `ORDER_WINTER` — files: `scripts/mascots.py` — proves: the 4× sheet and GIF of one class; the normal sheets unchanged (byte-identical for one class)
- [x] **T1.2** `mascot-extras.py`: snowman, snowball-fx — files: `scripts/mascot-extras.py` — proves: their preview
- [x] **T1.3** Preview to the player: Gladiator m elyos (plume helm) + Sorcerer f asmo (witch hat) as GIFs + 4× sheets; stop for the yes
- [x] **T1.4** On the yes: `python3 scripts/mascots.py --winter` + the extras into `public/mascots/` — proves: 32 files at 288 × 816, the extras at 192 × 48 / 288 × 48

### F2. The winter look and moments in the app
**Interfaces** (`src/domain/mascot.ts`; `winterOn` in `src/domain/holiday.ts`)
```ts
export const ANIMS = { ...the 12 as today, cocoa: { row: 12, frames: 6, fps: 4 }, skate: { row: 13, frames: 6, fps: 8 },
  gift: { row: 14, frames: 6, fps: 6 }, sparkler: { row: 15, frames: 4, fps: 10 }, snowball: { row: 16, frames: 6, fps: 10 } };
export const WINTER_ANIMS = ["cocoa", "skate", "gift", "sparkler", "snowball"] as const;
export const SHEET_ROWS = 12;                                    // the normal sheet
export const sheetRows = (winter: boolean) => winter ? SHEET_ROWS + WINTER_ANIMS.length : SHEET_ROWS;
export const EXTRAS = { foe, festival, snowman: { frames: 4, fps: 2 }, "snowball-fx": { frames: 6, fps: 12 } };
export const winterSheet = (sheet: string, winter: boolean) => winter ? `${sheet}-winter` : sheet;  // sheetFor unchanged
// holiday.ts:
export const winterOn = (settingOn: boolean, now: number) => settingOn && winterActive(now);
export const COCOA_CHANCE = 0.05, COCOA_MS = 8_000;            // per pause taken: about once every few minutes
export const SKATE_CHANCE = 0.25, SKATE_SPEED = 80;            // per walk started
export const GIFT_MS = 4_000;
export interface Body { ...; act?: "cocoa" | "skate" | "snowball" }   // "snowball": F3
export type Cue = { kind: "shout" | "cheer" | "sulk" | "gift"; atMs: number };
export interface MoodInput { ...; winter?: boolean; newYear?: boolean }
// mood order: shout > cheer/sulk > cube opened > gift (winter) > sparkler (winter && newYear) > rift > fight > cube in view
export function step(b, dt, now, width, height, size, rand, winter = false): Body;
//   every state change clears act; an act's `until` ends it (back to idle, act cleared)
//   idle→walk (rand() < 0.65 as today): winter → one more rand() after the target's: < SKATE_CHANCE → act "skate", speed SKATE_SPEED
//   a pause taken (walk reached its target, idle re-pause): winter → one more rand() after the pause's own: < COCOA_CHANCE → act "cocoa", until = now + COCOA_MS
//   act "snowball": stays put until `until`
//   winter false: no extra rand() call, act never set
export function animOf(b: Body, m: Anim | null, winter = false): Anim;
//   held/air/land/dizzy first (as today), then the mood, then (winter only) act → its row, else walk / idle
```
`src/ui/parts/Mascot.svelte`:
- `winter = $derived(winterOn(ui.data.settings.winterTheme, winterNow(ui.now)))`; the body's `$effect` keyed on the base `sheet` (unchanged), the drawn image `winterSheet(sheet, winter)`, `background-size` with `sheetRows(winter)` → switching the theme doesn't drop it in again.
- The tick: `step(…, winter)`; `mood({ …, winter, newYear: newYearShow(winterNow(now)) })`; `animOf(b, m, winter)`; the forced idle (mood or asleep) also clears `act`.
- `sleeping && winter` → `snowman.png` beside it: the side with room, the other side from the festival critter when it is there.
`src/ui/parts/AdventCalendar.svelte` `open(day)`: the door was closed and `day === today` → `cue("gift")`.

**Errors & edge cases:**
- Winter theme off mid-act or mid-gift → `animOf(…, false)` and `mood({winter: false})` never give a winter row; `step(…, false)` clears a leftover act on its next state change.
- A mood starts during an act → the mood wins; the tick's forced idle clears the act.
- Asleep → forced idle clears the act: the idle frame, not a mug.
- Grabbed during an act → `grab` clears it.
- Opening an older door, or today's again → no gift.
- Mascot off or no profile → nothing (no sheet), as today.

**Tests** (EARS → test, `src/domain/mascot.test.ts` unless named):
- WHILE winter THE mascot SHALL use its winter sheet; WHEN it ends THE normal one → "the winter sheet while the theme is on" (`winterSheet`, `holiday.test.ts` "winterOn": off on 10 January and with the setting off) + "outside winter no winter row" (`animOf(…, false)` with every act, `mood` with a gift cue and `winter: false` → null)
- WHILE idle THE mascot SHALL now and then drink → "cocoa: a pause in winter, now and then" (fixed rand: < COCOA_CHANCE → cocoa until COCOA_MS; ≥ → none; ends back to idle without act)
- WHILE walking THE mascot SHALL now and then skate → "skates: a walk in winter, faster" (act skate, moves SKATE_SPEED·dt, act cleared at the target)
- IF the winter theme is off THEN none → "outside winter: no act and the same rand calls" (a recorded rand sequence: same bodies and call count as before)
- WHEN today's door opens THE mascot SHALL unwrap a gift → "a gift cue: unwraps for GIFT_MS in winter" + browser check of today's door
- WHILE the New Year fireworks show THE mascot SHALL hold a sparkler → "sparkler on New Year, under the alerts"
- WHILE asleep (winter) a snowman → browser check `?season=winter` with `SLEEP_MS` lowered by hand for the check (not committed)
- A mood keeps priority → "a mood stops cocoa and skates" (`animOf` with a mood)

**Tasks**
- [x] **T2.1** `ANIMS` winter rows, `SHEET_ROWS` 12, `sheetRows`, `winterSheet`, `EXTRAS`; `winterOn` in holiday.ts — files: `mascot.ts`, `holiday.ts`, their tests
- [x] **T2.2** `Body.act`, `step(…, winter)` cocoa / skate, `grab` clears, `animOf(…, winter)` — files: same — proves: cocoa, skates, outside-winter, mood-priority tests
- [x] **T2.3** `gift` cue, `winter` / `newYear` in `mood` — files: same — proves: gift, sparkler, gating tests
- [x] **T2.4** `Mascot.svelte` (winter image, acts, sparkler, snowman) and `AdventCalendar.svelte` (gift cue) — browser checks `?season=winter`, `?season=newyear`

### F3. Snowballs at the mascot: the snowman build-up
**Interfaces** (`src/domain/mascot.ts`)
```ts
export const SNOW_PER_LAYER = 5, SNOW_LAYERS = 3, SNOW_MELT_MS = 20_000, SHAKE_OFF_MS = 900;
export const SNOWBALL_MS = 600, SNOWBALL_RELEASE_MS = 400, SNOWBALL_SPEED = 520; // its throw row; the ball leaves on frame 4
export const EXTRAS = { ..., snowcover: { frames: 7, fps: 8 } };
export interface Snow { hits: number; lastHitMs: number; shakeUntil: number }   // shakeUntil 0 = not shaking
export const noSnow = (): Snow => ({ hits: 0, lastHitMs: 0, shakeUntil: 0 });
export const layersOf = (s: Snow) => Math.min(SNOW_LAYERS, Math.floor(s.hits / SNOW_PER_LAYER));
export const hitSnow = (s: Snow, now: number): Snow;            // +1 hit, lastHitMs = now (ignored while shaking off)
export const shakeOff = (s: Snow, now: number): Snow;           // layers on: shakeUntil = now + SHAKE_OFF_MS, hits 0; none: noSnow()
export function snowTick(s: Snow, now: number, shaken: boolean, mood: boolean, winter: boolean):
  { snow: Snow; throwBack: boolean };
//   !winter or a mood → noSnow() (snow gone at once, no throw); shaken (countShakes ≥ SHAKES_DIZZY on release) or
//   now - lastHitMs ≥ SNOW_MELT_MS with hits → shakeOff (fewer than 5 hits: just noSnow); shakeUntil passed → noSnow()
//   and throwBack = true when layers were on
export const snowStuck = (s: Snow) => layersOf(s) > 0 || s.shakeUntil > 0;   // no walk, skate, cocoa (forced idle)
export const throwSnowball = (b: Body, now: number): Body | null; // on the ground (idle/walk) → idle, act "snowball", until now + SNOWBALL_MS; else null
export interface Throw { atMs: number; from: { x: number; y: number }; to: { x: number; y: number } }
export function snowballAt(t: Throw, now: number): { x: number; y: number; frame: number; done: boolean } | null;
//   SNOWBALL_SPEED px/s on a shallow arc from → to (frames 0-1), then splat frames 2-5 at `to` (~330 ms; done = arrived), then null
export const incoming = (b: Body, size: number, width: number, now: number): Throw; // from the nearer edge, at chest height, to its chest
```
`src/ui/parts/Mascot.svelte`:
- pointerup, a click, `winter` → no hop: `throws.push(incoming(body, …))`; outside winter `release(…, 0, 420)` as today.
- each tick: each throw's `snowballAt`; the first tick it is `done` (arrived) → `snow = hitSnow(snow, now)` and a short flinch (`shake` ±2 px for 150 ms); finished throws dropped; drawn as `snowball-fx.png` (mirrored when coming from the right).
- `snowTick(snow, now, shakenOnRelease, !!m, winter)`; `throwBack` → `throwSnowball(body)` (if not on the ground: when it lands, within 2 s); the snowball act at `SNOWBALL_RELEASE_MS` → a `Throw` from its hand to the edge it faces.
- `snowStuck(snow)` joins the forced idle (as mood / asleep); while shaking off the anim is `dizzy` (the wobble) with the burst frames.
- the overlay: `<i class="mascot-extra">` `snowcover.png` over the mascot (same box, mirrored with it): frame `layersOf - 1` (head: 2, blinking now and then 3), shaking: 4-6.
- release with shakes ≥ `SHAKES_DIZZY` → shaken = true for that tick (also dizzy, as today).

**Errors & edge cases:**
- Clicks while snowballs are in flight → each counts when it lands; more than 15 → stays a snowman, the melt timer restarts.
- Hits during the shake-off → ignored (`hitSnow` while `shakeUntil`).
- Dragged / thrown while covered → the snow stays (unless shaken); stuck again once landed.
- A mood (alert, cube, rift, fight, gift, sparkler) or the theme ending → snow gone at once, no throw back.
- Fewer than 5 hits and 20 s without one → the count resets silently.
- Asleep → never while covered (input within 20 s), and the melt comes first.

**Tests** (EARS → test, `src/domain/mascot.test.ts`):
- WHILE winter, WHEN clicked THE app SHALL throw a snowball that hits it → "incoming: from the nearer edge to its chest" + "snowballAt: flies, arrives (done once), splats, then null" + browser check; outside winter the hop = `release` (existing test)
- WHEN 5/10/15 hits THE layers → "layers: one per 5 hits, at most 3"
- WHILE covered SHALL not walk / skate / drink → "snowStuck while covered or shaking off"
- WHEN shaken THE snow SHALL fall off → "snowTick: shaken → shake-off, then none and a throw back"
- WHEN 20 s without a hit THE mascot SHALL shake it off; fewer than 5 hits resets → "snowTick: melts 20 s after the last hit; under 5 hits just resets"
- WHEN shaken free THE mascot SHALL throw one back → "throwBack after the shake-off" + "throwSnowball only on the ground"
- IF a mood or the theme ends THEN snow off → "snowTick: a mood or the theme's end clears it, no throw back"

**Tasks**
- [x] **T3.1** `mascot-extras.py`: `snowcover.png` (7 frames) — proves: its preview over a mascot frame
- [x] **T3.2** `Snow`, `layersOf`, `hitSnow`, `shakeOff`, `snowTick`, `snowStuck` — files: `mascot.ts`, `mascot.test.ts`
- [x] **T3.3** `throwSnowball`, `Throw`, `snowballAt`, `incoming` — files: same
- [x] **T3.4** `Mascot.svelte`: clicks throw in winter, hits, overlay, stuck, shake-off, throw back — browser check `?season=winter`

## Risks
- The hat hiding a class's look → the preview gate (T1.3) before any other sheet.
- `step`'s rand order changing existing behaviour → no extra `rand()` call when `winter` is false; a test pins it.
- Bigger download: ~1 MB of PNGs, only the one in use loaded.

## Plan changes
- 2026-12-01 (the player's yes): the double-click throw replaced by F3: in winter each click throws a snowball AT the mascot, 5 hits a layer up to a snowman, shaken or 20 s → it shakes free and throws one back. F2's double-click criterion removed from the plan.

## Open questions
None.

## Build changes
- 2026-12-01, T3.3: `outgoing` (its throw back to the edge it faces) added next to `incoming`; `flightMs` / `arrived` added after the review (a hit counts even when a hidden window skipped the splat).
- 2026-12-01, T3.4 (review): the throw back waits until it is on its feet again (a shake leaves it dizzy first) instead of 2 s; the mascot waits for the ball (`until` = the flight + 0.5 s); skates fall back to walking speed outside winter.
