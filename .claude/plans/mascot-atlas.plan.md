# Mascot sprite atlas (Aseprite) + PixiJS renderer

Status: designed · Type: feature · Planned: 2026-12-06 · Design: mascot-atlas.design.md

## Problem
Standardize the mascot: new mascots are drawn by hand in Aseprite and exported as a sprite atlas (Aseprite JSON) with per-frame
timing, and the app plays them smoothly (animation, movement, interaction) through one renderer. The old mascots (48 px class
sheets, their winter sheets, the event extras, the Puurfect cat) must keep working unchanged and are migrated one by one later.

## Analysis
- **Today:** two hard-coded formats. Class mascots: 48 px cells at 2x, `FRAME` / `ANIMS` (row, frames, fps) / `SHEET_COLS` /
  `sheetRows` in `src/domain/mascot.ts:9-44`, `frameAt` with `land` special-cased (`mascot.ts:49`), sheets drawn by
  `scripts/mascots.py`. Extras (`EXTRAS`: foe, festival, snowman, snowball-fx, snowcover) one row each. The cat: 33x32 cells at
  4x, `CAT` / `CAT_FRAMES` / `catCell` / `catPos` with a per-row `dy` (`mascot.ts:60-87`), PNG under a licence that forbids
  editing it. `src/ui/parts/Mascot.svelte` draws everything as DOM elements with CSS background-position, branches
  `puurfect ? … : …` for `SIZE`, `sheetSize`, `pos`, moves with `left` / `bottom` in fractional px every rAF tick, and cuts
  from one animation to the next. `Empty.svelte` shows the cat at 2x. Template from the previous step:
  `scripts/mascot-template.py` → `art/mascot-template/` (64 px cells, anchor (32, 58), custom `atlas.json`).
- **Gap:** no single description of a sheet, so each new mascot adds branches; timing is per row only (no holds or fast
  in-betweens); movement re-lays out every frame and lands on sub-pixels; no transitions.
- **Constraints:** new dependency only as approved (pixi.js, below); `domain` stays pure and tested (`npm test`), Pixi lives in
  `ui`; the cat's PNG is never edited (a JSON describing it is ours); mascot art stays original (no game assets); UI and
  comments in English; `CLAUDE.md` allowed-deps and layout updated with the change.
