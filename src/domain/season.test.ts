// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ResetConfig } from "../config.ts";
import { claimedOf, seasonSummary, SEASONAL, stepCoins, weekLeft, WEEKLY, weeksLeft } from "./season.ts";
import { emptySeason } from "./season.ts";

const C: ResetConfig = {
  timeZone: "UTC",
  daily: { hour: 7, minute: 0 },
  weekly: { weekday: 3, hour: 7, minute: 0 },
  monthly: { day: 1, hour: 7, minute: 0 },
  cloudMerchantMinute: 0,
};

test("summary matches the sheet (2026-10-20)", () => {
  const claimed = {
    "Street Fighter (50→500 kill)": 1250, "Artifact Assault": 1500, "Coins to Make Me Shine": 1800,
    "Wandering Wraith of the Floating Island": 1120, "No Time to Rest": 1000, "Peering into the Abyss": 700,
    "All I Have Is Two Wings": 2020, "Scars of Glory": 560, "Missed by a Hair": 700, "I Don't Fear Death": 420,
    "Deus Research Base Stage 1": 250, "Deus Research Base Stage 2": 500, "Shattered Arkanis Stage 1": 1460,
    "Shattered Arkanis Stage 2": 500, "Tower of Trials": 2850, "Hand-to-Hand Combat": 1380,
    "Tribulation of Aponos": 700, "Tribulation of Duduri and Dodori": 700,
  };
  const weeks = weeksLeft(Date.parse("2026-10-20T12:00:00Z"), C, "2026-12-16");
  assert.equal(weeks, 8);
  const s = seasonSummary({ coins: 79710, thisWeek: 4200, claimed, hardPvp: {}, excluded: {} }, weeks);
  assert.equal(s.weeklyCoins, 33300);
  assert.equal(s.weeklyAp, 48230);
  assert.equal(s.futureWeekly, 266400);
  assert.equal(s.seasonalRemaining, 175820);
  assert.equal(s.totalObtainable, 446420);
  assert.equal(s.maxAtEnd, 526130);
  assert.equal(s.hardPvpRemaining, 30680);
  assert.equal(s.realistic, 415740);
  assert.equal(s.realisticEnd, 495450);
  assert.deepEqual(s.tabs.find((t) => t.tab === "Nightmare"), { tab: "Nightmare", weekly: 3060, total: 67450, remaining: 67450 });
});

test("step coins: all = total, none = 0, partial = estimate", () => {
  assert.deepEqual(stepCoins(16700, 5, 5), { coins: 16700, exact: true });
  assert.deepEqual(stepCoins(16700, 5, 0), { coins: 0, exact: true });
  assert.deepEqual(stepCoins(16700, 5, 2), { coins: 6680, exact: false });
});

test("claimed: all steps exact, typed amount beats an estimate", () => {
  const m = SEASONAL[0], s = emptySeason();
  s.steps = { [m.name]: m.steps };
  assert.deepEqual(claimedOf(m, s), { coins: m.coins, exact: true });
  s.steps = { [m.name]: 1 }; s.claimed[m.name] = 1250;
  assert.deepEqual(claimedOf(m, s), { coins: 1250, exact: true });
  delete s.claimed[m.name];
  assert.equal(claimedOf(m, s).exact, false);
});

test("week left: ticked steps this week, a new week starts over", () => {
  const s = emptySeason(), wk = 1000, full = WEEKLY.reduce((a, m) => a + m.coins, 0);
  assert.equal(weekLeft(s, wk).coins, full);
  s.weekOf = wk; s.weekSteps = { [WEEKLY[0].name]: WEEKLY[0].steps, [WEEKLY[1].name]: 1 };
  const w = weekLeft(s, wk);
  assert.equal(w.list.some((x) => x.m.name === WEEKLY[0].name), false);
  assert.equal(w.exact, false); // one partial mission
  assert.equal(weekLeft(s, 2000).coins, full); // next week
  const sum = seasonSummary(s, 0, wk);
  assert.equal(sum.thisWeek, w.coins);
});

// ── Season missions from the game (auto-missions part 2) ──────────────────────────────────────────────
import { readFileSync } from "node:fs";
import { cardsFor, isSeasonId, loadSeason, valueText } from "./season.ts";

const FILE = loadSeason(JSON.parse(readFileSync(new URL("../assets/season-missions.json", import.meta.url), "utf8")));
const S1 = { name: "Season 1", end: "2026-12-16" };
const NOW = Date.parse("2026-12-02T15:00:00Z");

