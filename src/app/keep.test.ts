// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData } from "../domain/save-file.ts";
import { setKeep } from "./keep.ts";

test("setKeep saves under the character's key", () => {
  const data = defaultData();
  assert.deepEqual(data.keptLines, {});
  setKeep(data, "Randronirk", 2018, "Ring2", "Ring X", "HP");
  assert.deepEqual(data.keptLines, { "randronirk@2018": { Ring2: { item: "Ring X", lines: ["HP"] } } });
});
