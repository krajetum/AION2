# Mascot sprite atlas (Aseprite) + PixiJS renderer: design

Status: building · Plan: mascot-atlas.plan.md · Designed: 2026-12-06

## Overview
Every mascot sheet (old and new) is described by an Aseprite JSON export bundled from `src/assets/mascots/`; old sheets get
generated JSONs that reproduce today's frames, their PNGs untouched. A pure player in `src/domain/mascot-atlas.ts` picks
the frame from per-frame durations, tag direction, repeat and optional `from>to` transition tags. `Mascot.svelte` keeps the
domain physics/mood loop and today's invisible `<button>` as the hit target, but draws with PixiJS v8 (loaded on demand):
one canvas (never taking the pointer) for the mascot, its extras, the zzz and the rift vortex, snapped to the device pixel.

```mermaid
flowchart LR
  A[Aseprite file] -->|export JSON Hash, tags, slices, no trim| J[src/assets/mascots/*.json]
  L[scripts/mascot-legacy-atlas.mjs] --> J
  J -->|import.meta.glob eager| U[ui/mascot-atlases.ts]
  U -->|parseAseprite, sheetAtlas| D[domain mascot-atlas.ts]
  D --> P[player: advance / frameIndex]
  B[domain Body, mood, snow, EXTRAS timing] --> S[Mascot.svelte tick]
  P --> S
  S -->|Scene| X[ui/parts/mascot-pixi.ts]
  PNG[public/mascots/*.png] -->|Assets.load| X
  BTN[invisible button] -->|pointer down/move/up| S
```

