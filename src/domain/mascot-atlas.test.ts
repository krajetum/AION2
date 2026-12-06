import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, frameIndex, msToFrame, parseAseprite, sequence, stepIndex, tagFor, tagMs, type Atlas } from "./mascot-atlas.ts";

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
