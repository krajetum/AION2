import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fight, PlayerRow } from "./meter.ts";
import { OTHER, SKILL_COLORS, keepOrder, runningAverage, skillColor, skillLines, burst, downtime, MAX_SECONDS, newTrack, opener, perSecond, sample, sampleTrack, phases, smooth, trackSeries, windowTotals } from "./timeline.ts";

const fight = (ms: number, damage: number, isBoss = true): Fight =>
  ({ target: { name: "Boss", isBoss, maxHp: 1, currentHp: -1, damageDealt: 0 }, targetMode: "", battleTimeMs: ms, rows: [{ isYou: true, damage } as PlayerRow] });

test("updates become your damage per second; seconds with no update count as none", () => {
  let cum: number[] = [];
  for (const [ms, dmg] of [[200, 10], [800, 30], [1400, 50], [4100, 90]]) cum = sample(cum, fight(ms, dmg));
  assert.deepEqual(cum, [30, 50, 50, 50, 90]);
  assert.deepEqual(perSecond(cum), [30, 20, 0, 0, 40]);
});

test("only boss fights are sampled, and not past the cap", () => {
  assert.deepEqual(sample([], fight(500, 10, false)), []);
  assert.deepEqual(sample([5], fight(MAX_SECONDS * 1000, 10)), [5]);
  assert.deepEqual(sample([5], { ...fight(1500, 0), rows: [] }), [5, 5], "you are not in the rows: nothing gained");
});

test("the best burst, the opener and the downtime", () => {
  const t = [10, 10, 0, 0, 0, 50, 60, 40, 0, 10];
  assert.deepEqual(burst(t, 3), { dps: 50, at: 5 });
  assert.equal(burst(t, 11), null);
  assert.equal(opener(t, 2), 10);
  assert.equal(opener([4], 15), 4);
  assert.equal(opener([]), 0);
  assert.deepEqual(downtime(t), { idle: 4, longest: 3, at: 2, activeDps: 30 });
  assert.deepEqual(downtime([]), { idle: 0, longest: 0, at: 0, activeDps: 0 });
});

test("smoothing keeps the length and the total trend", () => {
  assert.deepEqual(smooth([0, 30, 0], 3), [15, 10, 15]);
});

test("the track keeps every row and the boss HP; the series are the biggest rows per second", () => {
  const f = (ms: number, hp: number, rows: [number, string, number][]): Fight => ({
    target: { name: "Boss", isBoss: true, maxHp: 100, currentHp: hp, damageDealt: 0 }, targetMode: "", battleTimeMs: ms,
    rows: rows.map(([id, name, damage]) => ({ id, name, damage, isYou: false }) as PlayerRow),
  });
  let t = newTrack();
  t = sampleTrack(t, f(500, 90, [[1, "A", 10]]));
  t = sampleTrack(t, f(2500, 50, [[1, "A", 30], [2, "B", 40]])); // B came late, second 1 had no update
  assert.deepEqual(t.rows, { 1: [10, 10, 30], 2: [0, 0, 40] });
  assert.deepEqual(t.hp, [90, 90, 50]);
  const rows = [{ id: 1, name: "A", damage: 30 }, { id: 2, name: "B", damage: 40 }, { id: 3, name: "", damage: 1 }] as PlayerRow[];
  assert.deepEqual(trackSeries(t, rows), { series: { B: [0, 0, 40], A: [10, 0, 20] }, hp: [90, 90, 50] });
  assert.deepEqual(Object.keys(trackSeries(t, rows, 1).series), ["B"], "only the biggest rows");
  assert.deepEqual(sampleTrack(newTrack(), { ...f(500, 90, [[1, "A", 1]]), target: null }), newTrack(), "no boss: nothing");
});

test("a window sums each series over its seconds, biggest first", () => {
  assert.deepEqual(windowTotals({ A: [1, 2, 3], B: [5, 5, 0], C: [0, 0, 9] }, 0, 2), [{ name: "B", damage: 10 }, { name: "A", damage: 3 }]);
});

