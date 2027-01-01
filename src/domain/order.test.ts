// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { moveTo } from "./order.ts";

test("moveTo moves an item to any index", () => {
  assert.deepEqual(moveTo(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveTo(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveTo(["a", "b", "c"], 1, 1), ["a", "b", "c"]);
  assert.deepEqual(moveTo(["a", "b"], 0, 9), ["b", "a"], "clamped to the end");
  assert.deepEqual(moveTo(["a", "b"], 0, -3), ["a", "b"], "clamped to the start");
  assert.deepEqual(moveTo(["a", "b"], 5, 0), ["a", "b"], "from out of range = a copy");
  const src = ["a", "b"];
  moveTo(src, 0, 1);
  assert.deepEqual(src, ["a", "b"], "the input is left alone");
});