## Decisions
### ADR-1. Atlas JSON location and loading
- Options: `src/assets/mascots/*.json` bundled · `public/mascots/*.json` fetched
- Chosen: bundled, loaded in the ui layer (`src/ui/mascot-atlases.ts`, `import.meta.glob("../assets/mascots/*.json", { eager: true })`),
  as `ui/season.ts` does for the season file — the domain only takes data (`import.meta.glob` doesn't exist under `node --test`).
  Tests read the files with `fs`.
- Consequences: a new mascot ships with a release; PNGs stay in `public/mascots/`.

### ADR-2. Display scale and flags
- Chosen: `MASCOT_ATLASES` in the domain: sheet key → `{ atlas, scale, spinThrown? }`; class sheets default to
  `LEGACY_CLASS` (`legacy-class`, scale 2); the cat at 4 with `spinThrown`. Extras are drawn at the mascot's box:
  `extraScale = box / extra cell height` (today: 2 for class mascots, 128/48 for the cat).

### ADR-3. Frame choice: own player, not Pixi's AnimatedSprite
- Chosen: own pure player (tested) sets `sprite.texture`; Pixi only holds one `Texture` per frame rect and draws.
- Timing stays where it is today for code-driven frames: `EXTRAS` (frames, fps) stays in the domain for `snowballAt`,
  `SPLAT_MS`, the snow cover index and the festival / snowman wall-clock frames; their atlases give only rects and feet.
  Only the foe follows the mascot's `fight` frame step, as today.

### ADR-4. Feet anchor
- Aseprite slice `feet`: its key's `pivot` is relative to the key's `bounds`, so feet = `(bounds.x + pivot.x, bounds.y + pivot.y)`
  in the cell; a key applies from its frame on; a pivot outside the cell is allowed (the cat's dy -1 → y 33).
- No slice: bottom-centre `(w / 2, round(h * 58 / 64))`.
- Legacy JSONs carry explicit slices: class sheets and extras `(w/2, h)` (the cell's bottom on the floor, today's look);
  the cat `(16, 32 - dy[row])` per frame (positive dy = drawn lower, as `catPos`).
- The body box stays `cell height × scale` square (`Body.x` = left edge, `y` = bottom); the feet go to its bottom centre.

### ADR-5. Pixi loading, lifetime, failure
- `await import("pixi.js")` in `mascot-pixi.ts` on mount when a sheet applies; one `Application` per mount
  (`backgroundAlpha: 0, resolution: devicePixelRatio, autoDensity: true, roundPixels: true, preference: "webgl", autoStart: false`;
  our own rAF calls `app.render()` after each draw).
- Sheets load lazily into the stage's own texture cache (`Assets.load(url)`); a sheet or winter change swaps textures, never the
  Application. `destroy()` = `Assets.unload` of every URL it loaded, then `app.destroy(true, { children: true })`.
- Init throws → `console.warn`, no mascot, nothing else breaks.

### ADR-6. Pointer: today's invisible button (the player's pick after review)
- The `<button class="mascot">` stays (transparent, `touch-action: none`, aria-label, pointer capture, pointercancel) and is
  moved with `transform: translate3d(...)` over the box; the canvas is always `pointer-events: none`. Handlers unchanged.
- The `held` class keeps the `grabbing` cursor; the hover drop-shadow is removed (the player: no hover effect).

### ADR-7. Asleep look, zzz, vortex
- Asleep: sprite `tint = 0xb3b3b3` (≈ brightness .7).
- zzz: Pixi `Text` "z" in `--muted-foreground` (read once), today's 2.4 s keyframes (fade in to 30%, drift +12/-24 px, scale .6 → 1.2).
- Vortex: `Graphics` redrawn (the player's pick, a slightly different look accepted): spiral arcs in the CSS colours rotating
  one turn per 0.8 s, inner disc, pulse 1.08 over 1.6 s, glow = two larger translucent discs; static under
  `prefers-reduced-motion`.

## Data model
- No `AppData` change, no migration.
- New bundled files (generated, committed): `src/assets/mascots/legacy-class.json` (12 tags), `legacy-class-winter.json`
  (17 tags), `foe.json`, `festival.json`, `snowman.json`, `snowball-fx.json`, `snowcover.json`, `little-black-cat.json`.
  PNGs unchanged; `little-black-cat.png` pinned by SHA-256 in a test.
- Aseprite JSON accepted (subset):
  ```ts
  type AseFrame = { frame: { x: number; y: number; w: number; h: number }; duration: number; filename?: string };
  type AseJson = {
    frames: Record<string, AseFrame> | AseFrame[];
    meta: { size: { w: number; h: number };
      frameTags?: { name: string; from: number; to: number; direction?: "forward" | "reverse" | "pingpong" | "pingpong_reverse"; repeat?: string }[];
      slices?: { name: string; keys: { frame: number; bounds: { x: number; y: number; w: number; h: number }; pivot?: { x: number; y: number } }[] }[] };
  };
  ```

## Features

### F1. Atlas model + player (domain)
**Interfaces** (`src/domain/mascot-atlas.ts`, pure)
```ts
export interface Rect { x: number; y: number; w: number; h: number }
export interface AtlasFrame { rect: Rect; ms: number; feet: { x: number; y: number } }
export type TagDir = "forward" | "reverse" | "pingpong" | "pingpong_reverse";
/** repeat: passes before holding the last frame; 0 = loop forever. */
export interface AtlasTag { name: string; from: number; to: number; dir: TagDir; repeat: number }
export interface Atlas { cell: { w: number; h: number }; frames: AtlasFrame[]; tags: Record<string, AtlasTag>; first: string }
export const DEFAULT_GROUND = 58 / 64;
/** `once` = tag names played once though the JSON has no repeat (mascot.ts ONCE). */
export function parseAseprite(json: unknown, once?: readonly string[]): Atlas | { error: string };
export function sequence(t: AtlasTag): number[];          // frame indices after direction; pingpong a-b-c-b (no repeated ends)
export function tagMs(a: Atlas, tag: string): number;     // one pass
export function tagFor(a: Atlas, anim: string): string;   // anim, else "idle", else a.first
export function frameIndex(a: Atlas, tag: string, ms: number): number; // index into a.frames (tag via tagFor)
export function stepIndex(a: Atlas, tag: string, ms: number): number;  // position within the tag's sequence (cat spin)
export function msToFrame(a: Atlas, tag: string, n: number): number;   // ms to the start of sequence step n
export interface Play { anim: string; tag: string; start: number }
export function advance(p: Play | null, wanted: string, now: number, a: Atlas): Play;
```
**Errors & edge cases:**
- frames empty / not object or array, a frame without a numeric rect, `duration <= 0` → `{ error }`; tag `from > to` or out of
  range → `{ error }`; duplicate tag names → first kept; `repeat` not a positive integer string → 0 (loop).
- `frameIndex`: `ms < 0` → first step; `repeat n` → after n passes holds the sequence's last step.
- `advance`: same wanted → unchanged; tag `${p.anim}>${wanted}` exists → play it, and once `now - start >= tagMs` switch to
  `tagFor(wanted)` with `start + tagMs`; a new wanted during a transition → straight to the new one's transition or tag;
  `p` null → `tagFor(wanted)` from `now`.

**Tests** (EARS → `src/domain/mascot-atlas.test.ts`):
- accepts Hash and Array → "parses Hash and Array exports alike"
- rejects bad → "rejects empty frames, bad durations, tags out of range"
- default anchor → "no feet slice: bottom-centre at 58/64"
- slice anchor → "feet = bounds + pivot; keys apply from their frame on; a pivot outside the cell is kept"
- durations → "frameIndex follows per-frame durations and loops"
- direction → "pingpong and pingpong_reverse don't repeat ends; reverse plays backwards"
- once / repeat → "repeat 1 or a listed tag holds the last frame; repeat 3 holds after three passes"
- transition → "advance plays from>to once, then the target from where it ended; a change mid-transition skips it"
- missing tag → "a missing tag plays idle, else the first tag"

**Tasks**
- [x] **T1.1** Parse + anchor tests (red) — files: `src/domain/mascot-atlas.test.ts` — proves: they fail
- [x] **T1.2** `parseAseprite` and types — files: `src/domain/mascot-atlas.ts` — proves: parse/anchor tests green
- [x] **T1.3** Player tests (red), then `sequence`, `tagMs`, `tagFor`, `frameIndex`, `stepIndex`, `msToFrame`, `advance` — files: same — proves: timing / direction / repeat / transition / missing-tag tests green

### F2. Atlas JSON for every existing sheet
**Interfaces**
```ts
// src/domain/mascot-atlas.ts
export interface MascotSheet { atlas: string; scale: number; spinThrown?: boolean }
export const LEGACY_CLASS: MascotSheet;                       // { atlas: "legacy-class", scale: 2 }
export const MASCOT_ATLASES: Record<string, MascotSheet>;     // { "little-black-cat": { atlas: "little-black-cat", scale: 4, spinThrown: true } }
/** A sheet's atlas; winter → `<atlas>-winter` when `have` says it exists, else the normal one. */
export function sheetAtlas(sheet: string, winter: boolean, have: (stem: string) => boolean): MascotSheet;
// src/domain/mascot.ts
export const CAT_SHEET = "little-black-cat";
export const ONCE = ["land", "snowball"] as const;
// src/ui/mascot-atlases.ts
export const atlasOf: (stem: string) => Atlas | null;         // parsed once; null + console.warn on a parse error
export const haveAtlas: (stem: string) => boolean;
```
Generator `node scripts/mascot-legacy-atlas.mjs` (holds today's grid / `CAT_FRAMES` / `dy` data): class 48 px, 6 cols, a tag per
ANIMS row with `frames` frames of `round(1000/fps)` ms, `repeat: "1"` on land / snowball, `feet` (24, 48); extras one row
each, tag = its name, feet (w/2, h); cat one AseFrame per mascot frame in `CAT_FRAMES` order (duplicates allowed), tags = the
ANIMS it has + `sleep` (SLEEP row cell 3), feet keys (16, 32 - dy[row]).
`SNOWBALL_RELEASE_MS` stays a domain constant (400) checked equal to `msToFrame(legacy winter, "snowball", 4)` in a test;
the UI uses `msToFrame` on the current atlas.

**Errors & edge cases:**
- winter atlas missing → the normal atlas (winter anims → idle via `tagFor`).
- a map entry naming a missing / bad JSON → `atlasOf` null → no mascot + warning.
- ms rounding: durations within 1 ms of `1000/fps`; boundaries may move by a few ms (visual only).
- `land` / `snowball` hold their last frame instead of looping: harmless (the states end before the row would loop).

**Tests** (`mascot-atlas.test.ts`, `fs` reads):
- class → "legacy class atlases: every tag (12, winter 17) has today's rects (f*48, row*48, 48, 48), frame count, durations within 1 ms of 1000/fps, and today's frame at each frame's midpoint up to 2 s (land / snowball: min(i, frames-1))"
- extras → "extra atlases: frames as EXTRAS, one row of the extra's cell"
- cat → "cat atlas: walk 0 → cell (0, 8) feet y 32; walk 1 → col 1; land 0 → cell (2, 13) feet y 31; idle loops; sleep = SLEEP row cell 3"
- map → "sheetAtlas: class → legacy-class (scale 2), winter → legacy-class-winter, cat → its own (scale 4, spinThrown), missing winter → normal"
- snowball → "SNOWBALL_RELEASE_MS = msToFrame(legacy winter, snowball, 4)"
- cat PNG → "little-black-cat.png is byte-identical (SHA-256 pinned)"

**Tasks**
- [x] **T2.1** Equivalence + map tests (red: files missing) — files: `src/domain/mascot-atlas.test.ts`
- [x] **T2.2** Generator + generated JSONs — files: `scripts/mascot-legacy-atlas.mjs`, `src/assets/mascots/*.json` — proves: T2.1 green; rerun leaves git clean
- [x] **T2.3** `LEGACY_CLASS`, `MASCOT_ATLASES`, `sheetAtlas`, `CAT_SHEET`, `ONCE` (additive: old constants stay) + `src/ui/mascot-atlases.ts` — files: `mascot-atlas.ts`, `mascot.ts`, `ui/mascot-atlases.ts` — proves: `npm test`, `npm run check`
- [x] **T2.4** `Empty.svelte` from atlases (cat and class: frame 0 of idle, rect and size from the atlas, 2x) — files: `src/ui/parts/Empty.svelte` — proves: `npm run check`, web-ui empty page with Puurfect and without

### F3. PixiJS renderer in Mascot.svelte
**Interfaces** (`src/ui/parts/mascot-pixi.ts`, the only importer of pixi.js)
```ts
export interface Placed { png: string; atlas: Atlas; frame: number; x: number; bottom: number; box: number; flip: 1 | -1; spin?: number; asleep?: boolean }
export interface Scene { sprites: Placed[]; zzz?: { x: number; bottom: number; ms: number }; vortex?: { x: number; bottom: number; ms: number } }
export interface MascotStage { draw(s: Scene): void; resize(w: number, h: number): void; destroy(): void }
/** Loads pixi.js and makes the stage in host; null + console.warn when the renderer can't start. */
export function createStage(host: HTMLElement): Promise<MascotStage | null>;
```
Placement: sprite `anchor = feet / cell`, position `(x + box/2, h - bottom)` (Pixi y down), `scale = (flip * s, s)` with
`s = box / cell.h`. `spin` (cat thrown, `-90° × stepIndex`): the sprite sits in a child container whose pivot is the box
centre, rotated there, the flip applied inside (CSS order: scaleX then rotate). Sprites pooled by array position.
`Mascot.svelte`: keeps every domain state and its rAF tick; `Play` via `advance` replaces `anim/animStart/frame`; builds a
`Scene` (foe, festival, snowman, mascot, snow cover, snowballs in today's order) and calls `draw`; the button gets
`transform: translate3d(x+shake, -(y+hop), 0) scaleX(dir)` with a fixed `left: 0; bottom: 0`, size = box.

**Errors & edge cases:**
- init fails → no canvas, no button drawn (`stage` null), warning.
- sheet changes while the chunk loads → cleanup flag; destroyed on arrival if unmounted.
- texture of a new sheet not loaded yet → keep drawing the previous frame (or nothing on first load).
- resize → `stage.resize`; the stage's left offset (`side`) stays CSS on the host div.
- mascot off / no sheet / unmount → `destroy()`.

**Tests:** maths in F1/F2; browser pane (`web-ui`), with before/after screenshots:
- Puurfect: the cat walks, drag / throw (spins about its centre) / click hop; a sidebar or page link under its path clickable.
- A class mascot (demo meter profile): the legacy sheet looks as before (screenshot compare), held cursor `grabbing`.
- Winter `?season=winter&day=12`: click → snowball, 5 hits → snow cover, shake-off, throw back.
- Asleep: set `SLEEP_MS` to 5 s locally (not committed), screenshot the dim and the zzz.
- Rift: force `events.rift = true` locally (not committed), screenshot the vortex.
- `npm test`, `npm run check`, `npx tsc --noEmit`, `npm run build` (report the pixi chunk size).

**Tasks**
- [x] **T3.1** Add `pixi.js` v8 (exact version) + `CLAUDE.md` allowed deps — files: `package.json`, `package-lock.json`, `CLAUDE.md` — proves: `npm run build`
- [x] **T3.2** `mascot-pixi.ts`: `createStage`, texture cache, placement, spin container, tint, resize, destroy, failure — proves: `npm run check`
- [x] **T3.3** `Mascot.svelte` on the stage (Scene, `advance`, extras, button by transform, no hover glow); remove `FRAME`, `SHEET_COLS`, `SHEET_ROWS`, `sheetRows`, `frameAt`, `CAT`, `CAT_FRAMES`, `catCell`, `catPos`, ANIMS' rows/frames/fps and their old tests; drop `.mascot-extra` and the sprite background rules — files: `Mascot.svelte`, `mascot.ts`, `mascot.test.ts`, `src/style.css` — proves: `npm test`, web-ui cat + class + winter checks
- [x] **T3.4** zzz and vortex in Pixi, reduced motion; remove `.mascot-zzz` / `.mascot-vortex` CSS — files: `mascot-pixi.ts`, `Mascot.svelte`, `src/style.css` — proves: asleep / rift screenshots
- [ ] **T3.5** `CLAUDE.md` layout (mascot.ts, mascot-atlas.ts, ui/mascot-atlases.ts, mascot-pixi.ts, assets/mascots, generator) — proves: review

### F4. Template = Aseprite workflow
`python3 scripts/mascot-template.py [out]` writes `guides.png`, `preview.png`, `example.json` (Aseprite JSON Hash, 8×17 cells
of 64 px, a tag per ANIMS name with its frames and per-frame `duration`, `repeat: "1"` on land / snowball, a `feet` slice at
(32, 58)) and `README.md` (export: JSON Hash, Tags on, Slices on, Trim off; files: `public/mascots/<name>.png`,
`src/assets/mascots/<name>.json`, a `MASCOT_ATLASES` entry). The custom `atlas.json` goes; `art/mascot-template/` committed.
**Tests:** "the template's example.json parses and has every ANIMS tag" (`mascot-atlas.test.ts`).
**Tasks**
- [x] **T4.1** Test (red), then the template writes `example.json` + README, drops `atlas.json`; commit `art/mascot-template/` — files: `scripts/mascot-template.py`, `art/mascot-template/*` — proves: the test

## Risks
- Pixi chunk size → dynamic import, out of the main bundle; reported in T3.1 / T3.3.
- WebGL unavailable → no mascot + warning.
- Legacy look drifting → equivalence tests + before/after screenshots.
- Vortex look differs from the CSS one → accepted by the player; screenshot in T3.4.

## Plan changes
(Recorded with the player's answers, 2026-12-06.)
- Atlas JSONs live in `src/assets/mascots/` (bundled), loaded in the ui layer; PNGs stay in `public/mascots/`.
- `frameAt` is removed (the player replaces it) rather than delegating; `land` and `snowball` play once.
- Legacy equivalence: same rects and frame counts, durations within 1 ms, same frame at each frame's midpoint (exact
  frame-by-frame equality is impossible with whole-ms durations).
- Pointer stays on today's invisible button (not Pixi events); the hover glow is removed.
- Extras keep their code-driven timing (`EXTRAS`); atlases give rects and feet.

## Build changes
- 2026-12-06 · T2.4 · `Empty.svelte` draws idle's first frame at half the sheet's scale (class 1x = 48 px, cat 2x = 64 px),
  not 2x for both: today's look kept (the player's pick). `Atlas` gains `size` (meta.size, else the frames' extent) for the
  CSS background size.
- 2026-12-06 · T3.1 / T3.5 · `CLAUDE.md` edits were blocked for the build session (permission classifier): the exact text
  waits in the session notes (`mascot-atlas-claude-md.md`) for the player to apply; T3.5 stays open until then.
- 2026-12-06 · T3.3 · winter look and winter ways only for a sheet with a winter atlas (`sheetAtlas(…, true)` differs), so
  Mascot.svelte has no `puurfect` branch for them; pixi chunk 980 kB (279 kB gzip), out of the main bundle.
- 2026-12-06 · review · `destroy()` no longer calls `Assets.unload` (ADR-5): it could destroy a sheet a new stage was still
  loading; the few small PNGs stay in Pixi's cache. A slot whose texture isn't loaded is hidden (not a stale sprite); the
  canvas follows a change of device pixel ratio; WebGL failing clears the sheet (no physics loop with nothing drawn);
  `advance` re-resolves a tag after an atlas swap; a test checks every bundled atlas (parses, snowball release < `SNOWBALL_MS`).
- 2026-12-06 · T1.2 · a JSON with no tags gets one `default` tag over every frame (so `first` always names a tag).

## Open questions
- Pixi v8 bundle size in this build (T3.1).
