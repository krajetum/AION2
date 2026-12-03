import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Equipment, ItemDetail, Piece } from "./armory.ts";
import { buildUpgrades, type Tables } from "./upgrades.ts";
import { rankTable } from "./reroll.ts";

// Tables as literals (node --test takes no Vite JSON imports): a Gladiator's weapon, ring and Chalice.
const T: Tables = {
  bis: { Gladiator: {
    Weapon: [{ stat: "Combat Speed", value: "13%", pct: 100 }, { stat: "Might", value: "32", pct: 100 }, { stat: "Damage Boost", value: "7%", pct: 99 }],
    Ring: [{ stat: "Might", value: "14", pct: 100 }, { stat: "Attack", value: "29", pct: 99 }, { stat: "Overhead Slam", value: "+1", pct: 75 }],
    Arcana1: [{ stat: "Overhead Slam", value: "+4" }, { stat: "Attack Preparation", value: "+3" }, { stat: "Experienced Counterstrike", value: "+1" }, { stat: "Impact Hit", value: "+1" }],
  } },
  mine: {},
  carry: { Gladiator: { Weapon: { "Combat Speed": 100, Might: 100, "Damage Boost": 99 }, Ring: { Might: 100, Attack: 99, Precision: 94 } } },
  ranks: { tiers: { S: 100, A: 80, B: 60, C: 20 }, slots: { Weapon: [["Combat Speed", "S"], ["Damage Boost", "S"], ["Might", "A"]] } },
};

const piece = (slot: number, slotName: string, grade = "Unique"): Piece => ({ id: slot, name: `P${slot}`, grade, icon: "", enchant: 0, exceed: 0, slot, slotName });
const detail = (sub: string[], skills: [string, number][] = [], random = true, added?: string): ItemDetail => ({
  name: "x", grade: "Unique", category: "", level: 102, maxEnchant: 15, main: [], manastones: [], godstones: [], set: null, random,
  sub: sub.map((name) => ({ id: name, name, value: "1", added: name === added })), skills: skills.map(([name, level]) => ({ name, level })),
});
const eqOf = (gear: Piece[], accessories: Piece[], arcana: Piece[]): Equipment => ({
  gear, accessories, arcana, pet: null, wing: null, stigma: [],
  active: [{ id: 1, name: "Overhead Slam", icon: "", level: 18, equipped: false }, { id: 2, name: "Attack Preparation", icon: "", level: 21, equipped: false }],
  passive: [{ id: 3, name: "Impact Hit", icon: "", level: 6, equipped: false }],
});

test("buildUpgrades matches the old Equipment logic", () => {
  const weapon = piece(1, "MainHand"), belt = piece(10, "Belt"), ring = piece(14, "Ring1"), chalice = piece(41, "Arcana1"), parch = piece(42, "Arcana2", "Legend");
  const eq = eqOf([weapon, belt], [ring], [chalice, parch]);
  const details = {
    1: detail(["Combat Speed", "Might", "Block", "HP"]),
    10: detail(["Attack"], [], false),
    14: detail(["Might", "Attack", "Precision"], [["Overhead Slam", 1]], true, "Precision"),
    41: detail([], [["Overhead Slam", 4], ["Attack Preparation", 2], ["Keen Strike", 2], ["Leaping Slam", 1]]),
    42: detail([], [["Overhead Slam", 2]]),
  };
  const up = buildUpgrades(eq, details, "Gladiator", T);
  assert.deepEqual(up.plans.map((x) => x.p.slot).sort(), [1, 14]); // the belt can't be rerolled
  assert.deepEqual(up.todo.map((x) => x.p.slot), [1]);
  assert.deepEqual(up.done.map((x) => x.p.slot), [14]);
  const w = up.todo[0];
  assert.deepEqual(w.plan.steps.map((s) => s.line), ["Block"]); // one wanted line missing (Damage Boost): the least likely junk line goes
  assert.deepEqual(w.plan.missing, ["Damage Boost"]);
  assert.ok(w.ranked && w.ranked["Combat Speed"].rank === "S"); // the static's ranks where the slot has them
  assert.equal(up.done[0].ranked, null); // rings: carry shares
  assert.deepEqual(w.lines, ["Combat Speed", "Might", "Block", "HP"]);
  assert.equal(up.arcana.length, 1);
  assert.equal(up.arcana[0].slot, "Arcana1");
  assert.deepEqual(up.arcana[0].plan.missing, ["Experienced Counterstrike", "Impact Hit"]);
  assert.deepEqual(up.notUnique, ["P42"]);
  assert.deepEqual(up.totals["Overhead Slam"], { level: 18, passive: false });
  assert.deepEqual(up.totals["Impact Hit"], { level: 6, passive: true });
});

