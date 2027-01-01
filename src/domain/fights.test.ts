// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFight, addRecent, compareSkills, rateDiff, type SkillDiff, fightEnded, savedText, MAX_FIGHTS, MAX_RECENT, newBests, packFight, targetEnded, personalBests, toRecord, unpackFight, type FightRecord } from "./fights.ts";
import type { Fight, PlayerRow, SkillRow } from "./meter.ts";

const skill = (name: string, damage: number): SkillRow => ({ name, damage, hits: 1, critRate: 0, share: 0, dot: false, icon: null });
const row = (dps: number, skills: SkillRow[] = []): PlayerRow => ({
  id: 1, name: "Me", job: "Gladiator", dps, damage: dps * 60, share: 100, hps: 0, heal: 0, combatPower: 0, gearScore: 0,
  isYou: true, inParty: true, isOthers: false, damageTaken: 0, hitsTaken: 0, skills, healSkills: [],
});
const fight = (name: string, ms: number, isBoss = true, currentHp = 0): Fight =>
  ({ target: { name, isBoss, maxHp: 100, currentHp, damageDealt: 100 }, targetMode: "bossTargets", battleTimeMs: ms, rows: [row(1000)] });
const rec = (id: string, boss: string, dps: number, ms: number, killed = true): FightRecord =>
  ({ id, endMs: 0, battleTimeMs: ms, boss, maxHp: 100, killed, mapId: null, char: "Me", gearScore: null, combatPower: null, rows: [row(dps)] });

test("a boss fight ends when its time goes back or the target changes", () => {
  assert.equal(fightEnded(fight("Boss", 60_000), fight("Boss", 61_000)), false);
  assert.equal(fightEnded(fight("Boss", 60_000), { ...fight("", 0), target: null }), true); // idle reset
  assert.equal(fightEnded(fight("Boss", 60_000), fight("Other", 61_000)), true);
});

test("short fights and non-boss targets are not kept", () => {
  assert.equal(fightEnded(fight("Boss", 5_000), fight("", 0)), false);
  assert.equal(fightEnded(fight("Mob", 60_000, false), fight("", 0)), false);
  assert.equal(fightEnded(undefined, fight("Boss", 0)), false);
});

test("any target with damage ends in the recent list, the last MAX_RECENT kept", () => {
  assert.equal(targetEnded(fight("Mob", 3_000, false), fight("Other", 1_000, false)), true);
  assert.equal(targetEnded(fight("Mob", 3_000, false), fight("Mob", 4_000, false)), false);
  let list: ReturnType<typeof addRecent> = [];
  for (let i = 0; i < MAX_RECENT + 2; i++) list = addRecent(list, { endMs: i, fight: fight("Mob", 1_000, false) });
  assert.deepEqual([list.length, list[0].endMs], [MAX_RECENT, MAX_RECENT + 1]);
});

test("a record knows whether the boss died", () => {
  assert.equal(toRecord(fight("Boss", 60_000), null, 7, 1).killed, true);
  assert.equal(toRecord(fight("Boss", 60_000, true, 40), null, 7, 1).killed, false);
});

test("personal bests: best DPS of any fight, fastest of the kills", () => {
  const b = personalBests([rec("a", "B", 100, 90_000), rec("b", "B", 300, 120_000, false), rec("c", "B", 200, 60_000)]).B;
  assert.equal(b.fights, 3);
  assert.equal(b.kills, 2);
  assert.equal(b.dps?.id, "b");
  assert.equal(b.fastest?.id, "c");
});

test("the log is capped, but personal bests stay", () => {
  let log: FightRecord[] = [rec("best", "B", 9999, 1000)];
  for (let i = 0; i < MAX_FIGHTS + 5; i++) log = addFight(log, rec(`f${i}`, "B", 10, 60_000));
  assert.equal(log.length, MAX_FIGHTS + 1);
  assert.equal(log.at(-1)?.id, "best");
  assert.equal(log[0].id, `f${MAX_FIGHTS + 4}`);
});

test("skills compare by damage per second, matched by name", () => {
  const a = { ...rec("a", "B", 0, 10_000), rows: [row(0, [skill("Slash", 10_000), skill("Old", 1_000)])] };
  const b = { ...rec("b", "B", 0, 20_000), rows: [row(0, [skill("Slash", 30_000), skill("New", 2_000)])] };
  const d = compareSkills(a, b);
  assert.deepEqual(d.map((x) => [x.name, x.dpsA, x.dpsB]), [["Slash", 1000, 1500], ["Old", 100, 0], ["New", 0, 100]]);
});

