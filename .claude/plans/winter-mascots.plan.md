# Winter mascots: hats, scarves, cocoa, skates and snow

Status: designed · Design: winter-mascots.design.md · Type: feature · Planned: 2026-12-01

## Problem
With the winter theme on (1 December - 6 January) the player wants the mascots dressed for the season and a few winter
moments: a Santa hat and winter clothes, a steaming mug now and then when idle, skates instead of walking now and then,
plus his picks of the other ideas offered (2026-12-01).

## Analysis
- **Today:** `scripts/mascots.py` draws one sheet per class × gender × faction (`public/mascots/<class>-<m|f>-<elyos|asmo>.png`,
  48 px frames, rows = `ORDER` = `ANIMS` in `src/domain/mascot.ts`); `sheetFor` picks it; `mood` / `animOf` choose the row;
  `asleep` after `SLEEP_MS` 5 min without input; `ui/parts/Mascot.svelte` draws it over the window (only it takes the
  pointer: drag, throw, shake; a click hops); extras (foe, festival critter) = `scripts/mascot-extras.py`, `EXTRAS`.
  Winter: `domain/holiday.ts` `winterActive` / `newYearShow`, `settings.winterTheme`, `parts/Winter.svelte` (snow pile,
  fireworks), `parts/AdventCalendar.svelte` (`openDoor`).
- **Gap:** no winter look or winter animations.
- **Constraints:** original pixel art only (no game art, no known characters); no new dependency (Pillow + numpy are the
  dev script's); the mascot window takes only clicks on the mascot itself; assets ~1 MB more.
- **Decisions (2026-12-01):** hat + winter clothes all season (the Winter theme switch); the mug now and then when idle
  (about once every few minutes standing still); skates now and then instead of walking; snowman next to it while asleep;
  today's Advent door → it unwraps a gift; (second round: clicks throw snowballs at it, F3);
  a sparkler at New Year's midnight under the fireworks; a preview of one class (GIFs) for the player's yes before all 32 sheets.
- **Decisions (2026-12-01, second round):** the player throws snowballs AT the mascot: in winter each click on it throws one
  from the window's edge (it flinches) instead of the hop; every 5 hits a snow layer from the bottom (legs, body, head):
  15 = it is a snowman; covered (one layer or more) it stays in place, dragging and throwing still work; shaken (as for
  dizzy) the snow falls off at once, else 20 s after the last hit it shakes it off by itself; then it throws a snowball
  back at the window's edge (its own throw row). Preview approved as it is (hat, scarf, mittens, rows, extras).

## Features to implement
- [ ] **F1. Winter sheets + preview** (L) — `mascots.py --winter`: the same frames with a Santa hat and winter clothes
  (scarf, coat colours by class) following head and body, plus rows `cocoa` (takes out a mug, sips, steam), `skate`
  (gliding on skates), `gift` (unwraps a present), `sparkler`, `snowball` (throws), into `<class>-<g>-<faction>-winter.png`;
  one class's GIFs shown to the player first.
  - Acceptance (EARS):
    - THE winter sheets SHALL have every normal row in the same place, then the winter rows.
    - WHEN the player hasn't approved the preview THE other sheets SHALL not be drawn.
  - Where: `scripts/mascots.py`, `public/mascots/*-winter.png`. Tests: the player's yes on the preview; `mascot.test.ts` rows.
  - Depends on: none
- [ ] **F2. The winter look and moments in the app** (M) — `sheetFor(…, winter)` = the winter sheet while `winterActive`
  and `settings.winterTheme`; `mood` / the body: `cocoa` now and then when idle, `skate` now and then instead of `walk`
  (faster, a trail), `gift` on `openDoor`, `sparkler` during `newYearShow`; extras: the snowman beside it while asleep.
  - Acceptance (EARS):
    - WHILE the winter theme is on THE mascot SHALL use its winter sheet; WHEN it ends THE normal one.
    - WHILE idle THE mascot SHALL now and then drink from the mug (not every pause).
    - WHILE walking THE mascot SHALL now and then skate instead.
    - WHILE asleep (winter) A snowman SHALL stand next to it.
    - WHEN today's Advent door opens THE mascot SHALL unwrap a gift.
    - WHILE the New Year fireworks show THE mascot SHALL hold a sparkler.
    - IF the winter theme is off THEN none of these SHALL happen.
  - Where: `src/domain/mascot.ts` (+ tests), `src/ui/parts/Mascot.svelte`, `parts/AdventCalendar.svelte`, `scripts/mascot-extras.py`.
  - Tests: `src/domain/mascot.test.ts` (sheet pick, odds/timing of cocoa and skate with a fixed random, gift / sparkler cues); browser check `?season=winter`.
  - Depends on: F1

- [ ] **F3. Snowballs at the mascot: the snowman build-up** (M) — winter: a click on the mascot throws a snowball at it
  from the nearer window edge (`snowball-fx` flight + splat on it, a flinch) instead of the hop; hits counted, every
  `SNOW_PER_LAYER` 5 a layer (`snowcover.png`, drawn over the mascot: legs, body, head with a snowman's face); stuck in
  place while covered; shaken → snow off at once; `SNOW_MELT_MS` 20 s after the last hit → it shakes it off itself;
  after shaking off it throws a snowball back at the window's edge.
  - Acceptance (EARS):
    - WHILE the winter theme is on, WHEN the player clicks the mascot THE app SHALL throw a snowball that hits it (no hop); outside winter a click SHALL hop as today.
    - WHEN 5, 10, 15 snowballs have hit it THE mascot SHALL wear the legs, body, head layer of snow (15 and more: a snowman).
    - WHILE at least one layer is on THE mascot SHALL not walk, skate or drink (dragging and throwing still work).
    - WHEN the player shakes it (as for dizzy) THE snow SHALL fall off at once.
    - WHEN no snowball has hit it for 20 s THE mascot SHALL shake the snow off by itself; with fewer than 5 hits the count SHALL just reset.
    - WHEN it has shaken the snow off THE mascot SHALL throw a snowball back at the window's edge.
    - IF a mood starts (alert, cube, event) or the winter theme ends THEN THE snow SHALL come off (the mood shows).
  - Where: `src/domain/mascot.ts` (+ tests), `ui/parts/Mascot.svelte`, `scripts/mascot-extras.py` (`snowcover.png`).
  - Tests: `mascot.test.ts` (layers per hits, melt timer, shake clears, stuck while covered, mood clears); browser check `?season=winter`.
  - Depends on: F1, F2

## Deferred
None.

## Open questions
None.