test("everything ideal: todo empty, done full", () => {
  const ring = piece(14, "Ring1");
  const up = buildUpgrades(eqOf([], [ring], []), { 14: detail(["Might", "Attack", "Precision"], [["Overhead Slam", 1]], true, "Might") }, "Gladiator", T);
  assert.equal(up.todo.length, 0);
  assert.equal(up.done.length, 1);
  assert.deepEqual(buildUpgrades(null, {}, "Gladiator", T), { plans: [], todo: [], done: [], arcana: [], notUnique: [], totals: {} });
});

test("ranks.json: rings ranked Might S, Precision B, Attack B, every active skill A", () => {
  const file = JSON.parse(readFileSync(new URL("../assets/ranks.json", import.meta.url), "utf8"));
  assert.deepEqual(file.slots.Ring.map((r: string[]) => [r[0], r[1]]), [["Might", "S"], ["Precision", "B"], ["Attack", "B"]]);
  assert.deepEqual(file.skillRank, { Ring: "A" });
});

const TR: Tables = { ...T, ranks: { ...T.ranks, slots: { ...T.ranks.slots, Ring: [["Might", "S"], ["Precision", "B"], ["Attack", "B"]] }, skillRank: { Ring: "A" } } };

test("rings: BiS skills at any level worth A, other actives kept, weak lines rerolled", () => {
  const ring = piece(14, "Ring1");
  // Attack Preparation is 21 in the profile: levels never count on rings. It isn't in the BiS ring list: kept, not aimed at.
  const up = buildUpgrades(eqOf([], [ring], []), { 14: detail(["Natural MP Regen", "Attack", "Block"], [["Overhead Slam", 1], ["Attack Preparation", 1]]) }, "Gladiator", TR);
  const r = up.plans[0];
  assert.deepEqual(r.plan.missing.sort(), ["Might", "Precision"]); // no Block / Critical Hit; only the BiS ring skills among skills
  assert.equal(r.plan.lines.find((l) => l.line === "Attack Preparation")!.worth, 50);
  assert.deepEqual(r.plan.steps.map((s) => s.line).sort(), ["Block", "Natural MP Regen"]);
  assert.equal(r.plan.lines.find((l) => l.line === "Overhead Slam")!.worth, 80);
  assert.equal(r.ranked!["Overhead Slam"].rank, "A");
  assert.equal(r.ranked!.Might.rank, "S");
});

test("rings: no actives in the profile, the best-in-slot ring skills at A", () => {
  const ring = piece(14, "Ring1"), eq = { ...eqOf([], [ring], []), active: [] };
  const r = buildUpgrades(eq, { 14: detail(["Natural MP Regen", "Attack", "Might"]) }, "Gladiator", TR).plans[0];
  assert.ok(r.ideal.some((l) => l.stat === "Overhead Slam" && l.pct === 80));
});

