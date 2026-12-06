import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAseprite, type Atlas } from "./mascot-atlas.ts";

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
