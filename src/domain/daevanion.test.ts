import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBoard, type BoardNode } from "./armory.ts";
import { cleanPresets, defaultClass, loadBundled, tensOf, effectKey, effectsOf, fitPreset, nodeValue, optimize, presetsFor, type DaevanionPreset, POOLS, poolKey, poolOf, rankWeight, typicalOf, type OptBoard, type OptInput, type OptResult, looseOwned, glyphIcon, guideSquares, type Step } from "./daevanion.ts";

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

// ---- optimize ----
const cleared = (b: OptBoard): OptBoard => ({ name: b.name, nodes: b.nodes.map((n) => ({ ...n, open: false })) });
const all = (boards: OptBoard[]) => effectsOf(boards).map((e) => e.key);
const run = (boards: OptBoard[], points: number, over: Partial<OptInput> = {}): OptResult =>
  optimize({ boards, points, order: all(boards), mins: {}, require: [], avoid: [], connect: false, ...over });
const at = (r: OptResult, board: string) => r.steps.filter((s) => s.board === board).map((s) => `${s.row},${s.col}`);

/** Every step sits orthogonally next to the start, an owned glyph or an earlier step of its board (by n). */
function assertClickable(r: OptResult, boards: OptBoard[]) {
  for (const b of boards) {
    // from the start through owned glyphs only, as the game opens them (review: a step next to a loose glyph is no step)
    const owned = new Set(b.nodes.filter((n) => n.kind === "start" || n.open).map((n) => `${n.row},${n.col}`));
    const have = new Set<string>(), grow = (k: string) => { if (have.has(k)) return; have.add(k);
      const [r, c] = k.split(",").map(Number); for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = `${r + dr},${c + dc}`; if (owned.has(n)) grow(n); } };
    const st = b.nodes.find((n) => n.kind === "start"); if (st) grow(`${st.row},${st.col}`);
    for (const s of r.steps.filter((x) => x.board === b.name).sort((x, y) => x.n - y.n)) {
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => have.has(`${s.row + dr},${s.col + dc}`));
      assert.ok(near, `${b.name} ${s.row},${s.col} (#${s.n}) is not next to an open glyph`);
      assert.ok(!have.has(`${s.row},${s.col}`), `${b.name} ${s.row},${s.col} taken twice`);
      grow(`${s.row},${s.col}`);
    }
  }
}

test("optimize: never diagonal, always connected in click order", () => {
  const boards = [board("Nezekan")];
  assertClickable(run(boards, 60, { connect: true }), boards);
  const ariel = [cleared(board("Ariel"))];
  assertClickable(run(ariel, 120, { connect: true }), ariel);
});

test("optimize: never over budget; costs and per-board points add up", () => {
  const boards = [cleared(board("Nezekan")), cleared(board("Zikel"))];
  for (const points of [0, 1, 5, 20, 57, 300]) {
    const r = run(boards, points, { connect: true });
    assert.ok(r.spent <= points, `${points}`);
    assert.equal(r.spent, r.steps.reduce((s, x) => s + x.cost, 0));
    assert.equal(Object.values(r.perBoard).reduce((a, b) => a + b, 0), r.spent);
  }
  assert.equal(run(boards, 300, { connect: true }).spent, 268); // everything: 134 + 134
});

test("optimize: owned glyphs are free and never steps", () => {
  const b = board("Nezekan");
  const r = run([b], 40, { connect: true });
  const owned = new Set(b.nodes.filter((n) => n.open).map((n) => `${n.row},${n.col}`));
  assert.ok(r.steps.length > 0);
  for (const k of at(r, "Nezekan")) assert.ok(!owned.has(k), k);
  assert.ok(r.spent <= 40 && r.spent <= 134 - b.nodes.filter((n) => n.open).reduce((s, n) => s + n.cost, 0));
});

test("optimize: nothing to spend or nothing ticked = no steps", () => {
  const b = [cleared(board("Ariel"))];
  assert.equal(run(b, 0).steps.length, 0);
  assert.equal(run(b, 50, { order: [] }).steps.length, 0);
});

