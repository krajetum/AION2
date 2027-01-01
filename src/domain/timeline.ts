// A boss fight second by second: your damage sampled from the meter's updates (each carries the whole fight), kept
// on the Fight Log's record, and what it tells: the best burst, the opener, the seconds with no damage. Pure.
import { displayName, hpLeft, type Fight, type PlayerRow } from "./meter.ts";

/** Seconds kept: a fight left running for hours stops being sampled. */
export const MAX_SECONDS = 3600;

/**
 * Your damage so far into the slot of the fight's current second (`cum[s]` = the total as of the last update in
 * second s; seconds no update fell in repeat the one before). Start a new array when the fight ends.
 */
export function sample(cum: number[], f: Fight): number[] {
  if (!f.target?.isBoss) return cum;
  const s = Math.floor(f.battleTimeMs / 1000);
  if (s < 0 || s >= MAX_SECONDS) return cum;
  while (cum.length < s) cum.push(cum.at(-1) ?? 0);
  cum[s] = f.rows.find((r) => r.isYou)?.damage ?? cum.at(-1) ?? 0;
  return cum;
}

/** The samples as damage per second. */
export const perSecond = (cum: number[]): number[] => cum.map((v, i) => Math.max(0, v - (cum[i - 1] ?? 0)));

const sum = (t: number[]) => t.reduce((a, v) => a + v, 0);

/** The best `window` seconds in a row: their DPS and the second they start at; null for a shorter fight. */
export function burst(t: number[], window = 10): { dps: number; at: number } | null {
  if (t.length < window) return null;
  let run = sum(t.slice(0, window)), best = run, at = 0;
  for (let i = window; i < t.length; i++) {
    run += t[i] - t[i - window];
    if (run > best) { best = run; at = i - window + 1; }
  }
  return { dps: best / window, at };
}

/** DPS over the first `seconds` (the whole fight if shorter). */
export const opener = (t: number[], seconds = 15): number => (t.length ? sum(t.slice(0, seconds)) / Math.min(seconds, t.length) : 0);

/** Seconds with no damage of yours (dead, a mechanic, running), the longest stretch of them, and your DPS over the rest. */
export function downtime(t: number[]): { idle: number; longest: number; at: number; activeDps: number } {
  let idle = 0, longest = 0, at = 0, run = 0;
  t.forEach((v, i) => {
    run = v > 0 ? 0 : run + 1;
    if (!v) idle++;
    if (run > longest) { longest = run; at = i - run + 1; }
  });
  return { idle, longest, at, activeDps: sum(t) / Math.max(1, t.length - idle) };
}

/** A moving average over `window` seconds, for a line that reads as a trend rather than every hit. */
export function smooth(t: number[], window = 5): number[] {
  const h = Math.floor(window / 2);
  return t.map((_, i) => { const part = t.slice(Math.max(0, i - h), i + h + 1); return sum(part) / part.length; });
}

/**
 * The whole fight second by second, for the fight chart: each row's damage so far (by row id, the same slots as
 * `sample`) and the target's HP left in each second, 0..100. Start a new one when the fight ends.
 */
export interface Track { rows: Record<number, number[]>; hp: number[] }
export const newTrack = (): Track => ({ rows: {}, hp: [] });

export function sampleTrack(t: Track, f: Fight): Track {
  if (!f.target?.isBoss) return t;
  const s = Math.floor(f.battleTimeMs / 1000);
  if (s < 0 || s >= MAX_SECONDS) return t;
  for (const r of f.rows) {
    const cum = (t.rows[r.id] ??= []);
    while (cum.length < s) cum.push(cum.at(-1) ?? 0);
    cum[s] = r.damage;
  }
  const left = hpLeft(f.target);
  while (t.hp.length < s) t.hp.push(t.hp.at(-1) ?? 100);
  t.hp[s] = left == null ? (t.hp.at(-1) ?? 100) : Math.round(left * 1000) / 10;
  return t;
}

/**
 * The `max` biggest rows' damage per second (keyed by their shown name, all as long as the fight) and the HP: what the
 * Fight Log keeps and the chart draws. A row that came late has zeros before; one that left repeats its total (0/s).
 */
export function trackSeries(t: Track, rows: PlayerRow[], max = 10): { series: Record<string, number[]>; hp: number[] } {
  const len = Math.max(t.hp.length, ...Object.values(t.rows).map((c) => c.length));
  const series: Record<string, number[]> = {};
  for (const r of [...rows].sort((a, b) => b.damage - a.damage).slice(0, max)) {
    const cum = t.rows[r.id];
    if (!cum) continue;
    const full = Array.from({ length: len }, (_, i) => cum[Math.min(i, cum.length - 1)]);
    series[displayName(r)] = perSecond(full);
  }
  return { series, hp: t.hp.slice() };
}