test("every card's id and steps from the data", () => {
  assert.ok(FILE);
  assert.equal(FILE.cards.filter((c) => c.cadence === "season").length, 35);
  assert.equal(FILE.cards.filter((c) => c.cadence === "weekly").length, 31);
  assert.equal(new Set(FILE.cards.map((c) => c.id)).size, 66);
  for (const c of FILE.cards) {
    assert.ok(isSeasonId(c.id), `${c.id} matches the pattern`);
    assert.equal(Math.floor(c.id / 1e6) % 10, ["Abyss", "Arena", "Transcendence", "Nightmare", "Challenge"].indexOf(c.tab), `${c.name}'s tab`);
    assert.equal(Math.floor(c.id / 1e5) % 10, c.cadence === "season" ? 1 : 2, `${c.name}'s cadence`);
    // Targets as the window shows them: rising, except Toward Greater Power's two objectives (extract 10, then transmute 1).
    assert.ok(c.steps.length > 0 && c.steps.every((s, i) => s.target > 0 && (i === 0 || s.target >= c.steps[i - 1].target || c.id === 242211300)), `${c.name}'s targets`);
  }
  const shine = FILE.cards.find((c) => c.id === 240111500)!;
  assert.equal(shine.name, "Coins to Make Me Shine");
  assert.deepEqual(shine.steps[0], { target: 50_000, trophies: 300, coins: 750, ap: 1500 });
  assert.deepEqual(FILE.exactTotals[240111500], { coins: 4910, ap: 9820 });
});

test("the data agrees with a login table's steps (16:00, 2026-12-02)", () => {
  // id → [value, steps redeemed] as the game sent them: steps redeemed never past the steps reached.
  const table: [number, number, number][] = [[240111000, 2988, 2], [240111100, 180, 2], [240111200, 10000, 3], [240111300, 500, 5],
    [240111400, 30, 2], [240111500, 1_000_000, 4], [240111600, 15, 3], [240111700, 10, 3], [240211000, 6, 1], [241111400, 92, 2],
    [241111500, 44, 1], [241111600, 140, 2], [241111700, 11, 1], [241111800, 20, 1], [242112700, 3, 3], [243110800, 11, 11],
    [244111200, 10, 3], [244111400, 8, 8], [244111500, 5, 2], [244111600, 10, 3], [244111700, 30, 3], [244111800, 250, 5],
    [244210900, 4, 2], [244211300, 30, 3]];
  for (const [id, value, steps] of table) {
    const c = FILE!.cards.find((x) => x.id === id)!;
    const reached = c.steps.filter((s) => value >= s.target).length;
    assert.ok(steps <= reached, `${c.name}: ${steps} redeemed, ${reached} reached`);
  }
});

test("an unknown id shows by position and stays out of the totals", () => {
  const cards = cardsFor(FILE, [240111000, 240111800, 240111900, 220000100], NOW, S1);
  assert.equal(cards.length, 3, "the week's trophies are no card");
  assert.equal("name" in cards[0], true);
  assert.deepEqual(cards.slice(1), [
    { id: 240111800, tab: "Abyss", cadence: "season", position: 9 },
    { id: 240111900, tab: "Abyss", cadence: "season", position: 10 },
  ]);
});

test("past the season's end, or another season, every card by position", () => {
  const after = cardsFor(FILE, [240111000, 241210800], Date.parse("2026-12-17T00:00:00Z"), S1);
  assert.deepEqual(after.map((c) => "name" in c), [false, false]);
  assert.deepEqual(after[1], { id: 241210800, tab: "Arena", cadence: "weekly", position: 1 });
  assert.equal(cardsFor(FILE, [240111000], NOW, { name: "Season 2", end: "2027-03-01" }).every((c) => !("name" in c)), true);
  assert.equal(cardsFor(null, [240111000], NOW, S1).every((c) => !("name" in c)), true);
});

test("minutes shown in hours", () => {
  const peering = FILE!.cards.find((c) => c.id === 240111000)!;
  assert.equal(valueText(peering, 3329), "55 h");
  assert.equal(valueText(peering, peering.steps[2].target), "60 h");
  assert.equal(valueText(peering, 24), "24 min");
  const wraith = FILE!.cards.find((c) => c.id === 240111200)!;
  assert.equal(valueText(wraith, 4894), "4,894");
});

test("a malformed data file is refused", () => {
  assert.equal(loadSeason({ season: "Season 1", end: "2026-12-16", cards: [{ id: "x" }] }), null);
  assert.equal(loadSeason(null), null);
});

import { cardStates, seasonTotals, seasonWeeks, type SeasonFile, type SeasonKept } from "./season.ts";

