// Daevanion optimizer (Plan › Daevanion optimizer, `daevanion-optimizer.plan.md` / `.design.md`): which glyphs to open next
// on a class's boards for the stats and skills the player wants, with the points they have left. Boards come from the
// official site (`armory.ts` `parseBoard` nodes); everything here is pure.
import { addLines, parseNode, type BoardNode, type StatLine } from "./armory.ts";

/** Boards sharing one pool of points: the four Lords share the crystals' points, the others have their own (by board name: ids differ per class). */
export const POOLS: string[][] = [["Nezekan", "Zikel", "Vaizel", "Triniel"], ["Ariel"], ["Azphel"], ["Marchutan"]];
export const poolOf = (board: string): string[] => POOLS.find((p) => p.includes(board)) ?? [board];
export const poolKey = (board: string): string => poolOf(board).join("+");

export interface OptBoard { name: string; nodes: BoardNode[] }
export interface NodeRef { board: string; row: number; col: number }

/** An effect glyphs give, keyed like `addLines` (name + whether it is a %): count = glyphs with it, total = their sum. */
export interface Effect { key: string; name: string; count: number; total: number; pct: boolean; skill: boolean }
export const effectKey = (l: StatLine) => `${l.name}|${l.pct}`;

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Every effect of the boards, in the order first met (board order, then the site's node order): the default priority order. */
export function effectsOf(boards: OptBoard[]): Effect[] {
  const out = new Map<string, Effect>();
  for (const b of boards) for (const n of b.nodes) for (const l of n.effects) {
    const k = effectKey(l), had = out.get(k);
    if (had) { had.count++; had.total = round2(had.total + l.value); }
    else out.set(k, { key: k, name: l.name, count: 1, total: l.value, pct: l.pct, skill: n.kind === "skill" });
  }
  return [...out.values()];
}

/** What one glyph of an effect usually gives (the median over the boards): the unit values are counted in, so Critical Hit +10 = 2 units where +5 is usual. */
export function typicalOf(boards: OptBoard[]): Map<string, number> {
  const vals = new Map<string, number[]>();
  for (const b of boards) for (const n of b.nodes) for (const l of n.effects) {
    const k = effectKey(l);
    (vals.get(k) ?? vals.set(k, []).get(k)!).push(l.value);
  }
  return new Map([...vals].map(([k, v]) => {
    const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
    return [k, s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2];
  }));
}

/** The weight of the effect ranked `rank` (0-based) of `n` ticked: 1st = 1, the last about ½. Flat enough that cheap glyphs of a
 *  low rank still beat a far glyph of the first per point spent, as NotMeter does (Ariel, 20 points: 18 cheap Commons). */
export const rankWeight = (rank: number, n: number): number => 0.5 + 0.5 * (n - rank) / n;

/** A glyph's worth: its ticked effects' weights × how many usual glyphs of that effect it is worth. */
export function nodeValue(node: BoardNode, weights: Map<string, number>, typical: Map<string, number>): number {
  let v = 0;
  for (const l of node.effects) {
    const w = weights.get(effectKey(l));
    if (!w) continue;
    const t = typical.get(effectKey(l)) || Math.abs(l.value) || 1;
    v += w * l.value / t;
  }
  return v;
}

export interface OptInput {
  boards: OptBoard[];             // the pool's boards, or one board
  points: number;                 // points still to spend (the number before the "/" next to the crystal)
  order: string[];                // ticked effect keys, 1st = most weight
  mins: Record<string, number>;   // effect key → minimum glyphs (owned ones count); an effect with a minimum counts as ticked
  require: NodeRef[]; avoid: NodeRef[];
  connect: boolean;               // true = any glyph not avoided may connect; false = only glyphs with a ticked effect (and Require paths)
  typical?: Map<string, number>;  // effect key → usual value per glyph (the page passes every board of the class); default: these boards'
  owned?: NodeRef[];              // glyphs owned by hand (NotMeter's Owned): free like open ones; paths start only from those connected to the start
}
export interface Step extends NodeRef { cost: number; n: number } // n = 1-based click order on its board
export type Unmet = { kind: "min"; effect: string; have: number; want: number } | { kind: "require"; ref: NodeRef } | { kind: "avoid-require"; ref: NodeRef };
export interface OptResult { steps: Step[]; perBoard: Record<string, number>; spent: number; added: StatLine[]; unmet: Unmet[]; loose: NodeRef[] }

const cell = (row: number, col: number) => `${row},${col}`;
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** One board while the engine works on it: its glyphs by place and the ones taken (start + owned + chosen). */
class Grid {
  readonly at = new Map<string, BoardNode>();
  readonly taken = new Set<string>();   // owned + steps
  readonly owned = new Set<string>();   // start + open + owned by hand
  readonly board: OptBoard;
  private start = "";
  constructor(board: OptBoard, byHand: Set<string> = new Set()) {
    this.board = board;
    for (const n of board.nodes) {
      const k = cell(n.row, n.col);
      this.at.set(k, n);
      if (n.kind === "start") this.start = k;
      if (n.kind === "start" || n.open || byHand.has(k)) { this.taken.add(k); this.owned.add(k); }
    }
    this.looseAtStart = this.loose();
  }
  /** Owned glyphs not connected to the start through owned glyphs, as the game would see them (before any step). */
  readonly looseAtStart: string[];
  /** The taken glyphs connected to the start through taken glyphs: where a path may grow from. */
  seeds(): Set<string> {
    const seen = new Set<string>(this.start ? [this.start] : this.owned), todo = [...seen]; // no start (a live board read oddly): owned glyphs seed
    while (todo.length) {
      const [r, c] = todo.pop()!.split(",").map(Number);
      for (const [dr, dc] of NEAR) {
        const k = cell(r + dr, c + dc);
        if (this.taken.has(k) && !seen.has(k)) { seen.add(k); todo.push(k); }
      }
    }
    return seen;
  }
  /** Owned glyphs not connected to the start (they count, but no path starts from them). */
  loose(): string[] { const s = this.seeds(); return [...this.owned].filter((k) => !s.has(k)); }
  /** Cheapest way (the cost of every glyph entered) from the taken glyphs to every glyph `ok` lets through. */
  reach(ok: (n: BoardNode, k: string) => boolean): { dist: Map<string, number>; prev: Map<string, string> } {
    const dist = new Map<string, number>(), prev = new Map<string, string>(), done = new Set<string>();
    const queue: [number, string][] = [];
    const seeds = this.seeds();
    for (const k of seeds) { dist.set(k, 0); queue.push([0, k]); }
    while (queue.length) {
      let best = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[best][0]) best = i;
      const [d, k] = queue[best];
      queue[best] = queue[queue.length - 1]; queue.pop();
      if (done.has(k)) continue;
      done.add(k);
      const [r, c] = k.split(",").map(Number);
      for (const [dr, dc] of NEAR) {
        const nk = cell(r + dr, c + dc), n = this.at.get(nk);
        if (!n || done.has(nk) || seeds.has(nk) || (!this.taken.has(nk) && !ok(n, nk))) continue;
        const nd = d + (this.taken.has(nk) ? 0 : n.cost); // a loose owned glyph is crossed for free once reached
        if (nd < (dist.get(nk) ?? Infinity)) { dist.set(nk, nd); prev.set(nk, k); queue.push([nd, nk]); }
      }
    }
    return { dist, prev };
  }
  /** The glyphs to open to reach `k`, from the taken side outward. */
  path(prev: Map<string, string>, k: string): string[] {
    const out: string[] = [];
    for (let x: string | undefined = k; x !== undefined; x = prev.get(x)) if (!this.taken.has(x)) out.unshift(x); // seeds have no prev
    return out;
  }
}

