// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { OTHER, shardText, goalAfter, goalChange, sameGoal, parseAmount, groupsOf, nextArm, nextName, packRuns, parseClock, runFrom, startGroup, summary, takeRun, unpackRuns, type DummyRun, type RunMeta } from "./dummy.ts";
import type { DummyRunLive } from "./meter.ts";

const Q = { direct: 10, back: 1, front: 9, perfect: 3, double: 2, multi: 4, multiHits: 8 };
const live = (o: Partial<DummyRunLive> = {}): DummyRunLive => ({
  id: 1000, state: "done", startMs: 50_000, elapsedMs: 120_000, damage: 1_200_000, hits: 12, crit: 5, q: Q,
  skills: [{ name: "Slash", damage: 1_200_000, hits: 12, casts: 6, critRate: 0.5, share: 1, dot: false, icon: null, q: Q }],
  perSecond: [10, 20, 30], target: "Training Scarecrow", buffs: [], ...o,
});
const META: RunMeta = { name: "Run 1", group: "900", goal: { kind: "time", limitMs: 120_000 }, char: "Kiizune", job: "Templar", gearScore: 2040, combatPower: 51_000, mapId: 1010 };

test("parseClock reads m:ss, seconds, and refuses the rest", () => {
  assert.equal(parseClock("1:30"), 90_000);
  assert.equal(parseClock("90"), 90_000);
  assert.equal(parseClock(" 2:05 "), 125_000);
  assert.equal(parseClock("0:00"), null);
  assert.equal(parseClock("1:75"), null);
  assert.equal(parseClock("abc"), null);
});

test("runFrom builds one row with timeline and q", () => {
  const r = runFrom(live(), META);
  assert.deepEqual([r.id, r.name, r.group, r.goal, r.limitMs, r.damageGoal, r.notes, r.boss, r.battleTimeMs, r.endMs, r.char], ["1000", "Run 1", "900", "time", 120_000, null, "", "Training Scarecrow", 120_000, 170_000, "Kiizune"]);
  assert.equal(r.rows.length, 1);
  const me = r.rows[0];
  assert.deepEqual([me.isYou, me.name, me.job, me.damage, me.dps, me.share, me.hits, me.critRate, me.q], [true, "Kiizune", "Templar", 1_200_000, 10_000, 100, 12, 0.5, Q]);
  assert.deepEqual([r.timeline, r.series], [[10, 20, 30], { Kiizune: [10, 20, 30] }]);
  assert.equal(r.hp, undefined);
  const dmg = runFrom(live({ target: "" }), { ...META, goal: { kind: "damage", damage: 1_000_000 } });
  assert.deepEqual([dmg.goal, dmg.limitMs, dmg.damageGoal, dmg.boss], ["damage", null, 1_000_000, "Training dummy"]);
});

test("takeRun saves done and stopped once", () => {
  assert.equal(takeRun([], live({ state: "running" }), META), null);
  assert.equal(takeRun([], live({ state: "armed" }), META), null);
  const one = takeRun([], live(), META)!;
  assert.equal(one.length, 1);
  assert.equal(takeRun(one, live(), META), null, "the same run again: nothing");
  assert.equal(takeRun(one, live({ id: 2000, state: "stopped" }), META)!.length, 2);
});

test("nextArm: auto keeps the group, off returns null", () => {
  const runs = [runFrom(live(), META)];
  assert.equal(nextArm({ auto: false, group: "900", now: 5, runs }), null);
  assert.deepEqual(nextArm({ auto: true, group: "900", now: 5, runs }), { id: 5, group: "900", name: "Run 2" });
  assert.deepEqual(nextArm({ auto: true, group: null, now: 7, runs }), { id: 7, group: "7", name: "Run 1" });
});

test("startGroup / continue", () => {
  assert.equal(startGroup(1234), "1234");
  const runs = [runFrom(live(), META), runFrom(live({ id: 2000 }), { ...META, group: "5000" })];
  assert.equal(nextName(runs, "900"), "Run 2", "continuing the old group");
  assert.equal(nextName(runs, startGroup(9999)), "Run 1", "a new group starts at 1");
});

