// Season missions as the game counts them (the meter's counters) + the season's data file. Pure: tested with `npm test`.
import type { ResetConfig } from "../config.ts";
import { nextBoundary, zonedToUtc } from "./time.ts";

// ── Season missions as the game counts them (src/assets/season-missions.json, one file per season) ─────────────
export const SEASON_TABS = ["Abyss", "Arena", "Transcendence", "Nightmare", "Challenge"] as const;
export type SeasonTab = (typeof SEASON_TABS)[number];
export type Cadence = "weekly" | "season";
export interface SeasonStep { target: number; trophies: number; coins: number; ap: number }
/** `unit: "minutes"`: the game counts minutes, the window shows hours. `confirmed: false` = id placed by window order.
 *  `task`: what the quest asks, the game's text with `{n}` = the step's target and `{s}` = "s" unless it is 1 (`taskText`). */
export interface SeasonCard { id: number; tab: SeasonTab; cadence: Cadence; name: string; unit?: "minutes"; task?: string; confirmed: boolean; steps: SeasonStep[] }
/** A counter the data file doesn't name: "Abyss · Season · card 3". */
export interface UnknownCard { id: number; tab: SeasonTab; cadence: Cadence; position: number }
export interface SeasonFile { season: string; end: string; cards: SeasonCard[]; exactTotals: Record<number, { coins: number; ap: number }> }

/** This week's season trophies (the window's bar): kept by the meter, no card. */
export const TROPHY_COUNTER = 220_000_100;

/** A card's id: `24 T C 1NN 00` (T tab 0-4, C 1 season / 2 weekly, NN its place; the 15:33 and 16:00 login tables). */
export function isSeasonId(id: number): boolean {
  const t = Math.floor(id / 1e6) % 10, c = Math.floor(id / 1e5) % 10;
  return Number.isInteger(id) && id >= 240_000_000 && id < 250_000_000 && id % 100 === 0
    && Math.floor(id / 1e4) % 10 === 1 && t <= 4 && (c === 1 || c === 2);
}
const tabOf = (id: number) => SEASON_TABS[Math.floor(id / 1e6) % 10];
const cadenceOf = (id: number): Cadence => (Math.floor(id / 1e5) % 10 === 1 ? "season" : "weekly");

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;

/** The bundled data file, its shape checked; null when anything is off. */
export function loadSeason(json: unknown): SeasonFile | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (typeof j.season !== "string" || typeof j.end !== "string" || !Array.isArray(j.cards)) return null;
  const cards: SeasonCard[] = [];
  for (const c of j.cards as Record<string, unknown>[]) {
    if (!c || !num(c.id) || !isSeasonId(c.id) || typeof c.name !== "string" || !Array.isArray(c.steps)) return null;
    const steps = (c.steps as Record<string, unknown>[]).map((s) =>
      s && num(s.target) && num(s.trophies) && num(s.coins) && num(s.ap) ? { target: s.target, trophies: s.trophies, coins: s.coins, ap: s.ap } : null);
    if (!steps.length || steps.some((s) => !s)) return null;
    cards.push({
      id: c.id, tab: tabOf(c.id), cadence: cadenceOf(c.id), name: c.name, confirmed: c.confirmed !== false,
      ...(c.unit === "minutes" ? { unit: "minutes" as const } : {}), ...(typeof c.task === "string" && c.task ? { task: c.task } : {}), steps: steps as SeasonStep[],
    });
  }
  const exactTotals: SeasonFile["exactTotals"] = {};
  for (const [k, v] of Object.entries((j.exactTotals ?? {}) as Record<string, { coins?: unknown; ap?: unknown }>)) {
    if (v && num(v.coins) && num(v.ap)) exactTotals[Number(k)] = { coins: v.coins, ap: v.ap };
  }
  return { season: j.season, end: j.end, cards, exactTotals };
}