// A small season: one season card (3 steps, one with an exact total) and two weekly cards.
const MINI: SeasonFile = {
  season: "Season 1", end: "2026-12-16", exactTotals: { 240111000: { coins: 300, ap: 0 } },
  cards: [
    { id: 240111000, tab: "Abyss", cadence: "season", name: "Long", confirmed: true,
      steps: [{ target: 1, trophies: 10, coins: 100, ap: 0 }, { target: 2, trophies: 20, coins: 90, ap: 0 }, { target: 3, trophies: 30, coins: 90, ap: 0 }] },
    { id: 240211000, tab: "Abyss", cadence: "weekly", name: "Weekly A", confirmed: true,
      steps: [{ target: 5, trophies: 1, coins: 10, ap: 100 }, { target: 10, trophies: 2, coins: 20, ap: 200 }] },
    { id: 241210800, tab: "Arena", cadence: "weekly", name: "Weekly B", confirmed: false, steps: [{ target: 3, trophies: 5, coins: 50, ap: 0 }] },
  ],
};
const WEEK = Date.parse("2026-12-02T07:00:00Z"), T = Date.parse("2026-12-02T15:00:00Z");
const kept = (counters: Record<string, [number, number, number]>, off: string[] = []): SeasonKept => ({ atMs: T, counters, off });
const sum = (trophies: number, coins: number, ap: number) => ({ trophies, coins, ap });

test("no kept data → empty states", () => {
  assert.deepEqual(cardStates(MINI, undefined, WEEK, T), []);
});

test("states: value, steps redeemed, ready; an id the file lacks by position", () => {
  const st = cardStates(MINI, kept({ 240111000: [2, 1, T], 240211000: [6, 0, T], 244210900: [4, 2, T] }), WEEK, T);
  const by = (id: number) => st.find((s) => s.card.id === id)!;
  assert.deepEqual([by(240111000).value, by(240111000).done, by(240111000).ready], [2, 1, true]);
  assert.deepEqual([by(240211000).value, by(240211000).done, by(240211000).ready], [6, 0, true]);
  assert.deepEqual([by(241210800).value, by(241210800).done, by(241210800).ready], [0, 0, false], "no counter yet: 0");
  assert.deepEqual(by(244210900).card, { id: 244210900, tab: "Challenge", cadence: "weekly", position: 1 });
  assert.equal(by(244210900).counted, false, "outside the totals");
});

test("totals: whole, done, left", () => {
  const st = cardStates(MINI, kept({ 240111000: [2, 1, T], 240211000: [6, 1, T] }), WEEK, T);
  const t = seasonTotals(st, MINI, 9, 2);
  assert.deepEqual(t.season.whole, sum(60, 300, 0), "the exact total for the card's coins");
  assert.deepEqual(t.season.done, sum(10, 100, 0));
  assert.deepEqual(t.season.left, sum(50, 180, 0));
  // Weekly sum = 8 trophies, 80 coins, 300 AP a week.
  assert.deepEqual(t.weekly.whole, sum(72, 720, 2700));
  assert.deepEqual(t.weekly.done, sum(1, 10, 100), "this week's redeemed steps");
  assert.deepEqual(t.weekly.left, sum(7 + 16, 70 + 160, 200 + 600), "this week's still to redeem + 2 more weeks");
  assert.deepEqual(t.all.left, sum(50 + 23, 180 + 230, 800));
  assert.deepEqual(t.all.leftCounted, t.all.left);
});

test("a redeem moves done and left", () => {
  const before = seasonTotals(cardStates(MINI, kept({ 240111000: [2, 1, T] }), WEEK, T), MINI, 9, 2);
  const after = seasonTotals(cardStates(MINI, kept({ 240111000: [2, 2, T] }), WEEK, T), MINI, 9, 2);
  assert.equal(after.season.done.coins - before.season.done.coins, 90);
  assert.equal(before.season.left.coins - after.season.left.coins, 90);
  assert.equal(after.all.done.trophies - before.all.done.trophies, 20);
});

test("after the weekly reset a counter not resent counts 0, one resent counts", () => {
  const next = WEEK + 7 * 864e5;
  const st = cardStates(MINI, kept({ 240211000: [10, 2, T], 241210800: [3, 1, next + 1000], 240111000: [3, 3, T] }), next, next + 5000);
  const by = (id: number) => st.find((s) => s.card.id === id)!;
  assert.deepEqual([by(240211000).value, by(240211000).done], [0, 0], "last week's");
  assert.deepEqual([by(241210800).value, by(241210800).done], [3, 1], "this week's");
  assert.deepEqual([by(240111000).value, by(240111000).done], [3, 3], "season cards stay");
});

test("counted off leaves leftCounted", () => {
  const st = cardStates(MINI, kept({}, ["240111000"]), WEEK, T);
  const t = seasonTotals(st, MINI, 9, 2);
  assert.equal(st.find((s) => s.card.id === 240111000)!.counted, false);
  assert.deepEqual(t.all.leftCounted, { trophies: t.all.left.trophies - 60, coins: t.all.left.coins - 280, ap: t.all.left.ap });
});

test("seasonWeeks: the weekly periods from the start to the end", () => {
  // Weekly reset Wednesday 07:00 UTC: 2026-10-15 → 2026-12-16 00:00 crosses 8 resets: 9 weeks.
  assert.equal(seasonWeeks("2026-10-15", "2026-12-16", C), 9);
  assert.equal(seasonWeeks("2026-12-02", "2026-12-16", C), 2, "from a reset day before its reset: that week counts");
});
