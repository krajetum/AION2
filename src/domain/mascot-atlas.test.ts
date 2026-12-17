import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { advance, frameIndex, LEGACY_CLASS, MASCOT_ATLASES, msToFrame, parseAseprite, sequence, sheetAtlas, stepIndex, tagFor, tagMs, type Atlas } from "./mascot-atlas.ts";
import { ANIMS, CAT_SHEET, EXTRAS, ONCE, SNOWBALL_MS, SNOWBALL_RELEASE_MS } from "./mascot.ts";

const fr = (x: number, ms = 100, w = 64, h = 64) => ({ frame: { x, y: 0, w, h }, duration: ms });
const meta = (extra: object = {}) => ({ size: { w: 256, h: 64 }, ...extra });
const ok = (j: unknown, once?: readonly string[]): Atlas => {
  const a = parseAseprite(j, once);
  if ("error" in a) throw new Error(a.error);
  return a;
};

test("parses Hash and Array exports alike", () => {
  const tags = [{ name: "idle", from: 0, to: 1, direction: "forward" }, { name: "walk", from: 2, to: 3, direction: "pingpong", repeat: "2" }];
  const arr = ok({ frames: [fr(0), fr(64, 150), fr(128), fr(192)], meta: meta({ frameTags: tags }) });
  const hash = ok({ frames: { "a 0.aseprite": fr(0), "a 1.aseprite": fr(64, 150), "a 2.aseprite": fr(128), "a 3.aseprite": fr(192) }, meta: meta({ frameTags: tags }) });
  assert.deepEqual(arr, hash);
  assert.deepEqual(arr.cell, { w: 64, h: 64 });
  assert.deepEqual(arr.size, { w: 256, h: 64 });
  assert.deepEqual(ok({ frames: [fr(0), fr(64)], meta: {} }).size, { w: 128, h: 64 }); // no meta.size: the frames' extent
  assert.equal(arr.frames.length, 4);
  assert.deepEqual(arr.frames[1].rect, { x: 64, y: 0, w: 64, h: 64 });
  assert.equal(arr.frames[1].ms, 150);
  assert.deepEqual(arr.tags.walk, { name: "walk", from: 2, to: 3, dir: "pingpong", repeat: 2 });
  assert.deepEqual(arr.tags.idle, { name: "idle", from: 0, to: 1, dir: "forward", repeat: 0 });
  assert.equal(arr.first, "idle");
});

test("rejects empty frames, bad durations, tags out of range", () => {
  const bad = (j: unknown) => assert.ok("error" in parseAseprite(j), JSON.stringify(j));
  bad(null);
  bad({ frames: [], meta: meta() });
  bad({ frames: {}, meta: meta() });
  bad({ frames: "x", meta: meta() });
  bad({ frames: [{ frame: { x: 0, y: 0, w: "a", h: 64 }, duration: 100 }], meta: meta() });
  bad({ frames: [fr(0, 0)], meta: meta() });
  bad({ frames: [fr(0, -5)], meta: meta() });
  bad({ frames: [fr(0), fr(64)], meta: meta({ frameTags: [{ name: "idle", from: 1, to: 0 }] }) });
  bad({ frames: [fr(0), fr(64)], meta: meta({ frameTags: [{ name: "idle", from: 0, to: 2 }] }) });
  // Duplicate names: the first kept; a bad repeat loops.
  const a = ok({ frames: [fr(0), fr(64)], meta: meta({ frameTags: [{ name: "idle", from: 0, to: 0, repeat: "x" }, { name: "idle", from: 1, to: 1 }] }) });
  assert.equal(a.tags.idle.from, 0);
  assert.equal(a.tags.idle.repeat, 0);
  // `once` names hold.
  const b = ok({ frames: [fr(0), fr(64)], meta: meta({ frameTags: [{ name: "land", from: 0, to: 1 }] }) }, ["land"]);
  assert.equal(b.tags.land.repeat, 1);
});