test("a new fight beats the bests of the log before it, never on a boss's first fight", () => {
  const log = [rec("a", "B", 100, 90_000), rec("b", "B", 300, 120_000, false)];
  assert.deepEqual(newBests([], rec("x", "B", 500, 10_000)), []);
  assert.deepEqual(newBests(log, rec("x", "Other", 500, 10_000)), []);
  assert.deepEqual(newBests(log, rec("x", "B", 301, 95_000)), ["dps"]);
  assert.deepEqual(newBests(log, rec("x", "B", 50, 60_000)), ["fastest"]);
  assert.deepEqual(newBests(log, rec("x", "B", 400, 60_000)), ["dps", "fastest"]);
  assert.deepEqual(newBests(log, rec("x", "B", 300, 60_000, false)), []); // a tie, and not a kill
});

test("a packed fight comes back with dps/hps, rounded shares and series to the thousand", () => {
  const r: FightRecord = { ...rec("a", "Boss", 1000, 60_000), series: { Me: [30_729_841, 400] }, timeline: [12.6] };
  r.rows[0].share = 33.33333333; r.rows[0].heal = 120;
  const packed = JSON.parse(JSON.stringify(packFight(r)));
  assert.equal("dps" in packed.rows[0], false);
  const back = unpackFight(packed);
  assert.deepEqual([back.rows[0].dps, back.rows[0].hps, back.rows[0].share], [1000, 2, 33.333]);
  assert.deepEqual([back.series!.Me, back.timeline], [[30_730_000, 0], [13]]);
});

test("pack/unpack keeps q", () => {
  const q = { direct: 20, back: 5, front: 15, perfect: 4, double: 2, multi: 10, multiHits: 30 };
  const r: FightRecord = rec("a", "Boss", 1000, 60_000);
  r.rows[0] = { ...r.rows[0], q, skills: [{ ...skill("Slash", 30_000), q }] };
  const back = unpackFight(JSON.parse(JSON.stringify(packFight(r))));
  assert.deepEqual([back.rows[0].q, back.rows[0].skills[0].q], [q, q]);
});

test("a record without q still loads", () => {
  const back = unpackFight(JSON.parse(JSON.stringify(packFight(rec("a", "Boss", 1000, 60_000)))));
  assert.equal(back.rows[0].q, undefined);
  assert.equal(back.rows[0].dps, 1000);
});

test("savedText: the packed fight as JSON, made once", () => {
  const r = toRecord(fight("Ludra", 60_000), null, 20, 1000);
  const text = savedText(r);
  assert.equal(text, JSON.stringify(packFight(r)));
  r.rows = []; // never done to a logged fight: shows the text is kept, not made again
  assert.equal(savedText(r), text);
});

test("rateDiff: A → B per skill, the better side, a missing side or DoT gives —", () => {
  const q = (direct: number, perfect: number, double: number, multi: number) => ({ direct, back: 0, front: 0, perfect, double, multi, multiHits: multi });
  const row = (over: Partial<SkillRow>): SkillRow => ({ name: "Slash", damage: 1, hits: 10, critRate: 0.4, share: 1, dot: false, icon: null, ...over });
  const d: SkillDiff = { name: "Slash", icon: null, dot: false, dpsA: 1, dpsB: 1, a: row({ q: q(10, 2, 1, 0) }), b: row({ critRate: 0.5, q: q(10, 2, 3, 1) }) };
  assert.deepEqual(rateDiff(d, "crit"), { a: 0.4, b: 0.5, better: "b" });
  assert.deepEqual(rateDiff(d, "perfect"), { a: 0.2, b: 0.2, better: null }, "equal: neither coloured");
  assert.equal(rateDiff({ ...d, a: row({ critRate: 0.401 }), b: row({ critRate: 0.404 }) }, "crit").better, null, "both shown as 40%: neither coloured");
  assert.deepEqual(rateDiff(d, "double"), { a: 0.1, b: 0.3, better: "b" });
  assert.deepEqual(rateDiff(d, "multi"), { a: 0, b: 0.1, better: "b" });
  assert.deepEqual(rateDiff({ ...d, b: undefined }, "crit"), { a: 0.4, b: null, better: null }, "skill missing in B");
  assert.deepEqual(rateDiff({ ...d, a: row({}) }, "perfect"), { a: null, b: 0.2, better: null }, "older record: no counts");
  assert.deepEqual(rateDiff({ ...d, dot: true, a: row({ dot: true }), b: row({ dot: true }) }, "crit"), { a: null, b: null, better: null });
});