test("HP phases cut at the first second under each mark, the last one to the end", () => {
  const hp = [100, 90, 74, 60, 49, 49, 30, 30];
  const p = phases(hp, { Me: [2, 2, 4, 4, 6, 6, 6, 6], Bob: [2, 2, 0, 0, 0, 0, 0, 0] }, "Me");
  assert.deepEqual(p.map((x) => [x.from, x.to, x.hpFrom, x.hpTo]), [[0, 2, 100, 75], [2, 4, 75, 50], [4, 8, 50, 30]]);
  assert.deepEqual(p.map((x) => [x.party, x.you]), [[4, 2], [4, 4], [6, 6]]);
  // past two marks in one second: one phase across both, no empty one
  assert.deepEqual(phases([100, 40, 10], {}, undefined).map((x) => [x.from, x.to, x.hpFrom, x.hpTo]), [[0, 1, 100, 75], [1, 2, 75, 25], [2, 3, 25, 10]]);
});

test("runningAverage", () => {
  assert.deepEqual(runningAverage([10, 20, 0, 30]), [10, 15, 10, 15]);
  assert.deepEqual(runningAverage([]), []);
});

test("skillLines puts Other last", () => {
  const l = skillLines({ [OTHER]: [1], Slash: [5], Judgment: [3] });
  assert.deepEqual(l.map((x) => x.name), ["Slash", "Judgment", OTHER]);
  assert.deepEqual(l[0].values, [5]);
  const eight = skillLines(Object.fromEntries(["Slash", "Judgment", "Condemnation", "Noble Aura", "Shield Bash", "Taunt", "Punishment", "Divine Fury", OTHER].map((n) => [n, [1]])));
  assert.equal(new Set(eight.map((x) => x.color)).size, 9, "no two bands share a colour");
});

test("skillColor is stable and Other is muted", () => {
  assert.equal(skillColor("Slash"), skillColor("Slash"));
  assert.equal(skillColor(OTHER), "--muted-foreground");
  const names = ["Slash", "Judgment", "Condemnation", "Noble Aura", "Shield Bash", "Taunt", "Punishment", "Divine Fury"];
  assert.ok(new Set(names.map(skillColor)).size >= 4, "names spread over the palette");
});

test("skillLines with a memo: a skill keeps its colour when others come and go", () => {
  const memo = new Map<string, string>();
  const first = skillLines({ Slash: [1], Judgment: [1] }, memo);
  const later = skillLines({ Taunt: [1], Judgment: [1], Slash: [1], Punishment: [1] }, memo);
  for (const l of first) assert.equal(later.find((x) => x.name === l.name)?.color, l.color);
  assert.equal(new Set(later.map((x) => x.color)).size, 4);
  const runB = skillLines({ Judgment: [1], Slash: [1] }, memo); // another run's chart: the same colours
  assert.deepEqual(runB.map((x) => x.color), [first[1].color, first[0].color]);
});

test("keepOrder: names keep their places, new ones after them, Other last, gone ones dropped", () => {
  assert.deepEqual(keepOrder([], ["B", "A", OTHER]), ["B", "A", OTHER]);
  assert.deepEqual(keepOrder(["B", "A", OTHER], ["A", "B", "C", OTHER]), ["B", "A", "C", OTHER]);
  assert.deepEqual(keepOrder(["B", "A", "C"], ["C", "A"]), ["A", "C"]);
});

test("skill colours start with the chart tokens, as the DPS meter's rows", () => {
  assert.deepEqual(SKILL_COLORS.slice(0, 5), ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5"]);
  assert.ok(SKILL_COLORS.length >= 8, "8 skills, no colour twice");
  assert.ok(SKILL_COLORS.slice(5).every((c) => !/^#(e879f9|38bdf8|f97316|a3e635)$/i.test(c)), "no bright extras");
});
