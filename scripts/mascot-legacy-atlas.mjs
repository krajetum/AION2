// Aseprite JSON atlases for today's mascot sheets, their PNGs untouched: node scripts/mascot-legacy-atlas.mjs
// Writes src/assets/mascots/: legacy-class.json (every 48 px class sheet, 12 tags), legacy-class-winter.json (their
// -winter sheets, 17 tags), one per event extra, little-black-cat.json (the Puurfect cat's cells, its PNG never edited).
// The data below is today's grid (src/domain/mascot.ts ANIMS, EXTRAS, the cat's CAT_FRAMES and dy): rerun it only to
// rewrite the same files. A redrawn mascot gets its own Aseprite export instead.
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = new URL("../src/assets/mascots/", import.meta.url);
const ONCE = ["land", "snowball"];
// name, frames, fps: one row each, in order (scripts/mascots.py ORDER).
const CLASS = [["idle", 4, 4], ["walk", 6, 8], ["shout", 4, 9], ["happy", 6, 10], ["celebrate", 6, 8], ["sad", 4, 3], ["held", 4, 6],
  ["thrown", 4, 12], ["dizzy", 4, 6], ["land", 3, 8], ["rift", 4, 10], ["fight", 6, 8],
  ["cocoa", 6, 4], ["skate", 6, 8], ["gift", 6, 6], ["sparkler", 4, 10], ["snowball", 6, 10]];
const EXTRAS = [["foe", 6, 8], ["festival", 6, 8], ["snowman", 4, 2], ["snowball-fx", 6, 12], ["snowcover", 7, 8]];
// The cat (462 x 766, cells 33 x 32): each animation's [col, row] cells; dy = px a row is shown lower.
const CAT_DY = [-1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, -1, -1, -1, -1, -1, -1, -1];
const SIT = 1, SLEEP = 4, STAND = 6, EAT = 7, WALK = 8, STEALTH = 11, JUMP = 13, ATTACK = 14, LOOP_ATTACK = 15;
const cells = (row, cols) => cols.map((c) => [c, row]);
const CAT = [
  ["idle", cells(STAND, [0, 1, 2, 3])], ["walk", cells(WALK, [0, 1, 3, 4, 5, 7])], ["shout", cells(ATTACK, [1, 2, 2, 1])],
  ["happy", cells(EAT, [0, 1, 2, 3, 2, 1])], ["celebrate", cells(LOOP_ATTACK, [0, 1, 2, 3, 4, 5])], ["sad", cells(SLEEP, [0, 1, 2, 3])],
  ["held", cells(JUMP, [5, 6, 5, 6])], ["thrown", cells(SLEEP, [0, 0, 0, 0])], ["dizzy", cells(SIT, [0, 1, 2, 3])],
  ["land", cells(JUMP, [2, 1, 0])], ["rift", cells(STEALTH, [0, 2, 4, 6])], ["fight", cells(ATTACK, [1, 2, 3, 5, 7, 10])],
  ["sleep", cells(SLEEP, [3])],
];
const FPS = Object.fromEntries(CLASS.map(([n, , fps]) => [n, fps]));

/** frames: [{ x, y, w, h, ms, feet: [x, y] }]; tags: [name, from, to]. Feet as slice keys where they change. */
function write(stem, image, size, frames, tags) {
  const keys = [];
  frames.forEach((f, i) => {
    const prev = keys.at(-1);
    if (!prev || prev.pivot.x !== f.feet[0] || prev.pivot.y !== f.feet[1])
      keys.push({ frame: i, bounds: { x: 0, y: 0, w: f.w, h: f.h }, pivot: { x: f.feet[0], y: f.feet[1] } });
  });
  const tagJson = tags.map(([name, from, to]) => ({ name, from, to, direction: "forward", ...(ONCE.includes(name) ? { repeat: "1" } : {}) }));
  const lines = frames.map((f) => `  ${JSON.stringify({ frame: { x: f.x, y: f.y, w: f.w, h: f.h }, duration: f.ms })}`);
  const meta = { app: "scripts/mascot-legacy-atlas.mjs", image, format: "RGBA8888", size: { w: size[0], h: size[1] }, scale: "1",
    frameTags: tagJson, slices: [{ name: "feet", color: "#0000ffff", keys }] };
  writeFileSync(new URL(`${stem}.json`, OUT), `{ "frames": [\n${lines.join(",\n")}\n],\n"meta": ${JSON.stringify(meta, null, 1)}\n}\n`);
}

/** Rows of `cell` px, one per [name, frames, fps]. */
function rows(list, cell) {
  const frames = [], tags = [];
  list.forEach(([name, n, fps], row) => {
    tags.push([name, frames.length, frames.length + n - 1]);
    for (let f = 0; f < n; f++) frames.push({ x: f * cell, y: row * cell, w: cell, h: cell, ms: Math.round(1000 / fps), feet: [cell / 2, cell] });
  });
  return { frames, tags };
}

mkdirSync(OUT, { recursive: true });
for (const [stem, n] of [["legacy-class", 12], ["legacy-class-winter", 17]]) {
  const { frames, tags } = rows(CLASS.slice(0, n), 48);
  write(stem, `<class>-<m|f>-<elyos|asmo>${n > 12 ? "-winter" : ""}.png`, [288, n * 48], frames, tags);
}
for (const x of EXTRAS) {
  const { frames, tags } = rows([x], 48);
  write(x[0], `${x[0]}.png`, [x[1] * 48, 48], frames, tags);
}
{
  const frames = [], tags = [];
  for (const [name, list] of CAT) {
    tags.push([name, frames.length, frames.length + list.length - 1]);
    for (const [col, row] of list)
      frames.push({ x: col * 33, y: row * 32, w: 33, h: 32, ms: name === "sleep" ? 1000 : Math.round(1000 / FPS[name]), feet: [16, 32 - CAT_DY[row]] });
  }
  write("little-black-cat", "little-black-cat.png", [462, 766], frames, tags);
}
