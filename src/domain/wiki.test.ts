// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSeason } from "./season.ts";
import { DUNGEONS, doubt, itemLevelRange, seasonMissions, val } from "./wiki.ts";

test("wiki: unique ids, every dungeon has modes, a final boss and sources", () => {
  assert.equal(new Set(DUNGEONS.map((d) => d.id)).size, DUNGEONS.length);
  for (const d of DUNGEONS) {
    assert.ok(d.modes.length && d.sources.length, d.id);
    assert.ok(d.bosses.some((b) => b.role === "final"), d.id);
    // The page's each-block keys: a duplicate breaks the render.
    const unique = (xs: string[]) => new Set(xs).size === xs.length;
    assert.ok(unique(d.modes.map((m) => m.name)) && unique(d.sources.map((s) => s.name))
      && unique(d.bosses.map((b) => val(b.name))), d.id);
  }
});

test("wiki: season missions found by dungeon name (fails if the data file's names drift)", () => {
  const file = loadSeason(JSON.parse(readFileSync(new URL("../assets/season-missions.json", import.meta.url), "utf8")));
  const deus = seasonMissions("Deus Research Base", file).filter((m) => !m.weekly);
  assert.deepEqual(deus.map((m) => m.name), [1, 2, 3, 4].map((n) => `Deus Research Base Stage ${n}`));
  assert.deepEqual(deus.map((m) => m.coins), [1460, 2510, 4080, 5660], "the sheet's exact totals where the window rounds");
  assert.deepEqual(seasonMissions("Deus Research Base", null), []);
});

test("wiki: values and item level range", () => {
  assert.equal(val("700"), "700");
  assert.equal(doubt({ v: "x", note: "why" }), "why");
  assert.equal(doubt("700"), "");
  assert.equal(itemLevelRange(DUNGEONS.find((d) => d.id === "krao")!), "200–2,600");
  assert.equal(itemLevelRange(DUNGEONS.find((d) => d.id === "horn")!), "2,100");
});
