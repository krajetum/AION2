// Season Oath Coin planner (replaces the aion2_season_coin sheet). Pure: tested with `npm test`.
import type { ResetConfig } from "../config.ts";
import { nextBoundary, zonedToUtc } from "./time.ts";
import type { SeasonProgress } from "./types.ts";

/** One-time mission with several steps. hardPvp = default of the "Hard PvP" column. */
export interface SeasonalMission { tab: string; name: string; steps: number; coins: number; ap: number; hardPvp?: boolean; note?: string }
/** Repeats every weekly reset. */
export interface WeeklyMission { tab: string; name: string; steps: number; coins: number; ap: number; note?: string }

// Source: in-game screenshots via the user's sheet (2026-10-20).
const NM = "Assumption: no level claimed yet";
export const SEASONAL: SeasonalMission[] = [
  { tab: "Abyss", name: "Street Fighter (50→500 kill)", steps: 5, coins: 16700, ap: 33600, hardPvp: true, note: "Steps 2–5 = heavy PvP" },
  { tab: "Abyss", name: "Artifact Assault", steps: 3, coins: 6300, ap: 12600 },
  { tab: "Abyss", name: "Coins to Make Me Shine", steps: 4, coins: 4910, ap: 9820, note: "Step 3 may already be claimable (934k AP)" },
  { tab: "Abyss", name: "Wandering Wraith of the Floating Island", steps: 3, coins: 4710, ap: 8400 },
  { tab: "Abyss", name: "No Time to Rest", steps: 3, coins: 4200, ap: 8400 },
  { tab: "Abyss", name: "Peering into the Abyss", steps: 3, coins: 2940, ap: 5280 },
  { tab: "Abyss", name: "All I Have Is Two Wings", steps: 2, coins: 1940, ap: 3600 },
  { tab: "Abyss", name: "Scars of Glory", steps: 2, coins: 1340, ap: 2400 },
  { tab: "Arena", name: "Piercing the Enemy's Heart", steps: 4, coins: 5500, ap: 9820 },
  { tab: "Arena", name: "Reaper of the Arena", steps: 3, coins: 4200, ap: 8400 },
  { tab: "Arena", name: "Missed by a Hair", steps: 3, coins: 2940, ap: 5280 },
  { tab: "Arena", name: "Gambler's Path", steps: 3, coins: 2100, ap: 4200 },
  { tab: "Arena", name: "I Don't Fear Death", steps: 1, coins: 420, ap: 760 },
  { tab: "Transcendence", name: "Deus Research Base Stage 1", steps: 3, coins: 1460, ap: 0 },
  { tab: "Transcendence", name: "Deus Research Base Stage 2", steps: 3, coins: 2510, ap: 0 },
  { tab: "Transcendence", name: "Deus Research Base Stage 3", steps: 3, coins: 4080, ap: 0 },
  { tab: "Transcendence", name: "Deus Research Base Stage 4", steps: 3, coins: 5660, ap: 0 },
  { tab: "Transcendence", name: "Shattered Arkanis Stage 1", steps: 3, coins: 1460, ap: 0 },
  { tab: "Transcendence", name: "Shattered Arkanis Stage 2", steps: 3, coins: 2510, ap: 0 },
  { tab: "Transcendence", name: "Shattered Arkanis Stage 3", steps: 3, coins: 4080, ap: 0 },
  { tab: "Transcendence", name: "Shattered Arkanis Stage 4", steps: 3, coins: 5660, ap: 0 },
  { tab: "Nightmare", name: "Gatekeeper Pinopi", steps: 11, coins: 7690, ap: 0, note: NM },
  { tab: "Nightmare", name: "Furious Feruk", steps: 11, coins: 7690, ap: 0, note: NM },
  { tab: "Nightmare", name: "Fafnir's Poison Blood", steps: 11, coins: 7690, ap: 0, note: NM },
  { tab: "Nightmare", name: "Wraith Giselle", steps: 11, coins: 7690, ap: 0, note: "To be confirmed in game" },
  { tab: "Nightmare", name: "Fortress Guardian Notun", steps: 11, coins: 10770, ap: 0, note: NM },
  { tab: "Nightmare", name: "Mutated Gerod", steps: 11, coins: 10770, ap: 0, note: NM },
  { tab: "Nightmare", name: "Zikel's Apparition", steps: 11, coins: 15150, ap: 0, note: NM },
  { tab: "Challenge", name: "Tower of Trials", steps: 8, coins: 12660, ap: 0, note: "Step 5 (1,720) from client data" },
  { tab: "Challenge", name: "Hand-to-Hand Combat", steps: 5, coins: 8390, ap: 10000, note: "Step 5 ≥3,600 (truncated)" },
  { tab: "Challenge", name: "Waltzing with Commanders", steps: 2, coins: 5600, ap: 40000, hardPvp: true },
  { tab: "Challenge", name: "Waltzing with Generals", steps: 3, coins: 5400, ap: 30000, hardPvp: true },
  { tab: "Challenge", name: "Waltzing with Officers", steps: 3, coins: 4230, ap: 15000, hardPvp: true },
  { tab: "Challenge", name: "Tribulation of Aponos", steps: 3, coins: 2940, ap: 0 },
  { tab: "Challenge", name: "Tribulation of Duduri and Dodori", steps: 3, coins: 2940, ap: 0 },
];

