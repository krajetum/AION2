// Training Dummy runs (Combat › Training Dummy, `training-dummy-and-meter-stats.plan.md`): the meter measures a run
// (src-tauri/meter/src/dummy_run.rs: your hits on any dummy, cut at the limit's ms or at the goal's hit); here a finished
// run becomes a record in the DPS Log's shape (one row: you) with its name, group, goal and notes, kept in
// dummy-runs.json (infra/dummy.ts), never in the save file or the export. Pure.
import { packFight, unpackFight, type FightRecord } from "./fights.ts";
import { hitRates, type DummyRunLive, type PlayerRow } from "./meter.ts";

export type Goal = { kind: "time"; limitMs: number | null } | { kind: "damage"; damage: number };

export interface DummyRun extends FightRecord {
  name: string;
  group: string; // the group's id = String(its start, the app's clock)
  goal: "time" | "damage";
  limitMs: number | null; // a Time run's limit (null = none)
  damageGoal: number | null; // a Damage run's goal
  notes: string;
  seriesKind?: "skills"; // `series` = skill name → seconds (the skill chart's lines); absent = older runs: one line, your total
  shards?: { name: string; used: number }[]; // Power Shards used by type (the meter, from the bag); absent = not known (older runs)
  shardHits?: number; // your direct hits the game flagged with a shard
}

export { OTHER } from "./timeline.ts";

/** What the app knows about a run besides the meter's numbers. */
export interface RunMeta {
  name: string; group: string; goal: Goal;
  char: string; job: string; gearScore: number | null; combatPower: number | null; mapId: number | null;
}

/** A run armed by the page (`ui.dummyPlan`): the app's id (its clock when it armed), name, group, goal. */
export interface DummyPlan { id: number; name: string; group: string; goal: Goal; nextGoal?: Goal } // nextGoal = set after this run started: the next arm's

/** Two goals equal (numbers the app computed: an exact match is fine). */
export function sameGoal(a: Goal, b: Goal): boolean {
  return a.kind === "time" ? b.kind === "time" && a.limitMs === b.limitMs : b.kind === "damage" && a.damage === b.damage;
}

/** The armed plan with the goal the setup now shows, when it differs and the run hasn't started; else null (nothing to send). */
export function goalChange(plan: DummyPlan | null, goal: Goal | null, liveState: DummyRunLive["state"] | undefined): DummyPlan | null {
  if (!plan || !goal || (liveState && liveState !== "armed") || sameGoal(plan.goal, goal)) return null;
  return { ...plan, goal };
}

/** The time limits offered (None … 5:00); Custom = `parseClock`. */
export const TIME_LIMITS = [null, 30_000, 60_000, 120_000, 180_000, 300_000] as const;

/** "1:30" → 90 000 ms, "90" → 90 000; zero or anything else → null. */
export function parseClock(s: string): number | null {
  const m = /^\s*(?:(\d{1,3}):([0-5]\d)|(\d{1,5}))\s*$/.exec(s);
  if (!m) return null;
  const secs = m[3] != null ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
  return secs > 0 ? secs * 1000 : null;
}

/** A damage goal as typed: "41,222,626", "500k", "41.2M"; zero or anything else → null. */
export function parseAmount(s: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*([kKmM]?)\s*$/.exec(s.replace(/,/g, ""));
  if (!m) return null;
  const n = Math.round(Number(m[1]) * (m[2].toLowerCase() === "m" ? 1e6 : m[2].toLowerCase() === "k" ? 1e3 : 1));
  return n > 0 ? n : null;
}

