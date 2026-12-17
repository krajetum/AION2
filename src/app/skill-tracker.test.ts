// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData } from "../domain/save-file.ts";
import { setSkillPick, takeSkillCasts } from "./skill-tracker.ts";

const taunt = { skill: 12120040, name: "Taunt", castMs: 1_000, cdMs: 21_750 };

test("skill tracker app: no profile records nothing", () => {
  const d = defaultData();
  assert.equal(takeSkillCasts(d, undefined, [taunt]), false);
  assert.equal(takeSkillCasts(d, "Main", undefined), false);
  assert.deepEqual(d.skillTracker, {});
});

test("skill tracker app: casts go on the played character, a pick on the named one", () => {
  const d = defaultData();
  assert.equal(takeSkillCasts(d, "Main", [taunt]), true);
  setSkillPick(d, "MAIN", 12120040);
  assert.deepEqual(d.skillTracker.main.picked, [12120040]);
  setSkillPick(d, "Main", 12120040);
  assert.deepEqual(d.skillTracker.main.picked, []);
});