/** The file when it belongs to the season running now (its name, before its end), else null. */
export function fileFor(file: SeasonFile | null, now: number, season: { name: string; end: string }): SeasonFile | null {
  return file && file.season === season.name && now < Date.parse(season.end + "T00:00:00Z") ? file : null;
}

/** The cards of the game's counter ids, in id order: named from the file, else by position among the tab's cards. */
export function cardsFor(file: SeasonFile | null, ids: number[], now: number, season: { name: string; end: string }): (SeasonCard | UnknownCard)[] {
  const f = fileFor(file, now, season);
  const known = new Map((f?.cards ?? []).map((c) => [c.id, c]));
  const all = [...new Set([...ids.filter(isSeasonId), ...known.keys()])].sort((a, b) => a - b);
  return [...new Set(ids.filter(isSeasonId))].sort((a, b) => a - b).map((id) => known.get(id) ?? {
    id, tab: tabOf(id), cadence: cadenceOf(id),
    position: all.filter((x) => tabOf(x) === tabOf(id) && cadenceOf(x) === cadenceOf(id)).indexOf(id) + 1,
  });
}

/** A card's value as the window shows it (minutes in whole hours; under an hour in minutes). */
export function valueText(card: SeasonCard | UnknownCard, v: number): string {
  if (!("unit" in card && card.unit === "minutes")) return v.toLocaleString("en-US");
  return v < 60 ? `${v} min` : `${Math.floor(v / 60)} h`;
}

/** What a quest asks for its next step (the last one once every step is redeemed), as the game words it; null when the data has no text. */
export function taskText(card: SeasonCard | UnknownCard, done: number): string | null {
  if (!("task" in card) || !card.task) return null;
  const target = card.steps[Math.min(done, card.steps.length - 1)].target;
  return card.task.replaceAll("{n}", valueText(card, target)).replaceAll("{s}", target === 1 ? "" : "s");
}

/** What the companion keeps per character name (`AppData.seasonMissions`): the game's counters (id → [value, steps redeemed,
 *  game time]) and the cards the player leaves out of "realistic" (`off`). */
export interface SeasonKept { atMs: number; counters: Record<string, [number, number, number]>; off: string[] }
export interface Sum { trophies: number; coins: number; ap: number }
/** A card now: its value, steps redeemed (`done`), the next step reached but not redeemed (`ready`), counted in "realistic". */
export interface CardState { card: SeasonCard | UnknownCard; value: number; done: number; ready: boolean; counted: boolean }

const ZERO = (): Sum => ({ trophies: 0, coins: 0, ap: 0 });
const add = (a: Sum, b: Sum) => { a.trophies += b.trophies; a.coins += b.coins; a.ap += b.ap; return a; };
const times = (a: Sum, n: number): Sum => ({ trophies: a.trophies * n, coins: a.coins * n, ap: a.ap * n });
const stepsSum = (steps: SeasonStep[]) => steps.reduce((a, s) => add(a, s), ZERO());
/** A whole card: its steps, with the sheet's exact coins / AP where the window's "K" rounding hides them. */
function wholeOf(card: SeasonCard, file: SeasonFile | null): Sum {
  const s = stepsSum(card.steps), exact = file?.exactTotals[card.id];
  return exact ? { trophies: s.trophies, coins: exact.coins, ap: exact.ap } : s;
}

/** Every card of the file (`fileFor`'s: the season running) and every counter it doesn't name, as the game last said.
 *  A weekly card whose counter is from before this week's reset (`weekStart`) counts 0. Nothing kept: nothing to show. */
export function cardStates(file: SeasonFile | null, kept: SeasonKept | undefined, weekStart: number, now: number): CardState[] {
  if (!kept) return [];
  const ids = [...new Set([...(file?.cards ?? []).map((c) => c.id), ...Object.keys(kept.counters).map(Number)])];
  const cards = cardsFor(file, ids, now, { name: file?.season ?? "", end: "9999-12-31" });
  return cards.map((card) => {
    const c = kept.counters[card.id];
    const fresh = c && !(card.cadence === "weekly" && c[2] < weekStart);
    const value = fresh ? c[0] : 0;
    const steps = "steps" in card ? card.steps : null;
    const done = fresh ? (steps ? Math.min(c[1], steps.length) : c[1]) : 0;
    const ready = !!steps && done < steps.length && value >= steps[done].target;
    return { card, value, done, ready, counted: !!steps && !kept.off.includes(String(card.id)) };
  });
}