test("no feet slice: bottom-centre at 58/64", () => {
  const a = ok({ frames: [fr(0), fr(64)], meta: meta() });
  assert.deepEqual(a.frames[0].feet, { x: 32, y: 58 });
  assert.equal(a.first, "default"); // no tags: one over every frame
  assert.deepEqual(a.tags.default, { name: "default", from: 0, to: 1, dir: "forward", repeat: 0 });
  const b = ok({ frames: [fr(0, 100, 48, 48)], meta: meta() });
  assert.deepEqual(b.frames[0].feet, { x: 24, y: Math.round(48 * 58 / 64) });
});

test("feet = bounds + pivot; keys apply from their frame on; a pivot outside the cell is kept", () => {
  const slices = [{ name: "feet", keys: [
    { frame: 0, bounds: { x: 10, y: 50, w: 4, h: 4 }, pivot: { x: 2, y: 3 } },
    { frame: 2, bounds: { x: 16, y: 32, w: 1, h: 1 }, pivot: { x: 0, y: 1 } },
  ] }, { name: "other", keys: [{ frame: 0, bounds: { x: 0, y: 0, w: 1, h: 1 }, pivot: { x: 0, y: 0 } }] }];
  const a = ok({ frames: [fr(0), fr(64), fr(128), fr(192)], meta: meta({ slices }) });
  assert.deepEqual(a.frames.map((f) => f.feet), [{ x: 12, y: 53 }, { x: 12, y: 53 }, { x: 16, y: 33 }, { x: 16, y: 33 }]);
  // A key without a pivot: the bounds' bottom-centre.
  const b = ok({ frames: [fr(0)], meta: meta({ slices: [{ name: "feet", keys: [{ frame: 0, bounds: { x: 10, y: 50, w: 4, h: 8 } }] }] }) });
  assert.deepEqual(b.frames[0].feet, { x: 12, y: 58 });
});

/** Frames 100 ms each unless `ms` says otherwise; tags [name, from, to, direction?, repeat?]. */
const atlas = (n: number, tags: [string, number, number, string?, string?][], ms: number[] = []) =>
  ok({ frames: Array.from({ length: n }, (_, i) => fr(i * 64, ms[i] ?? 100)),
    meta: meta({ frameTags: tags.map(([name, from, to, direction, repeat]) => ({ name, from, to, direction, repeat })) }) });

test("frameIndex follows per-frame durations and loops", () => {
  const a = atlas(3, [["idle", 0, 2]], [100, 200, 300]);
  assert.equal(tagMs(a, "idle"), 600);
  assert.deepEqual([0, 99, 100, 299, 300, 599, 600, 700].map((t) => frameIndex(a, "idle", t)), [0, 0, 1, 1, 2, 2, 0, 1]);
  assert.equal(frameIndex(a, "idle", -50), 0);
  assert.equal(msToFrame(a, "idle", 2), 300);
  assert.equal(stepIndex(a, "idle", 350), 2);
});

test("pingpong and pingpong_reverse don't repeat ends; reverse plays backwards", () => {
  const a = atlas(6, [["p", 0, 2, "pingpong"], ["pr", 0, 2, "pingpong_reverse"], ["r", 3, 5, "reverse"], ["one", 4, 4, "pingpong"]]);
  assert.deepEqual(sequence(a.tags.p), [0, 1, 2, 1]);
  assert.deepEqual(sequence(a.tags.pr), [2, 1, 0, 1]);
  assert.deepEqual(sequence(a.tags.r), [5, 4, 3]);
  assert.deepEqual(sequence(a.tags.one), [4]);
  assert.deepEqual([0, 100, 200, 300, 400].map((t) => frameIndex(a, "p", t)), [0, 1, 2, 1, 0]);
  assert.equal(tagMs(a, "p"), 400);
  assert.equal(stepIndex(a, "p", 350), 3);
});