test("nextName counts the group", () => {
  const runs = [runFrom(live(), META), runFrom(live({ id: 2 }), META), runFrom(live({ id: 3 }), { ...META, group: "x" })];
  assert.equal(nextName(runs, "900"), "Run 3");
  const renamed = [runFrom(live(), { ...META, name: "Run 5" })];
  assert.equal(nextName(renamed, "900"), "Run 6", "after a deletion or a rename: never a name already used");
});

test("groupsOf newest first", () => {
  const a = runFrom(live({ id: 1, startMs: 1_000 }), { ...META, group: "100" });
  const b = runFrom(live({ id: 2, startMs: 9_000 }), { ...META, group: "800" });
  const c = runFrom(live({ id: 3, startMs: 2_000 }), { ...META, group: "100" });
  const g = groupsOf([a, b, c]);
  assert.deepEqual(g.map((x) => [x.id, x.startMs, x.runs.map((r) => r.id)]), [["800", 800, ["2"]], ["100", 100, ["1", "3"]]]);
});

test("summary marks better, duration lower is better on damage goal", () => {
  const a = runFrom(live({ damage: 1_500_000, q: { ...Q, perfect: 5 } }), META);
  const b = runFrom(live(), META);
  const s = Object.fromEntries(summary(a, b).map((r) => [r.key, r]));
  assert.deepEqual([s.dps.a, s.dps.b, s.dps.diff, s.dps.better], [12_500, 10_000, 2_500, "a"]);
  assert.deepEqual([s.perfect.a, s.perfect.b, s.perfect.better], [0.5, 0.3, "a"]);
  assert.equal(s.duration.better, null, "same time limit");
  const fast = runFrom(live({ elapsedMs: 60_000 }), { ...META, goal: { kind: "damage", damage: 1_000_000 } });
  const slow = runFrom(live({ elapsedMs: 90_000 }), { ...META, goal: { kind: "damage", damage: 1_000_000 } });
  const d = Object.fromEntries(summary(fast, slow).map((r) => [r.key, r]));
  assert.deepEqual([d.duration.diff, d.duration.better, d.duration.lowerBetter], [-30_000, "a", true]);
  const none = Object.fromEntries(summary(runFrom(live({ q: undefined as never }), META), b).map((r) => [r.key, r]));
  assert.deepEqual([none.perfect.a, none.perfect.better], [null, null]);
});

test("packRuns/unpackRuns round trip, bad entries dropped", () => {
  const r: DummyRun = { ...runFrom(live(), META), notes: "no scrolls" };
  const back = unpackRuns(JSON.parse(JSON.stringify(packRuns([r]))));
  assert.equal(back.length, 1);
  assert.deepEqual([back[0].name, back[0].notes, back[0].group, back[0].rows[0].dps, back[0].rows[0].q, back[0].timeline], ["Run 1", "no scrolls", "900", 10_000, Q, [10, 20, 30]]);
  assert.deepEqual(unpackRuns({ format: 1, runs: [{ id: 5 }, null, "x"] }), []);
  assert.deepEqual(unpackRuns(null), []);
  assert.deepEqual(unpackRuns({ format: 99, runs: [] }), []);
});

test("parseAmount reads plain numbers and K / M", () => {
  assert.equal(parseAmount("41,222,626"), 41_222_626);
  assert.equal(parseAmount("500k"), 500_000);
  assert.equal(parseAmount("41.2M"), 41_200_000);
  assert.equal(parseAmount("0"), null);
  assert.equal(parseAmount("lots"), null);
});

const PLAN = { id: 7, name: "Run 2", group: "900", goal: { kind: "time", limitMs: 120_000 } as const };