/** Each series' damage in seconds [from, to), biggest first: the fight chart's picked window. */
export function windowTotals(series: Record<string, number[]>, from: number, to: number): { name: string; damage: number }[] {
  return Object.entries(series).map(([name, v]) => ({ name, damage: sum(v.slice(from, to)) }))
    .filter((x) => x.damage > 0).sort((a, b) => b.damage - a.damage);
}

/** A piece of a boss fight between two HP marks: seconds [from, to), the HP it started and ended at, party and your DPS. */
export interface Phase { from: number; to: number; hpFrom: number; hpTo: number; party: number; you: number }

/** The fight cut at the second the boss's HP first falls to each of `cuts` (%); a mark never reached ends the cutting.
 *  The last phase ends with the fight, at the HP left. */
export function phases(hp: number[], series: Record<string, number[]>, me: string | undefined, cuts = [75, 50, 25]): Phase[] {
  const marks: { at: number; hp: number }[] = [{ at: 0, hp: 100 }];
  for (const c of cuts) {
    const last = marks.at(-1)!.at, at = hp.findIndex((v, i) => i >= last && v <= c);
    if (at < 0) break;
    if (at > last) marks.push({ at, hp: c }); // two marks passed in one second: one phase across both
  }
  marks.push({ at: hp.length, hp: hp.at(-1) ?? 100 });
  const out: Phase[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const from = marks[i].at, to = marks[i + 1].at;
    if (to <= from) continue;
    const t = windowTotals(series, from, to), secs = to - from;
    out.push({ from, to, hpFrom: marks[i].hp, hpTo: marks[i + 1].hp, party: sum(t.map((x) => x.damage)) / secs,
      you: (t.find((x) => x.name === me)?.damage ?? 0) / secs });
  }
  return out;
}

// Training Dummy's stacked skill chart (`training-dummy-fixes.design.md`): a run's `series` = skill name → seconds.

/** The band for the skills past the chart's top 8 (the meter's `snapshot.rs` OTHER). */
export const OTHER = "Other";

/** Bands stacked bottom first: row i = rows 0..i added up, second by second (a shorter row adds nothing past its end). */
export function stackSeries(values: number[][]): number[][] {
  const out: number[][] = [];
  for (const row of values) {
    const below = out[out.length - 1] ?? [];
    const len = Math.max(row.length, below.length);
    out.push(Array.from({ length: len }, (_, i) => (below[i] ?? 0) + (row[i] ?? 0)));
  }
  return out;
}

/** The chart's "Average": damage so far over seconds so far, at each second. */
export function runningAverage(v: number[]): number[] {
  let total = 0;
  return v.map((x, i) => (total += x) / (i + 1));
}

/** Skill colours: the chart tokens, then a few more; "Other" muted. */
export const SKILL_COLORS = ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5", "#e879f9", "#38bdf8", "#f97316", "#a3e635"];

/** A skill's colour from its name (FNV-1a), the same in every update and run. */
export function skillColor(name: string): string {
  if (name === OTHER) return "--muted-foreground";
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return SKILL_COLORS[(h >>> 0) % SKILL_COLORS.length];
}

/** A run's series as chart lines, in their order (biggest first, as the meter sends them), "Other" last. Colours: a name
 *  in `memo` keeps the one it got (the same skill, one colour, live and across charts: the page keeps one memo); a new
 *  name takes its hashed colour, else the next one no line of this chart holds. */
export function skillLines(series: Record<string, number[]>, memo = new Map<string, string>()): { name: string; values: number[]; color: string }[] {
  const names = Object.keys(series).sort((a, b) => Number(a === OTHER) - Number(b === OTHER));
  const used = new Set(names.filter((n) => memo.has(n)).map((n) => memo.get(n)!));
  for (const name of [...names].sort()) {
    if (memo.has(name)) continue;
    let c = skillColor(name);
    if (name !== OTHER) for (let k = SKILL_COLORS.indexOf(c); used.has(c) && used.size < SKILL_COLORS.length; k++) c = SKILL_COLORS[(k + 1) % SKILL_COLORS.length];
    used.add(c);
    memo.set(name, c);
  }
  return names.map((name) => ({ name, values: series[name], color: memo.get(name)! }));
}

/** The live chart's band order: names already drawn keep their places (a rank swap doesn't remake the plot), new ones
 *  after them in the meter's order, "Other" last, names gone dropped. */
export function keepOrder(prev: string[], names: string[]): string[] {
  const now = new Set(names);
  const kept = prev.filter((n) => now.has(n) && n !== OTHER);
  const added = names.filter((n) => !kept.includes(n) && n !== OTHER);
  return [...kept, ...added, ...(now.has(OTHER) ? [OTHER] : [])];
}