test("repeat 1 or a listed tag holds the last frame; repeat 3 holds after three passes", () => {
  const a = atlas(3, [["once", 0, 2, "forward", "1"], ["three", 0, 2, "forward", "3"], ["pp", 0, 2, "pingpong", "1"]]);
  assert.equal(frameIndex(a, "once", 250), 2);
  assert.equal(frameIndex(a, "once", 10_000), 2);
  assert.equal(frameIndex(a, "three", 700), 1);
  assert.equal(frameIndex(a, "three", 850), 2);
  assert.equal(frameIndex(a, "three", 900), 2);
  assert.equal(frameIndex(a, "three", 5_000), 2);
  assert.equal(frameIndex(a, "pp", 5_000), 1); // the sequence's last step
  const b = ok({ frames: [fr(0), fr(64)], meta: meta({ frameTags: [{ name: "land", from: 0, to: 1 }] }) }, ["land"]);
  assert.equal(frameIndex(b, "land", 5_000), 1);
});

test("advance plays from>to once, then the target from where it ended; a change mid-transition skips it", () => {
  const a = atlas(6, [["idle", 0, 1], ["walk", 2, 3], ["idle>walk", 4, 5]]);
  const p0 = advance(null, "idle", 0, a);
  assert.deepEqual(p0, { anim: "idle", tag: "idle", start: 0 });
  assert.equal(advance(p0, "idle", 50, a), p0);
  const tr = advance(p0, "walk", 1000, a);
  assert.deepEqual(tr, { anim: "walk", tag: "idle>walk", start: 1000 });
  assert.equal(advance(tr, "walk", 1150, a), tr);
  assert.deepEqual(advance(tr, "walk", 1250, a), { anim: "walk", tag: "walk", start: 1200 });
  // Mid-transition to another: no walk>idle tag, straight to idle.
  assert.deepEqual(advance(tr, "idle", 1100, a), { anim: "idle", tag: "idle", start: 1100 });
  // walk → idle without a transition tag: a cut.
  const w = advance(tr, "walk", 1250, a);
  assert.deepEqual(advance(w, "idle", 1300, a), { anim: "idle", tag: "idle", start: 1300 });
});

test("a missing tag plays idle, else the first tag", () => {
  const a = atlas(4, [["idle", 0, 1], ["walk", 2, 3]]);
  assert.equal(tagFor(a, "cocoa"), "idle");
  assert.equal(frameIndex(a, "cocoa", 100), 1);
  assert.deepEqual(advance(null, "cocoa", 5, a), { anim: "cocoa", tag: "idle", start: 5 });
  const b = atlas(4, [["walk", 2, 3]]);
  assert.equal(tagFor(b, "idle"), "walk");
});

// --- the bundled atlases (src/assets/mascots/, generated by scripts/mascot-legacy-atlas.mjs) ---------------------

const file = (stem: string) => ok(JSON.parse(readFileSync(new URL(`../assets/mascots/${stem}.json`, import.meta.url), "utf8")), ONCE);
/** Today's class sheet rows: [name, row, frames, fps] (scripts/mascots.py ORDER). */
const LEGACY: [string, number, number, number][] = [
  ["idle", 0, 4, 4], ["walk", 1, 6, 8], ["shout", 2, 4, 9], ["happy", 3, 6, 10], ["celebrate", 4, 6, 8], ["sad", 5, 4, 3],
  ["held", 6, 4, 6], ["thrown", 7, 4, 12], ["dizzy", 8, 4, 6], ["land", 9, 3, 8], ["rift", 10, 4, 10], ["fight", 11, 6, 8],
  ["cocoa", 12, 6, 4], ["skate", 13, 6, 8], ["gift", 14, 6, 6], ["sparkler", 15, 4, 10], ["snowball", 16, 6, 10],
];

test("the reference rows are ANIMS, in order", () => {
  assert.deepEqual(LEGACY.map(([n]) => n), [...ANIMS]);
});