/** Which glyphs to open, in click order, for the effects wanted with the points left (path greedy, ADR-1):
 *  Require glyphs first (nearest first), then each minimum, then the best value per point until the points run out. */
export function optimize(input: OptInput): OptResult {
  const { boards, order, mins, connect } = input;
  const typical = input.typical ?? typicalOf(boards);
  const weights = new Map(order.map((k, i) => [k, rankWeight(i, order.length)]));
  const minKeys = [...order.filter((k) => mins[k] > 0), ...Object.keys(mins).filter((k) => mins[k] > 0 && !order.includes(k))];
  for (const k of minKeys) if (!weights.has(k)) weights.set(k, rankWeight(order.length, order.length + 1));
  const ref = (b: string, k: string) => `${b}|${k}`;
  const byHand = (name: string) => new Set((input.owned ?? []).filter((r) => r.board === name).map((r) => cell(r.row, r.col)));
  const grids = boards.filter((b) => b.nodes.length).map((b) => new Grid(b, byHand(b.name)));
  const here = (r: NodeRef) => grids.some((g) => g.board.name === r.board); // marks on other boards (another pool) are not this run's
  const requires = input.require.filter(here), avoids = input.avoid.filter(here);
  const avoid = new Set(avoids.map((r) => ref(r.board, cell(r.row, r.col))));
  const required = new Set(requires.map((r) => ref(r.board, cell(r.row, r.col))));
  const value = new Map<BoardNode, number>();
  const valueOf = (n: BoardNode) => value.get(n) ?? value.set(n, nodeValue(n, weights, typical)).get(n)!;
  const wanted = (n: BoardNode) => n.effects.some((l) => weights.has(effectKey(l)));
  const steps: Step[] = [], unmet: Unmet[] = [];
  let left = Number.isFinite(input.points) ? Math.max(0, Math.floor(input.points)) : 0;

  const allowed = (g: Grid, forRequire: boolean) => (n: BoardNode, k: string) =>
    !avoid.has(ref(g.board.name, k)) && (connect || forRequire || wanted(n) || required.has(ref(g.board.name, k)));
  const take = (g: Grid, path: string[]) => {
    for (const k of path) {
      const n = g.at.get(k)!;
      g.taken.add(k);
      left -= n.cost;
      steps.push({ board: g.board.name, row: n.row, col: n.col, cost: n.cost, n: 0 }); // numbered by clickOrder
    }
  };
  /** The best path over every board to a glyph `target` accepts: the most value per point, then the most value, then the cheapest. */
  const best = (target: (n: BoardNode) => boolean) => {
    let pick: { g: Grid; path: string[]; ratio: number; value: number; cost: number } | null = null;
    for (const g of grids) {
      const { dist, prev } = g.reach(allowed(g, false));
      for (const [k, cost] of dist) {
        if (cost === 0 || g.taken.has(k) || cost > left || !target(g.at.get(k)!)) continue; // a taken glyph adds nothing
        const path = g.path(prev, k), v = path.reduce((s, p) => s + valueOf(g.at.get(p)!), 0), ratio = v / cost;
        if (!pick || ratio > pick.ratio + 1e-9 || (Math.abs(ratio - pick.ratio) <= 1e-9 && (v > pick.value + 1e-9 || (Math.abs(v - pick.value) <= 1e-9 && cost < pick.cost))))
          pick = { g, path, ratio, value: v, cost };
      }
    }
    return pick;
  };

  // (a) Require glyphs, nearest first.
  const pending = requires.filter((r) => {
    if (!avoid.has(ref(r.board, cell(r.row, r.col)))) return true;
    unmet.push({ kind: "avoid-require", ref: r });
    return false;
  });
  while (pending.length) {
    let pick: { i: number; g: Grid; path: string[]; cost: number } | null = null;
    for (let i = 0; i < pending.length; i++) {
      const r = pending[i], g = grids.find((x) => x.board.name === r.board), k = cell(r.row, r.col);
      if (!g || !g.at.has(k)) continue;
      if (g.taken.has(k)) { pick = { i, g, path: [], cost: 0 }; break; }
      const { dist, prev } = g.reach(allowed(g, true));
      const cost = dist.get(k);
      if (cost != null && cost <= left && (!pick || cost < pick.cost)) pick = { i, g, path: g.path(prev, k), cost };
    }
    if (!pick) { for (const r of pending) unmet.push({ kind: "require", ref: r }); break; }
    take(pick.g, pick.path);
    pending.splice(pick.i, 1);
  }

  // (b) Minimums, owned glyphs counting.
  const count = (key: string) => grids.reduce((s, g) => s + [...g.taken].filter((k) => g.at.get(k)!.effects.some((l) => effectKey(l) === key)).length, 0);
  for (const key of minKeys) {
    let have = count(key);
    while (have < mins[key]) {
      const pick = best((n) => n.effects.some((l) => effectKey(l) === key));
      if (!pick) break;
      take(pick.g, pick.path);
      have = count(key);
    }
    if (have < mins[key]) unmet.push({ kind: "min", effect: key, have, want: mins[key] });
  }

  // (c) Value per point.
  const fill = () => {
    for (;;) {
      const pick = best((n) => valueOf(n) > 0);
      if (!pick || pick.value <= 0) break;
      take(pick.g, pick.path);
    }
  };
  fill();

  // Improvement: drop the weakest leaf (not owned, not required, minimums kept), refill without it; keep only a better total.
  const total = () => steps.reduce((v, st) => v + valueOf(nodeAt(st)), 0);
  const nodeAt = (st: Step) => grids.find((g) => g.board.name === st.board)!.at.get(cell(st.row, st.col))!;
  for (let round = 0; round < SWAP_ROUNDS; round++) {
    const leaf = weakestLeaf(grids, steps, (st) => {
      if (required.has(ref(st.board, cell(st.row, st.col)))) return false;
      return nodeAt(st).effects.every((l) => !(mins[effectKey(l)] > 0) || count(effectKey(l)) - 1 >= mins[effectKey(l)]);
    }, (st) => valueOf(nodeAt(st)) / st.cost);
    if (!leaf) break;
    const before = total(), saved = { steps: [...steps], taken: grids.map((g) => new Set(g.taken)), left };
    const g = grids.find((x) => x.board.name === leaf.board)!, k = cell(leaf.row, leaf.col);
    g.taken.delete(k);
    steps.splice(steps.indexOf(leaf), 1);
    left += leaf.cost;
    avoid.add(ref(leaf.board, k)); // barred for this round's refill
    fill();
    avoid.delete(ref(leaf.board, k));
    if (total() > before + 1e-9) continue;
    steps.length = 0; steps.push(...saved.steps);
    grids.forEach((x, i) => { x.taken.clear(); for (const t of saved.taken[i]) x.taken.add(t); });
    left = saved.left;
    break;
  }

  return { ...finish(boards, grids, clickOrder(grids, steps), unmet),
    loose: grids.flatMap(looseRefs) };
}