test("optimize: Avoid is never taken", () => {
  const b = [cleared(board("Ariel"))];
  const first = run(b, 30, { connect: true });
  const [row, col] = at(first, "Ariel")[0].split(",").map(Number);
  const r = run(b, 30, { connect: true, avoid: [{ board: "Ariel", row, col }] });
  assert.ok(!at(r, "Ariel").includes(`${row},${col}`));
  assertClickable(r, b);
});

test("optimize: connect off = only glyphs with a ticked effect (NotMeter: Critical Hit alone on Ariel, nothing owned, gives no path)", () => {
  const b = [cleared(board("Ariel"))];
  assert.equal(run(b, 20, { order: ["Critical Hit|false"] }).steps.length, 0);
  const tickedOnly = run(b, 40, { order: ["PvE Attack|false", "PvE Defense|false"] });
  assert.ok(tickedOnly.steps.length > 0);
  const node = (s: { row: number; col: number }) => b[0].nodes.find((n) => n.row === s.row && n.col === s.col)!;
  for (const s of tickedOnly.steps) assert.ok(node(s).effects.some((e) => e.name === "PvE Attack" || e.name === "PvE Defense"));
});

test("optimize: connect on crosses other glyphs to reach a ticked one", () => {
  const b = [cleared(board("Ariel"))];
  const r = run(b, 40, { order: ["Critical Hit|false"], connect: true });
  assert.ok(r.added.some((l) => l.name === "Critical Hit"));
  assertClickable(r, b);
});

test("optimize: higher priority wins at equal cost", () => {
  const b = [tiny("T", ["aSb"])];
  assert.deepEqual(at(run(b, 1, { order: ["b|false", "a|false"] }), "T"), ["1,3"]);
  assert.deepEqual(at(run(b, 1, { order: ["a|false", "b|false"] }), "T"), ["1,1"]);
});

test("optimize: cheap glyphs per point beat far ones (Ariel, 20 points, everything ticked)", () => {
  const b = [cleared(board("Ariel"))];
  const r = run(b, 20);
  assert.ok(r.steps.length >= 15, `${r.steps.length} glyphs`); // NotMeter took 18
  assert.ok(r.spent <= 20);
});

test("optimize: Require reached first, even far and through unticked glyphs with connect off", () => {
  // S a a a x: x is required, only "b" is ticked, the a's must be crossed.
  const b = [tiny("T", ["Saaax", "b...."])];
  const r = run(b, 5, { order: ["b|false"], require: [{ board: "T", row: 1, col: 5 }] });
  assert.deepEqual(at(r, "T").slice(0, 4), ["1,2", "1,3", "1,4", "1,5"]);
  assert.ok(at(r, "T").includes("2,1")); // the point left goes to value
  assert.deepEqual(r.unmet, []);
});

test("optimize: an unreachable or too dear Require is reported, the rest still optimized", () => {
  const b = [tiny("T", ["Saaax", "b...."])];
  const r = run(b, 2, { order: ["b|false"], require: [{ board: "T", row: 1, col: 5 }] });
  assert.deepEqual(r.unmet, [{ kind: "require", ref: { board: "T", row: 1, col: 5 } }]);
  assert.ok(at(r, "T").includes("2,1"));
});

test("optimize: an Avoided Require is reported, never taken", () => {
  const b = [tiny("T", ["Sx"])];
  const ref = { board: "T", row: 1, col: 2 };
  const r = run(b, 5, { require: [ref], avoid: [ref] });
  assert.deepEqual(r.unmet, [{ kind: "avoid-require", ref }]);
  assert.equal(r.steps.length, 0);
});

test("optimize: minimums before value", () => {
  // a is 1st but b needs 2 glyphs: with 3 points, two b's first, then one a.
  const b = [tiny("T", ["aaSbb"])];
  const r = run(b, 3, { order: ["a|false", "b|false"], mins: { "b|false": 2 } });
  assert.deepEqual(new Set(at(r, "T")), new Set(["1,4", "1,5", "1,2"]));
  assert.deepEqual(r.unmet, []);
});