test("legacy class atlases: every tag has today's rects, frame count, durations and frame at each frame's midpoint", () => {
  for (const [stem, rows] of [["legacy-class", 12], ["legacy-class-winter", 17]] as const) {
    const a = file(stem);
    assert.deepEqual(Object.keys(a.tags), LEGACY.slice(0, rows).map(([n]) => n), stem);
    assert.deepEqual(a.cell, { w: 48, h: 48 });
    for (const [name, row, frames, fps] of LEGACY.slice(0, rows)) {
      const seq = sequence(a.tags[name]);
      assert.equal(seq.length, frames, name);
      seq.forEach((i, f) => {
        assert.deepEqual(a.frames[i].rect, { x: f * 48, y: row * 48, w: 48, h: 48 }, `${name} ${f}`);
        assert.ok(Math.abs(a.frames[i].ms - 1000 / fps) <= 1, `${name} ${f} ms`);
        assert.deepEqual(a.frames[i].feet, { x: 24, y: 48 });
      });
      for (let k = 0; (k + 0.5) * 1000 / fps < 2000; k++) {
        const want = name === "land" || name === "snowball" ? Math.min(k, frames - 1) : k % frames;
        assert.equal(a.frames[frameIndex(a, name, (k + 0.5) * 1000 / fps)].rect.x / 48, want, `${name} at frame ${k}`);
      }
    }
  }
});

test("extra atlases: frames as EXTRAS, one row of the extra's cell", () => {
  for (const [name, x] of Object.entries(EXTRAS)) {
    const a = file(name), seq = sequence(a.tags[name]);
    assert.equal(seq.length, x.frames, name);
    seq.forEach((i, f) => {
      assert.deepEqual(a.frames[i].rect, { x: f * 48, y: 0, w: 48, h: 48 });
      assert.ok(Math.abs(a.frames[i].ms - 1000 / x.fps) <= 1);
      assert.deepEqual(a.frames[i].feet, { x: 24, y: 48 });
    });
  }
});

test("cat atlas: walk 0 → cell (0, 8) feet y 32; walk 1 → col 1; land 0 → cell (2, 13) feet y 31; idle loops; sleep = SLEEP row cell 3", () => {
  const a = file(CAT_SHEET), at = (tag: string, n: number) => a.frames[sequence(a.tags[tag])[n]];
  assert.deepEqual(a.cell, { w: 33, h: 32 });
  assert.deepEqual(at("walk", 0).rect, { x: 0, y: 8 * 32, w: 33, h: 32 });
  assert.deepEqual(at("walk", 0).feet, { x: 16, y: 32 });
  assert.equal(at("walk", 1).rect.x, 33);
  assert.deepEqual(at("land", 0).rect, { x: 2 * 33, y: 13 * 32, w: 33, h: 32 });
  assert.deepEqual(at("land", 0).feet, { x: 16, y: 31 });
  assert.equal(frameIndex(a, "idle", tagMs(a, "idle") + 1), frameIndex(a, "idle", 1));
  assert.deepEqual(at("sleep", 0).rect, { x: 3 * 33, y: 4 * 32, w: 33, h: 32 });
  assert.equal(tagFor(a, "cocoa"), "idle");
  // Every normal animation: the class rows' frame counts and speeds, each a cell the pack's sheet has (its rows' frame
  // counts, the pack's list), feet on one line (dy: the art drifts up to 2 px from row to row).
  const ROW_FRAMES = [4, 4, 4, 5, 5, 5, 5, 4, 8, 4, 3, 7, 3, 7, 13, 6, 8, 3, 5, 3, 2, 4, 2, 5];
  const DY = [-1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, -1, -1, -1, -1, -1, -1, -1];
  for (const [name, , frames, fps] of LEGACY.slice(0, 12)) {
    const seq = sequence(a.tags[name]);
    assert.equal(seq.length, frames, name);
    for (const i of seq) {
      const { rect, feet, ms } = a.frames[i], col = rect.x / 33, row = rect.y / 32;
      assert.ok(row < ROW_FRAMES.length && col < ROW_FRAMES[row], `${name}: cell (${col}, ${row})`);
      assert.deepEqual(feet, { x: 16, y: 32 - DY[row] });
      assert.ok(Math.abs(ms - 1000 / fps) <= 1);
    }
  }
});