/** Rounds of the improvement pass. */
const SWAP_ROUNDS = 3;

/** The chosen glyph `may` allows dropping whose removal leaves every other chosen glyph connected, with the lowest `score`. */
function weakestLeaf(grids: Grid[], steps: Step[], may: (s: Step) => boolean, score: (s: Step) => number): Step | null {
  let pick: Step | null = null;
  for (const st of steps) {
    if (!may(st) || (pick && score(st) >= score(pick))) continue;
    const g = grids.find((x) => x.board.name === st.board)!, k = cell(st.row, st.col);
    g.taken.delete(k);
    const ok = connected(g);
    g.taken.add(k);
    if (ok) pick = st;
  }
  return pick;
}

/** Every taken glyph of the grid reachable from its owned ones through taken glyphs. */
const looseRefs = (g: Grid): NodeRef[] => g.looseAtStart.map((k) => { const [row, col] = k.split(",").map(Number); return { board: g.board.name, row, col }; });

/** Glyphs owned (by the character or by hand) that aren't connected to their board's start, on every board given. */
export function looseOwned(boards: OptBoard[], owned: NodeRef[] = []): NodeRef[] {
  return boards.flatMap((b) => looseRefs(new Grid(b, new Set(owned.filter((r) => r.board === b.name).map((r) => cell(r.row, r.col))))));
}