test("optimize: a minimum on an unticked effect is met (connect off)", () => {
  const b = [tiny("T", ["aaSbb"])];
  const r = run(b, 2, { order: ["a|false"], mins: { "b|false": 2 } });
  assert.deepEqual(at(r, "T"), ["1,4", "1,5"]);
});

test("optimize: owned glyphs count for minimums; a minimum over what exists is reported", () => {
  const t = tiny("T", ["aaSbb"]);
  t.nodes.find((n) => n.col === 4)!.open = true;
  const r = run([t], 1, { order: ["a|false"], mins: { "b|false": 2 } });
  assert.deepEqual(at(r, "T"), ["1,5"]);
  const over = run([tiny("T", ["aaSbb"])], 9, { mins: { "b|false": 3 } });
  assert.deepEqual(over.unmet, [{ kind: "min", effect: "b|false", have: 2, want: 3 }]);
});

test("optimize: splits the 4-board pool", () => {
  const pool = POOLS[0].map((n) => cleared(board(n)));
  const r = run(pool, 120, { connect: true });
  assert.ok(r.spent <= 120 && r.spent >= 115);
  assert.ok(Object.values(r.perBoard).filter((v) => v > 0).length > 1, JSON.stringify(r.perBoard));
  assertClickable(r, pool);
});

test("optimize: one board only uses that board", () => {
  const r = run([cleared(board("Zikel"))], 50, { connect: true });
  assert.deepEqual(Object.keys(r.perBoard), ["Zikel"]);
  assert.ok(r.steps.every((s) => s.board === "Zikel"));
});

test("optimize: the improvement pass swaps a cheap leaf for a better path", () => {
  // c (2nd, worth 0.75 for 1 point) beats x+Y (1st, worth 1 for 2 points) per point, but with 2 points x+Y is worth more.
  const r = run([tiny("T", ["cSxY"])], 2, { order: ["Y|false", "c|false"], connect: true });
  assert.deepEqual(at(r, "T"), ["1,3", "1,4"]);
});

