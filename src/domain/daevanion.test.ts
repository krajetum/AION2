import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBoard, type BoardNode } from "./armory.ts";
import { effectKey, effectsOf, nodeValue, POOLS, poolKey, poolOf, rankWeight, typicalOf, type OptBoard } from "./daevanion.ts";

// The official answers of a Templar's 7 boards, read 2026-12-30.
const FIXTURE = JSON.parse(readFileSync(new URL("./daevanion.fixture.json", import.meta.url), "utf8")) as { boards: { name: string; answer: unknown }[] };
export const BOARDS: OptBoard[] = FIXTURE.boards.map((b) => ({ name: b.name, nodes: parseBoard(b.answer)!.nodes! }));
const board = (name: string) => BOARDS.find((b) => b.name === name)!;

/** A small hand-made board: `rows` of characters, "." = hole, "S" = start; other letters = Common nodes whose effect is that letter (+1). */
export function tiny(name: string, rows: string[], grades: Record<string, BoardNode["grade"]> = {}): OptBoard {
  const nodes: BoardNode[] = [];
  rows.forEach((line, r) => [...line].forEach((ch, c) => {
    if (ch === ".") return;
    const start = ch === "S", grade = start ? "Start" : grades[`${r + 1},${c + 1}`] ?? "Common";
    const cost = { Start: 0, Common: 1, Rare: 2, Legend: 3, Unique: 4 }[grade];
    nodes.push({ id: nodes.length + 1, row: r + 1, col: c + 1, grade, cost, kind: start ? "start" : "stat",
      effects: start ? [] : [{ name: ch, value: 1, pct: false }], name: ch, icon: "", open: false });
  }));
  return { name, nodes };
}

test("pools: the four Lords share one pool, the others are alone; an unknown board is its own pool", () => {
  assert.deepEqual(POOLS[0], ["Nezekan", "Zikel", "Vaizel", "Triniel"]);
  assert.deepEqual(poolOf("Vaizel"), ["Nezekan", "Zikel", "Vaizel", "Triniel"]);
  assert.deepEqual(poolOf("Ariel"), ["Ariel"]);
  assert.deepEqual(poolOf("Someone New"), ["Someone New"]);
  assert.equal(poolKey("Zikel"), "Nezekan+Zikel+Vaizel+Triniel");
  assert.equal(poolKey("Azphel"), "Azphel");
});

test("effects list from the fixture: keyed by name and %, in board order, counted per glyph", () => {
  const pool = BOARDS.filter((b) => poolOf("Nezekan").includes(b.name));
  const fx = effectsOf(pool);
  assert.equal(fx[0].key, effectKey(BOARDS[0].nodes.find((n) => n.kind !== "start" && n.row === 3 && n.col === 5)!.effects[0]));
  const crit = fx.find((e) => e.key === "Critical Hit|false")!;
  assert.equal(crit.skill, false);
  assert.ok(crit.count > 20 && crit.total === crit.count * 5);
  const cs = fx.find((e) => e.key === "Combat Speed|true")!;
  assert.deepEqual([cs.pct, cs.count, cs.total], [true, 2, 3]); // two Unique +1.5% glyphs, on Nezekan only
  assert.ok(fx.find((e) => e.name === "Judgment")!.skill);
  assert.equal(new Set(fx.map((e) => e.key)).size, fx.length);
});

test("typical value = the median per glyph: Critical Hit +5 (Common), +10 (Legend on Ariel) is two units", () => {
  const t = typicalOf(BOARDS);
  assert.equal(t.get("Critical Hit|false"), 5);
  assert.equal(t.get("Combat Speed|true"), 1.5);
  assert.equal(t.get("Judgment|false"), 1);
  const legend = board("Ariel").nodes.find((n) => n.effects.some((e) => e.name === "Critical Hit" && e.value === 10))!;
  assert.equal(nodeValue(legend, new Map([["Critical Hit|false", 1]]), t), 2);
});

test("rank weight: 1st counts most, the last about half", () => {
  assert.equal(rankWeight(0, 4), 1);
  assert.equal(rankWeight(3, 4), 0.625);
  assert.ok(rankWeight(19, 20) > 0.5 && rankWeight(19, 20) < 0.53);
  assert.ok(rankWeight(1, 4) < rankWeight(0, 4));
});

test("node value: only ticked effects count, both lines of a two-effect glyph", () => {
  const two = board("Ariel").nodes.find((n) => n.row === 1 && n.col === 3)!; // PvE Attack +3; PvE Defense +30
  const t = typicalOf(BOARDS);
  assert.equal(nodeValue(two, new Map(), t), 0);
  assert.equal(nodeValue(two, new Map([["PvE Attack|false", 1]]), t), 1);
  assert.equal(nodeValue(two, new Map([["PvE Attack|false", 1], ["PvE Defense|false", 0.5]]), t), 1.5);
});
