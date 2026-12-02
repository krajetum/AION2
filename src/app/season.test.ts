// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData, normalize } from "../domain/save-file.ts";
import type { MeterSeason } from "../domain/missions.ts";
import { cleanSeasonMissions } from "../domain/season.ts";
import { CURRENCIES } from "../domain/wallet.ts";
import { setCardCounted, takeSeasonMissions } from "./season.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const season = (owner: string | null, counters: [number, number, number, number][]): MeterSeason =>
  ({ owner, atMs: NOW, counters: counters.map(([id, value, steps, ms]) => ({ id, value, steps, ms })) });

test("kept per character name; another owner and no owner ignored", () => {
  const data = defaultData();
  assert.equal(takeSeasonMissions(data, season("Main", [[240111000, 3329, 2, NOW - 1000], [220000100, 280, 0, NOW]]), "Main", NOW), true);
  assert.deepEqual(data.seasonMissions.Main.counters, { 240111000: [3329, 2, NOW - 1000], 220000100: [280, 0, NOW] });
  assert.equal(data.seasonMissions.Main.atMs, NOW);
  assert.equal(takeSeasonMissions(data, season("Main", [[240111000, 3329, 2, NOW - 1000]]), "Main", NOW + 200), false, "nothing new");
  assert.equal(data.seasonMissions.Main.atMs, NOW, "the time of the last change");
  assert.equal(takeSeasonMissions(data, season("Alt", [[240111000, 1, 0, NOW]]), "Main", NOW), false);
  assert.equal(takeSeasonMissions(data, season(null, [[240111000, 1, 0, NOW]]), "Main", NOW), false);
  assert.equal(takeSeasonMissions(data, season("main", [[240111000, 3400, 2, NOW]]), "Main", NOW + 400), true, "the app's name, any case");
  assert.equal(data.seasonMissions.Main.counters[240111000][0], 3400);
  assert.equal(takeSeasonMissions(data, null, "Main", NOW), false);
});

test("a card left out of realistic, and back", () => {
  const data = defaultData();
  setCardCounted(data, "Main", 240111300, false);
  assert.deepEqual(data.seasonMissions.Main.off, ["240111300"]);
  setCardCounted(data, "Main", 240111300, false);
  assert.deepEqual(data.seasonMissions.Main.off, ["240111300"]);
  setCardCounted(data, "Main", 240111300, true);
  assert.deepEqual(data.seasonMissions.Main.off, []);
});

test("saved season missions cleaned on load", () => {
  const raw = { Main: { atMs: NOW, counters: { 240111000: [1, 0, NOW], 999: [1, 0, 0], 240211000: ["x", 0, 0] }, off: ["240111300", 5] }, " ": {} };
  assert.deepEqual(cleanSeasonMissions(raw), { Main: { atMs: NOW, counters: { 240111000: [1, 0, NOW] }, off: ["240111300"] } });
  assert.deepEqual(normalize({ ...defaultData(), seasonMissions: raw } as any).seasonMissions, cleanSeasonMissions(raw));
  assert.deepEqual(defaultData().seasonMissions, {});
});

test("the wallet shows the Season Oath Coins", () => {
  assert.equal(CURRENCIES.find((c) => c.code === 930_100_019)?.name, "Season Oath Coins");
});

test("review: counters and Counted go to the save's existing name in any case", () => {
  const data = defaultData();
  data.seasonMissions.kiizune = { atMs: 1, counters: {}, off: [] };
  takeSeasonMissions(data, season("Kiizune", [[240111000, 5, 0, NOW]]), "Kiizune", NOW);
  setCardCounted(data, "KIIZUNE", 240111000, false);
  assert.deepEqual(Object.keys(data.seasonMissions), ["kiizune"]);
  assert.deepEqual(data.seasonMissions.kiizune.counters[240111000], [5, 0, NOW]);
  assert.deepEqual(data.seasonMissions.kiizune.off, ["240111000"]);
});
