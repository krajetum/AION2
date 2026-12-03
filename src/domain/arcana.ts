// Players › Best upgrades › Arcana: the Transmute (the game's Arcana window): a Unique arcana's 4 skills drawn again,
// 1 or 2 of them picked by the player and sure, the others drawn at random, all equally likely, from the arcana's pool,
// never twice the same; grade, main effect (Life [Yustiel] …) and item level stay; the arcana starts again at +0.
// Then each of its 5 enhance levels adds +1 to one of the 4 skills at random (a new arcana: every skill +1).
// The player's answers and screenshots, 2026-11-27 (a Templar's pools); no transmute without a pick.
// How players do it (the player, 2026-11-27): the Chalice is crafted with the 2 main skills picked (dropping one with
// the right skills out of 22 takes great luck); the golden ones (4 skills out of 5-6) are farmed, a transmute costs
// too much for its odds. Levels gone to the wrong skills: find another of that kind with the same skills and feed the
// old one into it: the new one takes all its XP and draws the levels again.
// What to look for depends on the rest: the main active skills are taken to level 20 (an active already at 20 without
// this arcana, from gear lines and the other arcana, needn't be on it; the BiS cards are one example build), the main
// passives as high as they go. The profile's skill levels (equipment answer) include every bonus: checked 2026-11-27 on
// the player's Templar (Judgment 21 = 14 + Chalice 2 + Parchment 4 + ring 1).

export const TRANSMUTE_CHECKED = "2026-11-27";
/** Skills a transmute can draw per arcana: the Chalice any of the class's 22, the others a fixed share of them
 *  (Parchment 6, Compass 6, Bell 5, Mirror the 5 left). Counted on a Templar, taken as every class's. */
export const ARCANA_POOL: Record<string, number> = { Arcana1: 22, Arcana2: 6, Arcana3: 6, Arcana4: 5, Arcana5: 5 };
/** What a transmute costs by how many skills are picked. */
export const TRANSMUTE = [{ fixed: 1, crystals: 5, kina: 2_000_000 }, { fixed: 2, crystals: 15, kina: 5_000_000 }];
export const ARCANA_SKILLS = 4;
export const ARCANA_LEVELS = 5;
const choose = (n: number, k: number) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};
/** P(exactly x of the `good` ones among `draw` taken from `pool`, without putting back). */
const hyper = (pool: number, good: number, draw: number, x: number) => choose(good, x) * choose(pool - good, draw - x) / choose(pool, draw);

export interface TransmuteOption {
  fixed: string[]; crystals: number; kina: number;
  better: number; // chance a try gives more best-in-slot skills than the arcana has now
  perfect: number; // chance a try gives all of them
  expected: number; // best-in-slot skills on average after a try
}
/** Arcanas worth crafting (transmuting), and with how many skills picked. */
export const CRAFTED: Record<string, number> = { Arcana1: 2 };

export interface ArcanaPlan {
  have: string[]; missing: string[]; pool: number;
  craft: boolean; // the Chalice: transmute with 2 picked; the others: farm one with the right skills
  // Extra levels on a skill the list doesn't want. Levels past 20 on a wanted skill are never wasted: they still scale and free other
  // pieces for other lines (the player, 2026-12-03; until then they were, and every piece holding the skill saw itself as the surplus).
  wasted: { name: string; levels: number }[];
  options: TransmuteOption[];
  levels: number | null; // chance the 5 random levels give the list's levels (+4 / +3 / +1 / +1), on an arcana with all of them
}

/** The levels a list asks for ("+4") over a new arcana's +1: the chance 5 random +1s land exactly there. */
export function levelChance(levels: number[]): number | null {
  if (levels.length !== ARCANA_SKILLS) return null;
  const extra = levels.map((l) => l - 1);
  if (extra.some((e) => e < 0) || extra.reduce((a, b) => a + b, 0) !== ARCANA_LEVELS) return null;
  let ways = 1;
  for (let i = 2; i <= ARCANA_LEVELS; i++) ways *= i;
  for (const e of extra) for (let i = 2; i <= e; i++) ways /= i;
  return ways / ARCANA_SKILLS ** ARCANA_LEVELS;
}

export type SkillTotals = Record<string, { level: number; passive: boolean }>;

/** A plan for one arcana: its skills against the ideal ones (most wanted first, as the list orders them), given the
 *  character's skill levels with every bonus (`totals`, the profile's; none = the list alone). */
export function arcanaPlan(slot: string, held: { name: string; level?: number | null }[], ideal: { stat: string; value?: string }[], totals: SkillTotals = {}): ArcanaPlan | null {
  const pool = ARCANA_POOL[slot];
  if (!pool || !ideal.length) return null;
  const skills = held.map((h) => h.name), craft = slot in CRAFTED;
  const here = (name: string) => held.find((h) => h.name === name)?.level ?? 0;
  const list = ideal.slice(0, ARCANA_SKILLS).map((l) => l.stat);
  const want = list;
  const levelOf = (l: { value?: string }) => Number(String(l.value ?? "").replace(/[^\d]/g, "")) || 0;
  const have = want.filter((s) => skills.includes(s)), missing = want.filter((s) => !skills.includes(s));
  const options: TransmuteOption[] = [];
  if (missing.length && craft) for (const t of TRANSMUTE) {
    if (t.fixed > want.length || t.fixed !== CRAFTED[slot]) continue;
    const draw = ARCANA_SKILLS - t.fixed, left = pool - t.fixed, good = want.length - t.fixed;
    let better = 0, perfect = 0, expected = t.fixed;
    for (let x = 0; x <= Math.min(good, draw); x++) {
      const p = hyper(left, good, draw, x);
      if (t.fixed + x > have.length) better += p;
      if (x === good) perfect += p;
      expected += x * p;
    }
    options.push({ fixed: want.slice(0, t.fixed), crystals: t.crystals, kina: t.kina, better, perfect, expected });
  }
  const levels = levelChance(ideal.map(levelOf));
  const wasted = held.flatMap((h): ArcanaPlan["wasted"] => {
    const l = h.level ?? 0;
    return !want.includes(h.name) && l > 1 ? [{ name: h.name, levels: l - 1 }] : [];
  });
  return { have, missing, pool, craft, wasted, options, levels };
}
