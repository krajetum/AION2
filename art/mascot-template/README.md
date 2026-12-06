# Mascot template (Aseprite)

Made by `python3 scripts/mascot-template.py`. A mascot = one PNG sheet + its Aseprite JSON; the app plays it with its own
player (`src/domain/mascot-atlas.ts`) and draws it with PixiJS at 2x (64 px cells = a 128 px box).

## Draw
- New sprite 64x64, one frame per cell of `guides.png` (`preview.png` names each row). Put `guides.png` as a
  locked layer under your drawing for the first export only, or keep the cells' feet on the red line yourself.
- One tag per animation, named as in `example.json` (`idle`, `walk`, … `snowball`), in that order; a missing tag plays
  `idle`. Per-frame durations are yours (holds and quick in-betweens are fine).
- `land` and `snowball` play once (tag repeat 1); every other tag loops. Directions forward, reverse, pingpong and
  pingpong_reverse all work.
- Optional transitions: a tag named `from>to` (e.g. `idle>walk`) plays once on that change, then `to`.
- The feet: a slice named `feet` with a pivot on the ground point (32, 58) in the cell (Slice tool, then
  "Pivot"). Keys may move it from a frame on. No slice = bottom centre at 58/64 of the height.
- Face right; keep the body 4 px inside the cell.

## Export (File > Export Sprite Sheet)
- Layout: By rows (or Packed: the JSON holds every rect), Constraints: none, no padding.
- Output: JSON Data on, **Hash**, Meta: **Tags** on, **Slices** on, Layers off.
- **Trim off** (trimming drops empty frames and their durations).

## Where the files go
- `public/mascots/<name>.png` and `src/assets/mascots/<name>.json`.
- An entry in `MASCOT_ATLASES` (`src/domain/mascot-atlas.ts`): `"<sheet>": { atlas: "<name>", scale: 2 }`; a winter
  version = `<name>-winter.png` / `.json` next to it.
- `npm test` parses every bundled atlas.
