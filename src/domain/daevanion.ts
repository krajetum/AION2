// Daevanion optimizer (Plan › Daevanion optimizer, `daevanion-optimizer.plan.md` / `.design.md`): which glyphs to open next
// on a class's boards for the stats and skills the player wants, with the points they have left. Boards come from the
// official site (`armory.ts` `parseBoard` nodes); everything here is pure.
import type { BoardNode, StatLine } from "./armory.ts";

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
