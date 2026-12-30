import { test } from "node:test";
import assert from "node:assert/strict";
import { GUIDE_BORDER, gripAt, HOLD_MS, pressOutcome } from "./guide.ts";

test("gripAt: corners, edges, band, inside", () => {
  const b = GUIDE_BORDER, w = 500, h = 400;
  assert.equal(gripAt(2, 2, w, h, b), "NorthWest");
  assert.equal(gripAt(w - 3, h - 3, w, h, b), "SouthEast");
  assert.equal(gripAt(w - 3, b + 5, w, h, b), "NorthEast"); // within 2 × band of the corner
  assert.equal(gripAt(250, 3, w, h, b), "North");
  assert.equal(gripAt(w - 2, 200, w, h, b), "East");
  assert.equal(gripAt(250, h - 1, w, h, b), "South");
  assert.equal(gripAt(4, 200, w, h, b), "West");
  assert.equal(gripAt(b + 1, 200, w, h, b), null);          // just inside the band
  assert.equal(gripAt(250, 200, w, h, b), null);          // inside: the game's
});

test("pressOutcome: dragged at once resizes, held then dragged moves, a short click nothing", () => {
  assert.equal(pressOutcome(120, 6), "resize");             // dragged before the hold: like an image editor's edge
  assert.equal(pressOutcome(HOLD_MS, 0), "move");           // held still: then the drag moves it
  assert.equal(pressOutcome(HOLD_MS + 100, 6), "move");
  assert.equal(pressOutcome(HOLD_MS - 50, 0), "wait");      // still deciding
});