test("optimize: steps come by board, then click order", () => {
  const pool = POOLS[0].map((n) => cleared(board(n)));
  const r = run(pool, 80, { connect: true });
  const keys = r.steps.map((s) => [POOLS[0].indexOf(s.board), s.n]);
  assert.deepEqual(keys, [...keys].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  for (const b of POOLS[0]) assert.deepEqual(r.steps.filter((s) => s.board === b).map((s) => s.n), r.steps.filter((s) => s.board === b).map((_, i) => i + 1));
  assertClickable(r, pool);
});

test("optimize: fast at 570 points (the 4-board pool, everything ticked, nothing owned)", () => {
  const pool = POOLS[0].map((n) => cleared(board(n)));
  const t = performance.now();
  const r = run(pool, 570, { connect: true });
  const ms = performance.now() - t;
  console.log(`optimize 570 points: ${Math.round(ms)} ms`);
  assert.equal(r.spent, 570);
  assert.ok(ms < 600, `${Math.round(ms)} ms`); // the target is 200 ms on the player's PC; CI gets headroom
});

// ---- presets ----
const PRESET: DaevanionPreset = {
  name: "PvE crit", className: "Templar", points: { "Nezekan+Zikel+Vaizel+Triniel": 120, Ariel: 36 }, mode: "pool",
  order: { "Nezekan+Zikel+Vaizel+Triniel": ["Critical Hit|false", "Attack Bonus|false"], Ariel: ["Attack Bonus|false"] },
  mins: { "Nezekan+Zikel+Vaizel+Triniel": { "Combat Speed|true": 2 } },
  require: [{ board: "Nezekan", row: 3, col: 3 }], avoid: [{ board: "Ariel", row: 1, col: 3 }], connect: true, owned: [],
};

test("presets: round trip through cleanPresets; malformed entries dropped", () => {
  assert.deepEqual(cleanPresets(JSON.parse(JSON.stringify([PRESET]))), [PRESET]);
  assert.deepEqual(cleanPresets(undefined), []);
  assert.deepEqual(cleanPresets([{ name: "" , className: "Templar" }, { name: "x" }, 7, null]), []);
  const loose = cleanPresets([{ ...PRESET, mode: "weird", points: { a: -3, b: "x", c: 10.7 }, order: { a: ["x", 3], b: "y" }, mins: { a: { k: 0, j: 3 }, b: 4 },
    require: [{ board: "N", row: "1" }], connect: 1 }])[0];
  assert.deepEqual([loose.mode, loose.points, loose.order, loose.mins, loose.require, loose.connect], ["pool", { c: 10 }, { a: ["x"] }, { a: { j: 3 } }, [], false]);
});

test("presets: presetsFor filters by class (any case), by name", () => {
  const list = [{ ...PRESET, name: "b" }, { ...PRESET, name: "A" }, { ...PRESET, name: "c", className: "Cleric" }];
  assert.deepEqual(presetsFor(list, "templar").map((p) => p.name), ["A", "b"]);
});

test("presets: fitPreset drops marks on glyphs the boards don't have", () => {
  const p = { ...PRESET, require: [...PRESET.require, { board: "Nezekan", row: 1, col: 1 }, { board: "Gone", row: 8, col: 8 }] };
  const { preset, dropped } = fitPreset(p, BOARDS);
  assert.equal(dropped, 2);
  assert.deepEqual(preset.require, PRESET.require);
  assert.deepEqual(preset.avoid, PRESET.avoid);
});

test("optimize: marks on boards it isn't given are ignored, not reported", () => {
  const b = [tiny("T", ["Sab"])];
  const r = run(b, 2, { require: [{ board: "Other", row: 1, col: 1 }], avoid: [{ board: "Other", row: 1, col: 1 }] });
  assert.deepEqual(r.unmet, []);
  assert.equal(r.spent, 2);
});

test("optimize: points that aren't a number are 0", () => {
  assert.equal(run([tiny("T", ["Sab"])], Number.NaN).spent, 0);
});

// ---- bundled boards (every class, no character) ----
const node = (row: number, col: number, grade = "Common", type = "Stat", desc = "HP +100") => ({ row, col, grade, type, effectList: [{ desc }], icon: "" });
const board7 = (tens: number) => ["Nezekan", "Zikel", "Vaizel", "Triniel", "Ariel", "Azphel", "Marchutan"].map((name, i) => ({
  id: tens * 10 + i + 1, name, nodeList: [node(8, 8, "None", "Start", ""), node(8, 9), node(8, 7, "Rare")] }));

test("loadBundled: classes with 7 boards, nodes through parseNode, nothing open", () => {
  const out = loadBundled({ source: "x", read: "2026-12-30", classes: [{ name: "Templar", checked: true, boards: board7(2) }, { name: "Fighter", checked: false, boards: board7(9) }] });
  assert.deepEqual(out.map((c) => [c.name, c.checked, c.boards.length]), [["Templar", true, 7], ["Fighter", false, 7]]);
  assert.deepEqual(out[0].boards[0].nodes.map((n) => [n.row, n.col, n.cost, n.open]), [[8, 8, 0, false], [8, 9, 1, false], [8, 7, 2, false]]);
});

test("loadBundled drops a malformed class", () => {
  const six = board7(3).slice(0, 6);
  const noStart = board7(4).map((b) => ({ ...b, nodeList: b.nodeList.slice(1) }));
  const odd = board7(6).map((b, i) => i ? b : { ...b, nodeList: [...b.nodeList, { ...b.nodeList.at(-1), row: 99, grade: "Mythic" }] }); // review: an unknown glyph rejects it
  const out = loadBundled({ classes: [{ name: "Sorcerer", checked: true, boards: odd }, { name: "Ranger", checked: true, boards: six }, { name: "Assassin", checked: true, boards: noStart },
    { name: "", checked: true, boards: board7(5) }, { name: "Cleric", checked: true, boards: board7(7) }, 7] });
  assert.deepEqual(out.map((c) => c.name), ["Cleric"]);
  assert.deepEqual(loadBundled(null), []);
});

test("tensOf: a profile's 7 ids give its tens; mixed ids give none", () => {
  assert.equal(tensOf([21, 22, 23, 24, 25, 26, 27]), 2);
  assert.equal(tensOf([11, 22]), null);
  assert.equal(tensOf([]), null);
});

test("defaultClass: job, alias Brawler/Fighter, stored, first, none", () => {
  const names = ["Gladiator", "Templar", "Fighter"];
  assert.equal(defaultClass("templar", null, names), "Templar");
  assert.equal(defaultClass("Brawler", "Templar", names), "Fighter");
  assert.equal(defaultClass("", "Templar", names), "Templar");
  assert.equal(defaultClass(undefined, "Gone", names), "Gladiator");
  assert.equal(defaultClass("Sorcerer", null, names), "Gladiator");
  assert.equal(defaultClass("x", null, []), null);
});

const BUNDLED = loadBundled(JSON.parse(readFileSync(new URL("../assets/daevanion-boards.json", import.meta.url), "utf8")));

test("bundled boards: every class has 7 boards with the pool's names, nothing open, costs add up", () => {
  const names = ["Nezekan", "Zikel", "Vaizel", "Triniel", "Ariel", "Azphel", "Marchutan"];
  assert.deepEqual(BUNDLED.map((c) => c.name), ["Gladiator", "Templar", "Ranger", "Assassin", "Spiritmaster", "Sorcerer", "Cleric", "Chanter", "Brawler"]);
  for (const c of BUNDLED) {
    assert.ok(c.checked, c.name);
    assert.deepEqual(c.boards.map((b) => b.name), names, c.name);
    for (const b of c.boards) {
      const start = b.nodes.filter((n) => n.kind === "start");
      assert.deepEqual(start.map((n) => [n.row, n.col]), [[8, 8]], `${c.name} ${b.name}`);
      assert.ok(b.nodes.every((n) => !n.open), `${c.name} ${b.name} open`);
      assert.ok(b.nodes.reduce((s, n) => s + n.cost, 0) > 0);
    }
  }
  const templar = BUNDLED.find((c) => c.name === "Templar")!;
  assert.deepEqual(templar.boards.map((b) => b.nodes.reduce((s, n) => s + n.cost, 0)), [134, 134, 134, 168, 232, 232, 232]);
});

test("bundled Templar matches the official fixture", () => {
  const templar = BUNDLED.find((c) => c.name === "Templar")!;
  const shape = (b: OptBoard) => b.nodes.map((n) => `${n.row},${n.col},${n.grade},${n.kind},${n.effects.map((e) => e.name + e.value).join("/")}`).sort();
  assert.deepEqual(templar.boards.map(shape), BOARDS.map(shape));
});

// ---- owned by hand ----
test("owned by hand is free and starts paths", () => {
  // S a b c: b owned by hand (connected through a? no: a not owned) → loose; a owned by hand → b connected, c costs 1.
  const t = tiny("T", ["Sabc"]);
  const r = run([t], 1, { order: ["c|false"], owned: [{ board: "T", row: 1, col: 2 }, { board: "T", row: 1, col: 3 }] });
  assert.deepEqual(at(r, "T"), ["1,4"]);
  assert.deepEqual(r.loose, []);
});

test("owned by hand counts for minimums", () => {
  const r = run([tiny("T", ["aaSbb"])], 1, { order: ["a|false"], mins: { "b|false": 2 }, owned: [{ board: "T", row: 1, col: 4 }] });
  assert.deepEqual(at(r, "T"), ["1,5"]);
  assert.deepEqual(r.unmet, []);
});

test("loose owned glyphs are listed and start no path", () => {
  // S x y z: z owned by hand but not connected; with 1 point the path can't start from z, so y (next to z) isn't reachable.
  const r = run([tiny("T", ["Sxyz"])], 1, { order: ["y|false"], owned: [{ board: "T", row: 1, col: 4 }] });
  assert.deepEqual(r.loose, [{ board: "T", row: 1, col: 4 }]);
  assert.deepEqual(at(r, "T"), []);
  const two = run([tiny("T", ["Sxyz"])], 2, { order: ["y|false"], owned: [{ board: "T", row: 1, col: 4 }], connect: true });
  assert.deepEqual(at(two, "T"), ["1,2", "1,3"]); // reached from the start
  assert.deepEqual(two.loose, [{ board: "T", row: 1, col: 4 }]); // still not connected in the game: the mark stays flagged
});

test("review: a minimum never aims at a glyph already owned", () => {
  const r = run([tiny("T", ["bSxb"])], 1, { order: ["x|false", "b|false"], mins: { "b|false": 2 }, owned: [{ board: "T", row: 1, col: 4 }], connect: true });
  assert.deepEqual([at(r, "T"), r.unmet], [["1,1"], []]);
});

test("review: looseOwned covers every board; a board without a start seeds from its owned glyphs", () => {
  const a = tiny("A", ["Sxy"]), b = tiny("B", ["Sxy"]);
  assert.deepEqual(looseOwned([a, b], [{ board: "B", row: 1, col: 3 }]), [{ board: "B", row: 1, col: 3 }]);
  const noStart: OptBoard = { name: "N", nodes: tiny("N", ["xyz"]).nodes.map((n, i) => ({ ...n, open: i === 0 })) };
  assert.deepEqual(at(run([noStart], 1, { order: ["y|false"] }), "N"), ["1,2"]);
});

test("presets keep owned marks; old presets get none", () => {
  const withOwned = { ...PRESET, owned: [{ board: "Nezekan", row: 3, col: 4 }] };
  assert.deepEqual(cleanPresets(JSON.parse(JSON.stringify([withOwned])))[0].owned, withOwned.owned);
  const old = JSON.parse(JSON.stringify(PRESET)); delete old.owned;
  assert.deepEqual(cleanPresets([old])[0].owned, []);
  const { preset, dropped } = fitPreset({ ...withOwned, require: [], avoid: [], owned: [...withOwned.owned, { board: "Nezekan", row: 1, col: 1 }] }, BOARDS);
  assert.deepEqual([preset.owned, dropped], [withOwned.owned, 1]);
});

test("glyphIcon: grades, owned, start per class", () => {
  const B = "https://assets.playnccdn.com/static-aion2/characters/img/daevanion/board_icon_";
  const n = (grade: BoardNode["grade"], open = false) => ({ ...tiny("T", ["a"]).nodes[0], grade, kind: grade === "Start" ? "start" as const : "stat" as const, open });
  assert.equal(glyphIcon(n("Common"), "Templar"), B + "common.png");
  assert.equal(glyphIcon(n("Unique", true), "Templar"), B + "unique_open.png");
  assert.equal(glyphIcon(n("Start"), "Templar"), B + "start_templar.png");
  assert.equal(glyphIcon(n("Start"), "Spiritmaster"), B + "start_elementalist.png");
  assert.equal(glyphIcon(n("Start"), "brawler"), B + "start_fighter.png");
  assert.equal(glyphIcon(n("Start"), "Fighter"), B + "start_fighter.png");
  assert.equal(glyphIcon(n("Start"), "Painter"), null);
});

test("guideSquares: steps on the board's grid, numbers, holes empty", () => {
  const b = tiny("T", ["..a", "Sbc"]);                      // rows 1-2, cols 1-3 (row 1 col 1-2 holes)
  const steps = [{ board: "T", row: 2, col: 2, n: 1 }, { board: "T", row: 1, col: 3, n: 3 }, { board: "U", row: 1, col: 1, n: 1 }] as Step[];
  assert.deepEqual(guideSquares(b, steps), { board: "T", rows: 2, cols: 3, squares: [{ r: 1, c: 1, n: 1 }, { r: 0, c: 2, n: 3 }] });
  assert.deepEqual(guideSquares(b, []).squares, []);
});