test("Randronirk 2026-12-03: rings with 2 BiS skills, Might and Attack come after worse earrings", () => {
  const json = (f: string) => JSON.parse(readFileSync(new URL(`../assets/${f}`, import.meta.url), "utf8"));
  const tables: Tables = { bis: json("bis.json").classes, mine: {}, carry: json("carry.json").classes, ranks: json("ranks.json") };
  // Skills past 20 (Pummel and Judgment 21 with the arcana): never wasted, so never rerolled off a ring.
  const levels: [string, number][] = [["Vicious Strike", 15], ["Pummel", 21], ["Poach", 12], ["Shield Smite", 16], ["Judgment", 21], ["Flash Rampage", 4],
    ["Debilitating Smash", 11], ["Warding Strike", 14], ["Shield Rush", 18], ["Annihilate", 14], ["Punishment", 20], ["Defiance", 1]];
  const ring1 = piece(14, "Ring1"), ring2 = piece(15, "Ring2"), ear = piece(12, "Earring1");
  const eq = { ...eqOf([], [ring1, ring2, ear], []), active: levels.map(([name, level], i) => ({ id: i, name, icon: "", level, equipped: false })) };
  const up = buildUpgrades(eq, {
    14: detail(["Might", "Attack", "HP"], [["Vicious Strike", 1], ["Pummel", 1]]),
    15: detail(["Might", "Attack", "Precision"], [["Judgment", 1], ["Pummel", 1]]),
    12: detail(["Natural MP Regen", "MP", "Might"], [["Fury", 1]]),
  }, "Templar", tables);
  const of = (slot: string) => up.plans.find((x) => x.p.slotName === slot)!;
  assert.deepEqual(of("Ring1").plan.steps.map((s) => s.line), ["HP"]);
  assert.equal(of("Ring2").plan.steps.length, 0);
  for (const r of [of("Ring1"), of("Ring2")]) for (const s of ["Pummel", "Judgment", "Vicious Strike"]) {
    const l = r.plan.lines.find((x) => x.line === s);
    if (l) assert.equal(l.worth, 80, `${s} on ${r.p.slotName}`);
  }
  assert.equal(up.todo[0].p.slotName, "Earring1");
  // Ring2: nothing to reroll (a Philosopher's Stone line can still be added): last.
  assert.equal(up.plans.at(-1)!.p.slotName, "Ring2");
});

test("a kept line is worth 100 and never rerolled", () => {
  const ring = piece(15, "Ring2");
  const d = { 15: detail(["Might", "Attack", "Block"], [["Overhead Slam", 1]]) };
  const before = buildUpgrades(eqOf([], [ring], []), d, "Gladiator", TR).plans[0];
  assert.deepEqual(before.plan.steps.map((s) => s.line), ["Block"]);
  const up = buildUpgrades(eqOf([], [ring], []), d, "Gladiator", TR, { Ring2: { item: ring.name, lines: ["Block"] } });
  const r = up.plans[0];
  assert.equal(r.plan.steps.length, 0);
  assert.equal(r.plan.lines.find((l) => l.line === "Block")!.worth, 100);
  assert.equal(r.plan.next, 0);
});

test("a keep on another item is ignored", () => {
  const ring = piece(15, "Ring2");
  const r = buildUpgrades(eqOf([], [ring], []), { 15: detail(["Might", "Attack", "Block"]) }, "Gladiator", TR,
    { Ring2: { item: "Some Older Ring", lines: ["Block"] } }).plans[0];
  assert.deepEqual(r.plan.steps.map((s) => s.line), ["Block"]);
});

test("a kept line never pushes the score past 100", () => {
  const ring = piece(15, "Ring2");
  const r = buildUpgrades(eqOf([], [ring], []), { 15: detail(["Might", "Attack", "Precision", "Block", "HP"]) }, "Gladiator", TR,
    { Ring2: { item: ring.name, lines: ["Block", "HP"] } }).plans[0];
  assert.ok(r.plan.score <= 100, `score ${r.plan.score}`);
});

test("gloves: Perfect Chance is S, right after Combat Speed (the player, 2026-12-03)", () => {
  const ranks = JSON.parse(readFileSync(new URL("../assets/ranks.json", import.meta.url), "utf8"));
  const t = rankTable(ranks, "Gloves")!;
  assert.equal(t.worth["Combat Speed"], 100);
  assert.equal(t.worth["Perfect Chance"], 99);
  assert.equal(t.ranked["Perfect Chance"].rank, "S");
});
