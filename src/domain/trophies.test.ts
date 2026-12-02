import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultData } from "./save-file.ts";
import { readFileSync } from "node:fs";
import { loadSeason } from "./season.ts";
import { nextTier, progress, stars, tally, trophies, type Trophy } from "./trophies.ts";

const t = (value: number, tiers = [1, 10, 50]): Trophy => ({ id: "x", name: "X", what: "", value, tiers });

test("stars, the next tier and the progress towards it", () => {
  assert.equal(stars(t(0)), 0);
  assert.equal(nextTier(t(0)), 1);
  assert.equal(stars(t(10)), 2);
  assert.equal(nextTier(t(10)), 50);
  assert.equal(progress(t(30)), 0.5); // half way from 10 to 50
  assert.equal(stars(t(99)), 3);
  assert.equal(nextTier(t(99)), null);
  assert.equal(progress(t(99)), 1);
});

test("trophies count what the app keeps; a fresh install has none", () => {
  const d = defaultData(), c = d.characters[0].id, now = new Date(2026, 5, 1).getTime();
  assert.deepEqual(tally(trophies(d, [], c, now)).earned, 0);
  d.map.found = [{ x: 0, y: 0, z: 0, code: null, atMs: 1, byYou: true }, { x: 1, y: 1, z: 0, code: null, atMs: 2, byYou: false }];
  d.history.dailies[c] = [1, 2, 3, 4, 5, 6, 7];
  d.pets.Me = { atMs: 1, pets: [{ id: 1, level: 3, points: 0 }, { id: 2, level: 2, points: 0 }] };
  const by = Object.fromEntries(trophies(d, [], c, now).map((x) => [x.id, x]));
  assert.equal(by.cubes.value, 1);
  assert.equal(stars(by.days), 2);
  assert.equal(by.pets.value, 1);
  assert.equal(tally(Object.values(by)).earned, 4);
  // Every trophy's tiers go up, so "the next tier" is always the smallest not reached.
  for (const x of Object.values(by)) assert.deepEqual(x.tiers, [...x.tiers].sort((a, b) => a - b), x.id);
});

test("Oath keeper from the game's counters: season cards with every step redeemed, by the character's name", () => {
  const file = loadSeason(JSON.parse(readFileSync(new URL("../assets/season-missions.json", import.meta.url), "utf8")));
  const d = defaultData(), c = d.characters[0].id, now = Date.UTC(2026, 11, 2);
  d.seasonMissions.main = { atMs: now, off: [], counters: {
    240111700: [10, 3, now], 243110800: [11, 11, now], 240111000: [3329, 2, now], // two done, one not
    240211000: [20, 3, now], // a weekly card: not counted
  } };
  const oath = trophies(d, [], c, now, file).find((x) => x.id === "season")!;
  assert.equal(oath.value, 2);
  assert.equal(oath.tiers.at(-1), 35, "every season card");
  assert.equal(trophies(d, [], c, now, null).find((x) => x.id === "season")!.value, 0);
});