/** A finished run as a record: one row (you), the DPS Log's fields, no boss HP. */
export function runFrom(live: DummyRunLive, meta: RunMeta): DummyRun {
  const ms = Math.max(1, live.elapsedMs), secs = ms / 1000;
  const me: PlayerRow = {
    id: 0, name: meta.char, job: meta.job, dps: live.damage / secs, damage: live.damage, share: 100, hps: 0, heal: 0,
    combatPower: meta.combatPower ?? 0, gearScore: meta.gearScore ?? 0, isYou: true, inParty: true, isOthers: false,
    damageTaken: 0, hitsTaken: 0, hits: live.hits, critRate: live.q?.direct ? live.crit / live.q.direct : 0,
    ...(live.q ? { q: live.q } : {}), buffs: live.buffs, skills: live.skills, healSkills: [],
  };
  return {
    id: String(live.id), endMs: live.startMs + live.elapsedMs, battleTimeMs: ms, boss: live.target || "Training dummy",
    maxHp: 0, killed: false, mapId: meta.mapId, char: meta.char, gearScore: meta.gearScore, combatPower: meta.combatPower,
    rows: [me], timeline: live.perSecond,
    ...(live.shards ? { shards: live.shards, shardHits: live.shardHits ?? 0 } : {}),
    ...(live.skillSeries?.length ? { series: Object.fromEntries(live.skillSeries.map((s) => [s.name, s.values])), seriesKind: "skills" as const }
      : { series: { [meta.char || "You"]: live.perSecond } }),
    name: meta.name, group: meta.group, goal: meta.goal.kind,
    limitMs: meta.goal.kind === "time" ? meta.goal.limitMs : null, damageGoal: meta.goal.kind === "damage" ? meta.goal.damage : null, notes: "",
  };
}

/** The list with the run added once it ended (done or stopped) and isn't saved yet; else null (nothing to save). */
export function takeRun(runs: DummyRun[], live: DummyRunLive, meta: RunMeta): DummyRun[] | null {
  if (live.state !== "done" && live.state !== "stopped") return null;
  const id = String(live.id);
  return runs.some((r) => r.id === id) ? null : [...runs, runFrom(live, meta)];
}

/** "New group": a group's id is its start on the app's clock. */
export const startGroup = (now: number) => String(now);

/** "Run N": past the group's run count and any "Run N" it already has (after a deletion), so names don't repeat. */
export function nextName(runs: DummyRun[], group: string): string {
  const mine = runs.filter((r) => r.group === group);
  const top = Math.max(mine.length, ...mine.map((r) => Number(/^Run (\d+)$/.exec(r.name)?.[1] ?? 0)));
  return `Run ${top + 1}`;
}

/** The goal the run after `plan` is armed with: a change the meter refused (this run had started), else the same. */
export const goalAfter = (plan: DummyPlan): Goal => plan.nextGoal ?? plan.goal;

/** After a run is taken: with auto-start on, the next run's id, group (kept, else a new one) and name; off, null. */
export function nextArm(s: { auto: boolean; group: string | null; now: number; runs: DummyRun[] }): { id: number; group: string; name: string } | null {
  if (!s.auto) return null;
  const group = s.group ?? startGroup(s.now);
  return { id: s.now, group, name: nextName(s.runs, group) };
}

/** The runs by group, the newest group first, each group's runs in the order run. */
export function groupsOf(runs: DummyRun[]): { id: string; startMs: number; runs: DummyRun[] }[] {
  const by = new Map<string, DummyRun[]>();
  for (const r of runs) by.set(r.group, [...(by.get(r.group) ?? []), r]);
  return [...by.entries()]
    .map(([id, list]) => ({ id, startMs: Number(id) || 0, runs: [...list].sort((a, b) => a.endMs - a.battleTimeMs - (b.endMs - b.battleTimeMs)) }))
    .sort((a, b) => b.startMs - a.startMs);
}

/** One line of two runs compared: a and b, a − b, and which one is better (null = equal or not comparable). */
export interface SummaryRow { key: string; label: string; a: number | null; b: number | null; diff: number | null; better: "a" | "b" | null; lowerBetter?: boolean; pct?: boolean }

const yourRow = (r: DummyRun) => r.rows.find((x) => x.isYou) ?? r.rows[0];
const castsPerMin = (r: DummyRun) => {
  const me = yourRow(r);
  return me ? me.skills.reduce((a, s) => a + (s.dot ? 0 : (s.casts ?? 0)), 0) / Math.max(1 / 60, r.battleTimeMs / 60_000) : null;
};

