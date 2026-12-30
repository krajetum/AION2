import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData } from "../domain/save-file.ts";
import type { DaevanionPreset } from "../domain/daevanion.ts";
import { deletePreset, renamePreset, savePreset } from "./daevanion.ts";

const p = (name: string, className = "Templar", points = 10): DaevanionPreset =>
  ({ name, className, points: { Ariel: points }, mode: "pool", order: {}, mins: {}, require: [], avoid: [], connect: false, owned: [] });

test("savePreset adds, and replaces the same name of the same class (any case) in place", () => {
  const d = defaultData();
  savePreset(d, p("PvE"));
  savePreset(d, p("Boss", "Cleric"));
  savePreset(d, p("pve", "templar", 50));
  assert.deepEqual(d.daevanionPresets.map((x) => [x.name, x.className, x.points.Ariel]), [["pve", "templar", 50], ["Boss", "Cleric", 10]]);
});

test("savePreset ignores an empty name", () => {
  const d = defaultData();
  savePreset(d, p("  "));
  assert.deepEqual(d.daevanionPresets, []);
});

test("renamePreset refuses a taken name, keeps the rest", () => {
  const d = defaultData();
  savePreset(d, p("A"));
  savePreset(d, p("B"));
  savePreset(d, p("A", "Cleric"));
  assert.equal(renamePreset(d, "Templar", "A", "b"), false);
  assert.equal(renamePreset(d, "Templar", "A", " C "), true);
  assert.deepEqual(d.daevanionPresets.map((x) => `${x.className}:${x.name}`), ["Templar:C", "Templar:B", "Cleric:A"]);
  assert.equal(renamePreset(d, "Templar", "missing", "D"), false);
});

test("deletePreset removes only that class's preset", () => {
  const d = defaultData();
  savePreset(d, p("A"));
  savePreset(d, p("A", "Cleric"));
  deletePreset(d, "templar", "a");
  assert.deepEqual(d.daevanionPresets.map((x) => x.className), ["Cleric"]);
});