// The sheet's 4 PvP-only weekly missions (no coin values, "Included = No") are left out.
export const WEEKLY: WeeklyMission[] = [
  { tab: "Abyss", name: "Purify Reshanta", steps: 10, coins: 5780, ap: 10190 },
  { tab: "Abyss", name: "Bare Minimum Morality", steps: 3, coins: 1680, ap: 2520 },
  { tab: "Abyss", name: "Watcher Kaira", steps: 3, coins: 1340, ap: 2010 },
  { tab: "Abyss", name: "Argo, the Spirit King", steps: 2, coins: 620, ap: 930 },
  { tab: "Abyss", name: "Land Grabs", steps: 2, coins: 530, ap: 930 },
  { tab: "Abyss", name: "Guardian Lord Nahma", steps: 1, coins: 400, ap: 600, note: "+1 item" },
  { tab: "Abyss", name: "Hometown of My Heart", steps: 1, coins: 300, ap: 450, note: "+1 item" },
  { tab: "Abyss", name: "Dominator of Lower Abyss", steps: 1, coins: 270, ap: 480 },
  { tab: "Abyss", name: "Down to the Last One", steps: 1, coins: 260, ap: 450 },
  { tab: "Arena", name: "Me, Beyond Myself", steps: 3, coins: 2140, ap: 3780 },
  { tab: "Arena", name: "Steady Efforts", steps: 3, coins: 1080, ap: 1890 },
  { tab: "Transcendence", name: "Way of the Transcended", steps: 3, coins: 5700, ap: 0, note: "+4 Sync Stones (Unique) per step since 2026-11-25" },
  { tab: "Transcendence", name: "Transforms Upon Death", steps: 2, coins: 1640, ap: 0 },
  { tab: "Transcendence", name: "Transcendence Speed Run", steps: 2, coins: 1640, ap: 0, note: "+Enhance Stone" },
  { tab: "Transcendence", name: "Toward Greater Power", steps: 2, coins: 1300, ap: 0 },
  { tab: "Transcendence", name: "Time to Go Home", steps: 1, coins: 1020, ap: 0, note: "+1 item" },
  { tab: "Nightmare", name: "Friends With a Story", steps: 2, coins: 1240, ap: 0 },
  { tab: "Nightmare", name: "Eternal Rest", steps: 1, coins: 720, ap: 0 },
  { tab: "Nightmare", name: "Collecting Dream Shards", steps: 2, coins: 480, ap: 0 },
  { tab: "Nightmare", name: "Nightmare Buster", steps: 1, coins: 420, ap: 0 },
  { tab: "Nightmare", name: "3 Minutes of Nightmare", steps: 1, coins: 200, ap: 0 },
  { tab: "Challenge", name: "Hatched Bird", steps: 3, coins: 1260, ap: 0 },
  { tab: "Challenge", name: "Daeva of Enduring Deeds", steps: 3, coins: 820, ap: 6000 },
  { tab: "Challenge", name: "Daeva of Glorious Deeds", steps: 3, coins: 820, ap: 6000 },
  { tab: "Challenge", name: "Daeva of Extraordinary Deeds", steps: 3, coins: 820, ap: 6000 },
  { tab: "Challenge", name: "Daeva's Book", steps: 3, coins: 820, ap: 6000 },
];

// ── Season missions as the game counts them (src/assets/season-missions.json, one file per season) ─────────────
export const SEASON_TABS = ["Abyss", "Arena", "Transcendence", "Nightmare", "Challenge"] as const;
export type SeasonTab = (typeof SEASON_TABS)[number];
export type Cadence = "weekly" | "season";
export interface SeasonStep { target: number; trophies: number; coins: number; ap: number }
/** `unit: "minutes"`: the game counts minutes, the window shows hours. `confirmed: false` = id placed by window order. */
export interface SeasonCard { id: number; tab: SeasonTab; cadence: Cadence; name: string; unit?: "minutes"; confirmed: boolean; steps: SeasonStep[] }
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
      ...(c.unit === "minutes" ? { unit: "minutes" as const } : {}), steps: steps as SeasonStep[],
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