/** The share of your direct hits flagged with a Power Shard; null = not known. */
const shardShare = (r: DummyRun) => (r.shards && yourRow(r)?.q?.direct ? (r.shardHits ?? 0) / yourRow(r)!.q!.direct : null);

/** Two runs' key numbers side by side (the Compare table); the duration is better lower only on damage goals. */

export function summary(a: DummyRun, b: DummyRun): SummaryRow[] {
  const ra = hitRates(yourRow(a)?.q), rb = hitRates(yourRow(b)?.q);
  const line = (key: string, label: string, va: number | null | undefined, vb: number | null | undefined, o: { lowerBetter?: boolean; pct?: boolean } = {}): SummaryRow => {
    const x = va ?? null, y = vb ?? null;
    const diff = x != null && y != null ? x - y : null;
    const better = !diff ? null : (diff > 0) !== !!o.lowerBetter ? "a" : "b";
    return { key, label, a: x, b: y, diff, better, ...o };
  };
  const damageGoal = a.goal === "damage" && b.goal === "damage";
  return [
    line("dps", "DPS", yourRow(a)?.dps, yourRow(b)?.dps),
    line("damage", "Damage", yourRow(a)?.damage, yourRow(b)?.damage),
    damageGoal ? line("duration", "Duration", a.battleTimeMs, b.battleTimeMs, { lowerBetter: true })
      : { ...line("duration", "Duration", a.battleTimeMs, b.battleTimeMs), better: null },
    line("crit", "Crit", yourRow(a)?.critRate, yourRow(b)?.critRate, { pct: true }),
    line("perfect", "Perfect", ra?.perfect, rb?.perfect, { pct: true }),
    line("double", "Double hit", ra?.double, rb?.double, { pct: true }),
    line("multi", "Multi-hit", ra?.multi, rb?.multi, { pct: true }),
    line("back", "Back", ra?.back, rb?.back, { pct: true }),
    line("front", "Front", ra?.front, rb?.front, { pct: true }),
    line("casts", "Casts/min", castsPerMin(a), castsPerMin(b)),
    { ...line("shardHits", "Hits with a shard", shardShare(a), shardShare(b), { pct: true }), better: null },
  ];
}

/** "Power Shard ×3, Abyssal Power Shard ×2" (also the live run's line). */
export const shardList = (shards: { name: string; used: number }[]) => shards.map((s) => `${s.name} ×${s.used}`).join(", ");

/** A run's Power Shards in a line: "Superior Power Shard ×10 · 12 of 15 hits", "No shard used", null = not known (the
 *  meter sent none: older runs). The hits are the ones the game flagged; no damage share: the game sends none. */
export function shardText(r: DummyRun): string | null {
  if (!r.shards) return null;
  if (!r.shards.length) return "No shard used";
  const direct = yourRow(r)?.q?.direct;
  return `${shardList(r.shards)}${direct ? ` · ${r.shardHits ?? 0} of ${direct} hits` : ""}`;
}

/** dummy-runs.json's format. */
export const RUNS_FORMAT = 1;
export const packRuns = (runs: DummyRun[]) => ({ format: RUNS_FORMAT, runs: runs.map(packFight) });

const isRun = (x: any): x is DummyRun => !!x && typeof x === "object" && typeof x.id === "string" && typeof x.name === "string"
  && typeof x.group === "string" && Array.isArray(x.rows) && typeof x.battleTimeMs === "number" && typeof x.endMs === "number";

/** The file's runs, unpacked; anything malformed left out. */
export function unpackRuns(x: any): DummyRun[] {
  if (!x || x.format !== RUNS_FORMAT || !Array.isArray(x.runs)) return [];
  return x.runs.filter(isRun).map((r: DummyRun) => ({
    ...(unpackFight(r) as DummyRun), notes: typeof r.notes === "string" ? r.notes : "",
    goal: r.goal === "damage" ? "damage" : "time", limitMs: r.limitMs ?? null, damageGoal: r.damageGoal ?? null,
  }));
}