function connected(g: Grid): boolean {
  const seen = g.seeds();
  return [...g.taken].every((k) => g.owned.has(k) || seen.has(k)); // every step still connected to the start
}

/** The steps by board (in the boards' order), each board's renumbered so every glyph is next to one opened before it
 *  (the engine's own order kept where it can be: the earliest step that is clickable goes next). */
function clickOrder(grids: Grid[], steps: Step[]): Step[] {
  const out: Step[] = [];
  for (const g of grids) {
    const have = new Set<string>();
    const flood = (from: string) => { // a glyph opened: it and the owned glyphs it connects
      const todo = [from];
      have.add(from);
      while (todo.length) {
        const [r, c] = todo.pop()!.split(",").map(Number);
        for (const [dr, dc] of NEAR) { const k = cell(r + dr, c + dc); if (g.owned.has(k) && !have.has(k)) { have.add(k); todo.push(k); } }
      }
    };
    const start = g.board.nodes.find((n) => n.kind === "start");
    if (start) flood(cell(start.row, start.col));
    else for (const k of g.owned) if (!have.has(k)) flood(k); // no start (a live board read oddly): the owned glyphs
    const todo = steps.filter((s) => s.board === g.board.name);
    while (todo.length) {
      const i = todo.findIndex((s) => NEAR.some(([dr, dc]) => have.has(cell(s.row + dr, s.col + dc))));
      if (i < 0) break; // can't happen: the chosen glyphs are connected
      const [s] = todo.splice(i, 1);
      flood(cell(s.row, s.col));
      out.push({ ...s, n: out.filter((x) => x.board === g.board.name).length + 1 });
    }
  }
  return out;
}