- **Decisions:**
  - Atlas format = Aseprite's standard export: JSON Hash, `frameTags` (name, from, to, direction forward / reverse / pingpong,
    optional repeat), per-frame `duration` ms, exported without `--trim` (trim drops empty frames and their durations).
  - Old sheets get an atlas JSON too (one renderer): their PNGs untouched; migrating a mascot = replacing its PNG + JSON.
  - Renderer = PixiJS v8 (MIT; approved by the player 2026-12-06): one canvas for the mascot and all its extras (foe, festival
    critter, snowman, snowballs, snow cover, zzz, rift vortex).
  - Domain physics, mood, winter rules stay in `domain/mascot.ts`; Pixi only draws and takes the pointer.
  - Movement: positions applied as transforms, rounded to the device pixel.
  - Transitions: optional tags named `from>to` (e.g. `idle>walk`), played once on that change; none = cut as today.
  - Feet anchor: optional Aseprite slice named `feet` with a pivot; without it, bottom-centre convention ((32, 58) in a 64 cell).
  - Renderer can't start (no WebGL/WebGPU) → no mascot, a warning logged; no DOM fallback.
  - New mascots: 64 px cells shown at 2x (128 px box), up to 8 frames per tag.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Atlas model + player (domain)** (M) — parse an Aseprite JSON into an `Atlas` (frames with rect + duration, tags,
  feet anchor, scale) and play it: the frame at a time for a tag, honouring durations, direction, repeat and transitions.
  - Acceptance (EARS):
    - THE parser SHALL accept Aseprite JSON Hash and Array exports and read each frame's rect and `duration`, each tag's
      from / to / direction / repeat, and the `feet` slice pivot when present.
    - IF the JSON lacks frames, has a tag out of range, or a non-positive duration THEN THE parser SHALL reject it with a
      reason (no partial atlas).
    - WHEN no `feet` slice exists THE atlas SHALL use bottom-centre: x = cell width / 2, y = the template's ground line
      (58 of 64, scaled to the cell height).
    - WHEN a tag plays for t ms THE player SHALL return the frame whose cumulative durations contain t (forward, reverse,
      pingpong without repeating the end frames), looping, or stopping on the last frame when the tag plays once
      (`repeat` set, or `land` / `snowball` as today's rules require).
    - WHEN the animation changes from A to B and a tag `A>B` exists THE player SHALL play `A>B` once, then B from its start.
    - IF a requested tag is missing THEN THE player SHALL play `idle` (as the cat does today).
  - Where: `src/domain/mascot-atlas.ts` (new), `src/domain/mascot.ts` (`frameAt` replaced by the player; `land` / `snowball` once).
  - Tests: `src/domain/mascot-atlas.test.ts` — Hash/Array parse, bad JSON rejected, durations, pingpong, once, transition,
    missing tag, default anchor, slice anchor.
  - Depends on: none

- [ ] **F2. Atlas JSON for every existing sheet** (M) — describe today's art in the new format, PNGs untouched: one shared JSON
  for all 48 px class sheets (12 tags), one for their winter sheets (17 tags), one per extra, one for the cat (its `CAT_FRAMES`
  mapping as tags, per-row `dy` as per-frame offsets so its feet stay on one line); durations from today's fps.
  - Acceptance (EARS):
    - THE legacy class atlas SHALL give, for every `ANIMS` entry, today's frame rects and frame counts, durations within 1 ms
      of 1000/fps, and today's frame at each frame's midpoint (whole-ms durations make exact equality impossible).
    - THE cat atlas SHALL give the same cells and `dy` as `catCell` / `catPos` for every animation.
    - THE app SHALL pick a sheet's atlas from one map in the domain (sheet → atlas file), defaulting class sheets to the
      shared legacy atlas; a migrated mascot = an entry in that map + its PNG/JSON.
    - THE cat's PNG SHALL stay byte-identical.
  - Where: `src/assets/mascots/*.json` (generated, bundled; loaded in `src/ui/mascot-atlases.ts`), a small generator (`scripts/mascot-legacy-atlas.mjs` or in
    `scripts/mascots.py`), `src/domain/mascot.ts` (`atlasFor`).
  - Tests: `mascot-atlas.test.ts` — legacy atlas vs `ANIMS` / `frameAt` and vs `catCell` / `catPos` equivalence.
  - Depends on: F1

- [ ] **F3. PixiJS renderer in Mascot.svelte** (L) — add `pixi.js` v8; one transparent canvas over the stage draws the mascot
  and every extra from their atlases; positions from the domain `Body` as transforms rounded to the device pixel; pointer
  drag / throw / shake / click on the sprite as today.
  - Acceptance (EARS):
    - THE canvas SHALL scale the art with nearest filtering at the atlas's scale (crisp pixels) and place the feet anchor at
      the body's position.
    - WHILE the mascot moves THE renderer SHALL apply position, hop and shake as transforms rounded to the device pixel, with
      no layout change per frame.
    - THE canvas SHALL never take the pointer; today's invisible button, moved by transform over the mascot, SHALL keep drag,
      throw, shake, click (hop / snowball) as today. The hover glow is removed (the player, 2026-12-06).
    - WHEN the mascot is turned off, no sheet applies, or the component unmounts THE renderer SHALL stop its ticker and
      destroy the canvas and textures.
    - IF the renderer fails to start THEN THE app SHALL show no mascot and log a warning, and nothing else SHALL break.
    - THE cat thrown SHALL turn a quarter per frame as today; winter look, snow cover, snowballs, snowman, foe, festival critter,
      zzz and rift vortex SHALL look and time as today.
    - THE Mascot.svelte SHALL hold no `puurfect ? … : …` branch for size or frame position (all from the atlas).
  - Where: `package.json` (pixi.js), `src/ui/parts/Mascot.svelte`, maybe `src/ui/parts/mascot-pixi.ts` (Pixi glue), `src/style.css`
    (drop the mascot sprite rules no longer used), `src/ui/parts/Empty.svelte` (cat frame from the atlas, stays CSS),
    `CLAUDE.md` (allowed deps, layout).
  - Tests: UI check with `web-ui` (Puurfect theme shows the cat; a class mascot needs a profile: demo meter): drag, throw,
    click, winter (`?season=winter&day=12`) snowball and snow cover, page links clickable under the canvas; `npm test`,
    `npm run check`.
  - Depends on: F1, F2

- [ ] **F4. Template = Aseprite workflow** (S) — `scripts/mascot-template.py` writes the guides PNG (64 px cells, 8 cols,
  feet point) plus an example Aseprite JSON (tags named as `ANIMS`, per-frame durations, a `feet` slice) instead of the
  custom `atlas.json`, and a short README with the export settings (JSON Hash, tags on, slices on, no trim).
  - Acceptance (EARS):
    - THE example JSON SHALL parse with F1's parser and play every `ANIMS` animation.
    - THE README SHALL list the Aseprite export options and where a migrated mascot's files go (F2's map).
  - Where: `scripts/mascot-template.py`, `art/mascot-template/`.
  - Tests: `mascot-atlas.test.ts` parses `art/mascot-template/example.json`.
  - Depends on: F1

## Deferred
- **D1. Redraw the old mascots in Aseprite** — progressive migration, one mascot at a time · Why later: art work, not code ·
  Revisit when: a mascot is ready (add its PNG + JSON and its map entry).
- **D2. Tweens / easing on moods (e.g. squash on landing)** — Pixi makes them easy · Why later: the hand-drawn frames and
  transitions come first · Revisit when: the first new mascot is in.
- **D3. Pixi for the other overlays (cube popup, radar)** · Why later: not mascot work · Revisit when: those need effects.

## Open questions
- Does Pixi v8's `Spritesheet` keep Aseprite per-frame durations when building `animations`? (Not confirmed; F1's own player
  drives frame choice either way, Pixi only gets textures.)
- Bundle size of a tree-shaken pixi.js v8 import in this Vite build: measure in F3 and report.
- Does WebView2 on the player's machines always give WebGL? (Expected yes; F3's failure path covers the rest.)