test("sheetAtlas: class → legacy-class (scale 2), winter → legacy-class-winter, cat → its own (scale 4, spinThrown), missing winter → normal", () => {
  const have = (s: string) => ["legacy-class", "legacy-class-winter", "little-black-cat"].includes(s);
  assert.deepEqual(LEGACY_CLASS, { atlas: "legacy-class", scale: 2 });
  assert.deepEqual(sheetAtlas("gladiator-m-elyos", false, have), LEGACY_CLASS);
  assert.deepEqual(sheetAtlas("gladiator-m-elyos", true, have), { atlas: "legacy-class-winter", scale: 2 });
  assert.deepEqual(sheetAtlas(CAT_SHEET, false, have), { atlas: "little-black-cat", scale: 4, spinThrown: true });
  assert.deepEqual(sheetAtlas(CAT_SHEET, true, have), MASCOT_ATLASES[CAT_SHEET]);
  assert.deepEqual(sheetAtlas("gladiator-m-elyos", true, (s) => s === "legacy-class"), LEGACY_CLASS);
});

test("SNOWBALL_RELEASE_MS = msToFrame(legacy winter, snowball, 4)", () => {
  assert.equal(msToFrame(file("legacy-class-winter"), "snowball", 4), SNOWBALL_RELEASE_MS);
});

test("little-black-cat.png is byte-identical (SHA-256 pinned)", () => {
  const sum = createHash("sha256").update(readFileSync(new URL("../../public/mascots/little-black-cat.png", import.meta.url))).digest("hex");
  assert.equal(sum, "54fc7282792b5ad35a440792b7d0da762d332a94beee84c6ec80935ab71ec04d");
});

test("the template's example.json parses and has every ANIMS tag", () => {
  const a = ok(JSON.parse(readFileSync(new URL("../../art/mascot-template/example.json", import.meta.url), "utf8")), ONCE);
  assert.deepEqual(Object.keys(a.tags), [...ANIMS]);
  assert.deepEqual(a.cell, { w: 64, h: 64 });
  assert.ok(a.frames.every((f) => f.feet.x === 32 && f.feet.y === 58));
  assert.equal(a.tags.land.repeat, 1);
  assert.equal(a.tags.snowball.repeat, 1);
  assert.equal(a.tags.idle.repeat, 0);
  for (const [name, row, frames, fps] of LEGACY) {
    const seq = sequence(a.tags[name]);
    assert.equal(seq.length, frames, name);
    seq.forEach((i, f) => {
      assert.deepEqual(a.frames[i].rect, { x: f * 64, y: row * 64, w: 64, h: 64 });
      assert.equal(a.frames[i].ms, Math.round(1000 / fps));
    });
  }
});

test("advance moves off a tag the atlas doesn't hold or a fallback once the anim's own tag exists (atlas swapped)", () => {
  const normal = atlas(2, [["idle", 0, 1]]), winter = atlas(4, [["idle", 0, 1], ["cocoa", 2, 3]]);
  const p = advance(null, "cocoa", 0, normal);
  assert.equal(p.tag, "idle");
  assert.deepEqual(advance(p, "cocoa", 500, winter), { anim: "cocoa", tag: "cocoa", start: 0 });
  const gone = { anim: "walk", tag: "idle>walk", start: 0 };
  assert.deepEqual(advance(gone, "walk", 50, normal), { anim: "walk", tag: "idle", start: 0 });
});

test("every bundled atlas parses, MASCOT_ATLASES' atlases exist, a snowball tag releases before the throw ends", () => {
  const stems = readdirSync(new URL("../assets/mascots/", import.meta.url)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  for (const m of Object.values(MASCOT_ATLASES)) assert.ok(stems.includes(m.atlas), m.atlas);
  assert.ok(stems.includes(LEGACY_CLASS.atlas));
  for (const stem of stems) {
    const a = file(stem);
    if (a.tags.snowball) assert.ok(msToFrame(a, "snowball", 4) < SNOWBALL_MS, `${stem}: the ball leaves after the throw ends`);
  }
});
