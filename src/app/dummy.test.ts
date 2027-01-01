// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteGroup, deleteRun, renameRun, setNotes } from "./dummy.ts";
import type { DummyRun } from "../domain/dummy.ts";

const run = (id: string, group: string): DummyRun => ({ id, group, name: `Run ${id}`, notes: "", goal: "time", limitMs: 60_000, damageGoal: null,
  endMs: 0, battleTimeMs: 60_000, boss: "Training dummy", maxHp: 0, killed: false, mapId: null, char: "A", gearScore: null, combatPower: null, rows: [] });

test("rename / notes / delete run / delete group", () => {
  const list = [run("1", "g"), run("2", "g"), run("3", "h")];
  const r = renameRun(list, "2", "  Full buffs ");
  assert.deepEqual(r.map((x) => x.name), ["Run 1", "Full buffs", "Run 3"]);
  assert.equal(renameRun(list, "2", "   ")[1].name, "Run 2", "an empty name keeps the old one");
  assert.equal(list[1].name, "Run 2", "the input is left alone");
  assert.equal(setNotes(list, "3", "no scrolls")[2].notes, "no scrolls");
  assert.deepEqual(deleteRun(list, "1").map((x) => x.id), ["2", "3"]);
  assert.deepEqual(deleteGroup(list, "g").map((x) => x.id), ["3"]);
});