test("sameGoal: none vs 60 s, time vs damage", () => {
  assert.equal(sameGoal({ kind: "time", limitMs: 60_000 }, { kind: "time", limitMs: 60_000 }), true);
  assert.equal(sameGoal({ kind: "time", limitMs: null }, { kind: "time", limitMs: 60_000 }), false);
  assert.equal(sameGoal({ kind: "time", limitMs: 60_000 }, { kind: "damage", damage: 60_000 }), false);
  assert.equal(sameGoal({ kind: "damage", damage: 5 }, { kind: "damage", damage: 5 }), true);
});

test("goalChange: new limit on an armed plan", () => {
  assert.deepEqual(goalChange(PLAN, { kind: "time", limitMs: 60_000 }, "armed"), { ...PLAN, goal: { kind: "time", limitMs: 60_000 } });
  assert.deepEqual(goalChange(PLAN, { kind: "time", limitMs: 60_000 }, undefined)?.goal, { kind: "time", limitMs: 60_000 });
});

test("goalChange: same goal, running, no plan or invalid goal → null", () => {
  assert.equal(goalChange(PLAN, { kind: "time", limitMs: 120_000 }, "armed"), null);
  assert.equal(goalChange(PLAN, { kind: "time", limitMs: 60_000 }, "running"), null);
  assert.equal(goalChange(null, { kind: "time", limitMs: 60_000 }, "armed"), null);
  assert.equal(goalChange(PLAN, null, "armed"), null);
});

test("runFrom keeps skill series and seriesKind", () => {
  const r = runFrom(live({ skillSeries: [{ name: "Slash", values: [8, 15] }, { name: OTHER, values: [2, 5] }] }), META);
  assert.deepEqual(r.series, { Slash: [8, 15], Other: [2, 5] });
  assert.equal(r.seriesKind, "skills");
  assert.deepEqual(Object.keys(unpackRuns(JSON.parse(JSON.stringify(packRuns([r]))))[0].series ?? {}), ["Slash", "Other"]);
  assert.equal(unpackRuns(JSON.parse(JSON.stringify(packRuns([r]))))[0].seriesKind, "skills");
});

test("runFrom without skillSeries keeps the total line", () => {
  for (const skillSeries of [undefined, []]) {
    const r = runFrom(live({ skillSeries }), META);
    assert.deepEqual(r.series, { Kiizune: [10, 20, 30] });
    assert.equal(r.seriesKind, undefined);
  }
});

test("goalAfter: a change refused while running goes to the next run", () => {
  assert.deepEqual(goalAfter(PLAN), PLAN.goal);
  assert.deepEqual(goalAfter({ ...PLAN, nextGoal: { kind: "time", limitMs: 60_000 } }), { kind: "time", limitMs: 60_000 });
});

test("runFrom keeps the Power Shards and the hits with one; shardText", () => {
  const r = runFrom(live({ shards: [{ name: "Superior Power Shard", used: 10 }], shardHits: 12, q: { ...Q, direct: 15 } }), META);
  assert.deepEqual([r.shards, r.shardHits], [[{ name: "Superior Power Shard", used: 10 }], 12]);
  assert.equal(shardText(r), "Superior Power Shard ×10 · 12 of 15 hits");
  assert.equal(shardText(runFrom(live({ shards: [], shardHits: 0 }), META)), "No shard used");
  assert.equal(shardText(runFrom(live({ shards: [{ name: "Power Shard", used: 3 }, { name: "Abyssal Power Shard", used: 2 }], shardHits: 5 }), META)),
    "Power Shard ×3, Abyssal Power Shard ×2 · 5 of 10 hits");
  assert.equal(shardText(runFrom(live(), META)), null, "older meters / runs: nothing known");
  const back = unpackRuns(JSON.parse(JSON.stringify(packRuns([r]))))[0];
  assert.deepEqual([back.shards, back.shardHits], [r.shards, 12]);
  const s = Object.fromEntries(summary(r, runFrom(live({ shards: [], shardHits: 0 }), META)).map((x) => [x.key, x]));
  assert.deepEqual([s.shardHits.a, s.shardHits.b, s.shardHits.better], [0.8, 0, null], "a share of hits, no side better");
});