export const emptySeason = (): SeasonProgress => ({ coins: 0, thisWeek: 0, claimed: {}, hardPvp: {}, excluded: {} });
export const isHardPvp = (m: SeasonalMission, s: SeasonProgress) => s.hardPvp[m.name] ?? !!m.hardPvp;
export const isIncluded = (m: WeeklyMission, s: SeasonProgress) => !s.excluded[m.name];
/** Mission counted in the realistic projection: everything except the hard PvP ones (the "Counted" switch). */
export const isCounted = (m: SeasonalMission, s: SeasonProgress) => !isHardPvp(m, s);

/** Coins of `done` of `steps` steps. The coins of each step are not in the sheet, only the mission total:
 *  all steps = the total (exact), none = 0, in between = the steps' share of the total (an estimate). */
export function stepCoins(total: number, steps: number, done: number): { coins: number; exact: boolean } {
  const d = Math.max(0, Math.min(steps, done));
  if (d === 0) return { coins: 0, exact: true };
  if (d === steps) return { coins: total, exact: true };
  return { coins: Math.round(total * d / steps / 10) * 10, exact: false };
}

/** Steps done on a seasonal mission (0 when never ticked). */
export const stepsOf = (m: SeasonalMission, s: SeasonProgress) => s.steps?.[m.name] ?? 0;

/** Coins claimed on a seasonal mission: from the ticked steps; a typed amount (older saves) wins over an estimate. */
export function claimedOf(m: SeasonalMission, s: SeasonProgress): { coins: number; exact: boolean } {
  const done = stepsOf(m, s), typed = s.claimed[m.name];
  if (done >= m.steps) return { coins: m.coins, exact: true };
  if (typed !== undefined && typed > 0) return { coins: typed, exact: true };
  return stepCoins(m.coins, m.steps, done);
}
export const remainingOf = (m: SeasonalMission, s: SeasonProgress) => m.coins - claimedOf(m, s).coins;

/** Steps done this week on a weekly mission: 0 once the week (`boundary` = last weekly reset) has changed. */
export const weekStepsOf = (m: WeeklyMission, s: SeasonProgress, boundary: number) =>
  s.weekOf === boundary ? s.weekSteps?.[m.name] ?? 0 : 0;

/** What is still to claim this week, mission by mission (counted weekly missions not finished). */
export function weekLeft(s: SeasonProgress, boundary: number) {
  const list = WEEKLY.filter((m) => isIncluded(m, s)).map((m) => {
    const done = weekStepsOf(m, s, boundary), got = stepCoins(m.coins, m.steps, done);
    return { m, done, left: m.coins - got.coins, exact: got.exact };
  }).filter((x) => x.left > 0);
  return { list, coins: list.reduce((a, x) => a + x.left, 0), exact: list.every((x) => x.exact) };
}

/** Weekly resets still ahead before the season ends (season end at 00:00 in the reset time zone). */
export function weeksLeft(now: number, c: ResetConfig, end: string) {
  const [y, m, d] = end.split("-").map(Number);
  const endMs = zonedToUtc(y, m - 1, d, 0, 0, c.timeZone);
  let n = 0;
  for (let t = nextBoundary("weekly", now, c); t < endMs; t = nextBoundary("weekly", t, c)) n++;
  return n;
}

/** Same math as the sheet's Summary tab. With `weekBoundary` (the last weekly reset) "still to claim this week"
 *  comes from the weekly steps ticked; without it, from the typed `thisWeek` (older saves, the sheet). */
export function seasonSummary(s: SeasonProgress, weeks: number, weekBoundary?: number) {
  const weekly = WEEKLY.filter((m) => isIncluded(m, s));
  const weeklyCoins = weekly.reduce((a, m) => a + m.coins, 0);
  const weeklyAp = weekly.reduce((a, m) => a + m.ap, 0);
  const seasonalRemaining = SEASONAL.reduce((a, m) => a + remainingOf(m, s), 0);
  const hardPvpRemaining = SEASONAL.filter((m) => isHardPvp(m, s)).reduce((a, m) => a + remainingOf(m, s), 0);
  const futureWeekly = weeks * weeklyCoins;
  const thisWeek = weekBoundary === undefined ? s.thisWeek : weekLeft(s, weekBoundary).coins;
  const totalObtainable = futureWeekly + seasonalRemaining + thisWeek;
  const realistic = totalObtainable - hardPvpRemaining;
  const tabs = [...new Set(SEASONAL.map((m) => m.tab))].map((tab) => {
    const list = SEASONAL.filter((m) => m.tab === tab);
    return {
      tab,
      weekly: weekly.filter((m) => m.tab === tab).reduce((a, m) => a + m.coins, 0),
      total: list.reduce((a, m) => a + m.coins, 0),
      remaining: list.reduce((a, m) => a + remainingOf(m, s), 0),
    };
  });
  return {
    weeks, thisWeek, weeklyCoins, weeklyAp, futureWeekly, seasonalRemaining, totalObtainable, hardPvpRemaining, realistic,
    maxAtEnd: s.coins + totalObtainable, realisticEnd: s.coins + realistic, tabs,
  };
}