/** Trophies, coins and AP: the whole season, what was redeemed and what is still possible, weekly and season apart and together.
 *  Weekly: whole = the weekly cards × the season's weeks; done = this week's redeemed steps (past weeks aren't known);
 *  left = this week's steps not redeemed + the weekly cards × the weeks after this one. Cards the file doesn't name stay out. */
export function seasonTotals(states: CardState[], file: SeasonFile | null, weeksTotal: number, weeksAfterThis: number) {
  const part = (cadence: Cadence, onlyCounted: boolean) => {
    const whole = ZERO(), done = ZERO(), left = ZERO(), perWeek = ZERO();
    for (const s of states) {
      if (!("steps" in s.card) || s.card.cadence !== cadence || (onlyCounted && !s.counted)) continue;
      add(done, stepsSum(s.card.steps.slice(0, s.done)));
      add(left, stepsSum(s.card.steps.slice(s.done)));
      add(cadence === "weekly" ? perWeek : whole, wholeOf(s.card, file));
    }
    if (cadence === "weekly") { add(whole, times(perWeek, weeksTotal)); add(left, times(perWeek, weeksAfterThis)); }
    return { whole, done, left };
  };
  const weekly = part("weekly", false), season = part("season", false);
  const all = {
    whole: add(add(ZERO(), weekly.whole), season.whole),
    done: add(add(ZERO(), weekly.done), season.done),
    left: add(add(ZERO(), weekly.left), season.left),
    leftCounted: add(add(ZERO(), part("weekly", true).left), part("season", true).left),
  };
  return { weekly, season, all };
}

/** Weekly periods of the season: the resets from its first day to its end, plus the first week when it doesn't start on a reset day. */
export function seasonWeeks(start: string, end: string, c: ResetConfig): number {
  const [y, m, d] = start.split("-").map(Number);
  const s = zonedToUtc(y, m - 1, d, 0, 0, c.timeZone), first = nextBoundary("weekly", s - 1, c);
  return weeksLeft(s - 1, c, end) + (first - s >= 864e5 ? 1 : 0);
}

/** Saved season missions, kept as far as they make sense: counters of card ids (and this week's trophies) with three numbers. */
export function cleanSeasonMissions(raw: any): Record<string, SeasonKept> {
  const out: Record<string, SeasonKept> = {};
  if (raw && typeof raw === "object") for (const [name, k] of Object.entries<any>(raw)) {
    if (!name.trim() || !k || typeof k !== "object") continue;
    const counters: SeasonKept["counters"] = {};
    for (const [id, c] of Object.entries<any>(k.counters ?? {})) {
      const n = Number(id);
      if ((isSeasonId(n) || n === TROPHY_COUNTER) && Array.isArray(c) && c.length === 3 && c.every((x) => Number.isFinite(x))) counters[id] = [c[0], c[1], c[2]];
    }
    out[name] = { atMs: Number.isFinite(k.atMs) ? k.atMs : 0, counters, off: Array.isArray(k.off) ? k.off.filter((x: unknown) => typeof x === "string") : [] };
  }
  return out;
}

/** Weekly resets still ahead before the season ends (season end at 00:00 in the reset time zone). */
export function weeksLeft(now: number, c: ResetConfig, end: string) {
  const [y, m, d] = end.split("-").map(Number);
  const endMs = zonedToUtc(y, m - 1, d, 0, 0, c.timeZone);
  let n = 0;
  for (let t = nextBoundary("weekly", now, c); t < endMs; t = nextBoundary("weekly", t, c)) n++;
  return n;
}