function finish(boards: OptBoard[], grids: Grid[], steps: Step[], unmet: Unmet[]): OptResult {
  const perBoard: Record<string, number> = {};
  for (const b of boards) perBoard[b.name] = 0;
  for (const s of steps) perBoard[s.board] += s.cost;
  const node = (s: Step) => grids.find((g) => g.board.name === s.board)!.at.get(cell(s.row, s.col))!;
  return { steps, perBoard, spent: steps.reduce((a, s) => a + s.cost, 0), added: addLines(steps.map((s) => node(s).effects)), unmet, loose: [] };
}

// ---- presets (AppData.daevanionPresets): named setups per class; node marks by board name + place ----
export type OptMode = "pool" | "board";
export interface DaevanionPreset {
  name: string; className: string;
  points: Record<string, number>;   // poolKey → points
  mode: OptMode;
  order: Record<string, string[]>;  // poolKey → ticked effect keys in priority order (pools share some effects, each keeps its own order)
  mins: Record<string, Record<string, number>>; // poolKey → effect key → minimum glyphs
  require: NodeRef[]; avoid: NodeRef[]; connect: boolean;
  owned: NodeRef[];                 // glyphs owned by hand (old presets: none)
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const counts = (v: unknown) => Object.fromEntries(Object.entries(isObj(v) ? v : {})
  .filter(([, n]) => typeof n === "number" && Number.isFinite(n) && n > 0).map(([k, n]) => [k, Math.floor(n as number)]));
const refs = (v: unknown): NodeRef[] => (Array.isArray(v) ? v : [])
  .filter((r) => isObj(r) && typeof r.board === "string" && Number.isInteger(r.row) && Number.isInteger(r.col))
  .map((r) => ({ board: r.board as string, row: r.row as number, col: r.col as number }));

/** The save file's presets, well-formed only (a name and a class each). */
export function cleanPresets(raw: unknown): DaevanionPreset[] {
  return (Array.isArray(raw) ? raw : []).filter((p) => isObj(p) && typeof p.name === "string" && p.name.trim() && typeof p.className === "string" && p.className)
    .map((p: any) => ({
      name: p.name.trim(), className: p.className, points: counts(p.points), mode: p.mode === "board" ? "board" : "pool",
      order: Object.fromEntries(Object.entries(isObj(p.order) ? p.order : {}).filter(([, v]) => Array.isArray(v))
        .map(([k, v]) => [k, (v as unknown[]).filter((x): x is string => typeof x === "string")])),
      mins: Object.fromEntries(Object.entries(isObj(p.mins) ? p.mins : {}).filter(([, v]) => isObj(v)).map(([k, v]) => [k, counts(v)])),
      require: refs(p.require), avoid: refs(p.avoid), connect: p.connect === true, owned: refs(p.owned),
    }));
}

/** A class's presets (any case), by name. */
export const presetsFor = (list: DaevanionPreset[], className: string): DaevanionPreset[] =>
  list.filter((p) => p.className.toLowerCase() === className.toLowerCase()).sort((a, b) => a.name.localeCompare(b.name));

/** The preset with its Require / Avoid marks on glyphs these boards still have; `dropped` = marks removed. */
export function fitPreset(p: DaevanionPreset, boards: OptBoard[]): { preset: DaevanionPreset; dropped: number } {
  const has = new Set(boards.flatMap((b) => b.nodes.map((n) => `${b.name}|${cell(n.row, n.col)}`)));
  const keep = (l: NodeRef[]) => l.filter((r) => has.has(`${r.board}|${cell(r.row, r.col)}`));
  const require = keep(p.require), avoid = keep(p.avoid), owned = keep(p.owned ?? []);
  return { preset: { ...p, require, avoid, owned }, dropped: p.require.length - require.length + p.avoid.length - avoid.length + (p.owned ?? []).length - owned.length };
}

// ---- every class's boards, bundled (src/assets/daevanion-boards.json, scripts/daevanion-boards.mjs; daevanion-no-character.plan.md) ----
export interface ClassBoards { name: string; checked: boolean; boards: OptBoard[] }
export const BOARDS_PER_CLASS = 7;

/** The bundled file → classes with 7 well-formed boards each (nodes through parseNode, one Start each, none open); others dropped. */
export function loadBundled(raw: unknown): ClassBoards[] {
  const list = isObj(raw) && Array.isArray(raw.classes) ? raw.classes : [];
  const out: ClassBoards[] = [];
  for (const c of list) {
    if (!isObj(c) || typeof c.name !== "string" || !c.name.trim() || !Array.isArray(c.boards) || c.boards.length !== BOARDS_PER_CLASS) continue;
    const boards = c.boards.map((b: any): OptBoard | null => {
      if (!isObj(b) || typeof b.name !== "string" || !Array.isArray(b.nodeList)) return null;
      const raw = b.nodeList.filter((n: any) => n?.type !== "None").map((n: any) => parseNode({ ...n, open: 0 }));
      if (raw.some((n: BoardNode | null) => !n)) return null; // an unknown glyph: never a board with a hole in it
      const nodes = raw as BoardNode[];
      return nodes.filter((n: BoardNode) => n.kind === "start").length === 1 ? { name: b.name, nodes } : null;
    });
    if (boards.every((b): b is OptBoard => !!b)) out.push({ name: c.name.trim(), checked: c.checked === true, boards });
  }
  return out;
}

/** The tens a profile's board ids share (21..27 → 2), or null. */
export function tensOf(boardIds: number[]): number | null {
  const t = new Set(boardIds.map((id) => Math.floor(id / 10)));
  return t.size === 1 ? [...t][0] : null;
}

/** The site and the meter say "Brawler"; players (and older names) say "Fighter". */
export const CLASS_ALIASES: Record<string, string[]> = { brawler: ["fighter"], fighter: ["brawler"] };
/** The Daevanion page's default class: the meter's job (any case, or an alias), else the stored one, else the first. */
export function defaultClass(job: string | null | undefined, stored: string | null, classes: string[]): string | null {
  const find = (n: string | null | undefined) => {
    const k = (n ?? "").trim().toLowerCase();
    if (!k) return null;
    return classes.find((c) => c.toLowerCase() === k) ?? classes.find((c) => (CLASS_ALIASES[k] ?? []).includes(c.toLowerCase())) ?? null;
  };
  return find(job) ?? find(stored) ?? classes[0] ?? null;
}

/** The official site's glyph pictures (2026-12-30: the detail endpoint's `icon`, "…_Sprite.png", is a file that doesn't exist). */
const GLYPH_BASE = "https://assets.playnccdn.com/static-aion2/characters/img/daevanion/board_icon_";
const START_SLUG: Record<string, string> = { gladiator: "gladiator", templar: "templar", ranger: "ranger", assassin: "assassin",
  spiritmaster: "elementalist", sorcerer: "sorcerer", cleric: "cleric", chanter: "chanter", brawler: "fighter", fighter: "fighter" };

/** A glyph's picture: its grade (`_open` when owned), the start in the class's own; null = no picture known (the grid shows ★). */
export function glyphIcon(n: Pick<BoardNode, "grade" | "kind" | "open">, className: string): string | null {
  if (n.kind === "start") { const s = START_SLUG[className.trim().toLowerCase()]; return s ? `${GLYPH_BASE}start_${s}.png` : null; }
  return `${GLYPH_BASE}${n.grade.toLowerCase()}${n.open ? "_open" : ""}.png`;
}

/** The guide over the game (Plan › Daevanion optimizer's "Show in game"): the board's suggested steps on its grid. */
export interface DvGuide { board: string; rows: number; cols: number; squares: { r: number; c: number; n: number }[] }

/** The shown board's steps as squares in its bounding box (the min row / col of every glyph = 0), numbered as on the page. */
export function guideSquares(board: OptBoard, steps: Step[]): DvGuide {
  const rows = board.nodes.map((n) => n.row), cols = board.nodes.map((n) => n.col);
  const r0 = rows.length ? Math.min(...rows) : 0, c0 = cols.length ? Math.min(...cols) : 0;
  return {
    board: board.name,
    rows: rows.length ? Math.max(...rows) - r0 + 1 : 0,
    cols: cols.length ? Math.max(...cols) - c0 + 1 : 0,
    squares: steps.filter((s) => s.board === board.name).map((s) => ({ r: s.row - r0, c: s.col - c0, n: s.n })),
  };
}
