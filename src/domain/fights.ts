// The Fight Log: boss fights kept after the meter resets them, personal bests per boss, and two runs side by side.
// Pure; the fights live in their own file (src/infra/fights.ts), not in the save file.
import { clock, displayName, hitRates, hpLeft, short, type Fight, type PlayerRow, type Profile, type SkillRow } from "./meter.ts";

/** A boss fight shorter than this is not kept (a pull reset, a stray hit). */
export const MIN_FIGHT_MS = 10_000;
/** Targets the DPS page keeps (any target, this session only). */
export const MAX_RECENT = 10;
/** Fights kept, newest first; personal bests are kept past it. */
export const MAX_FIGHTS = 500;

export interface FightRecord {
  id: string;
  endMs: number;
  battleTimeMs: number;
  boss: string;
  maxHp: number;
  killed: boolean;
  hpLeft?: number; // the boss's HP left at the end, 0..1 (fights from before it: none)
  mapId: number | null;
  char: string; // who you played, as the game said ("" when not known)
  gearScore: number | null;
  combatPower: number | null;
  rows: PlayerRow[]; // as the meter had them at the end: skills for you (and the rows open on the DPS page)
  // ponytail: one number per second, ~1 KB a 3 min fight in fights.json; 2 s buckets if the file grows too big.
  timeline?: number[]; // your damage in each second (src/domain/timeline.ts); fights from before it: none
  // ponytail: up to 10 rows x seconds (~10 KB a 2 min fight); keep them on the latest fights only if fights.json grows too big.
  series?: Record<string, number[]>; // the biggest rows' damage in each second, by shown name (timeline.ts trackSeries); older fights: none
  hp?: number[]; // the boss's HP left in each second, 0..100
}

/** The fight the meter had (`prev`, any target) is over in `next`: its time went back (idle reset, Reset button) or its target changed. */
export function targetEnded(prev: Fight | undefined, next: Fight): prev is Fight {
  if (!prev?.target || prev.battleTimeMs <= 0) return false;
  return next.battleTimeMs < prev.battleTimeMs || next.target?.name !== prev.target.name;
}

/** The same for a boss fight the Fight Log keeps (at least MIN_FIGHT_MS). */
export const fightEnded = (prev: Fight | undefined, next: Fight): prev is Fight =>
  !!prev?.target?.isBoss && prev.battleTimeMs >= MIN_FIGHT_MS && targetEnded(prev, next);

/** A target the DPS page keeps: the meter's fight as it was at the end. */
export interface RecentFight { endMs: number; fight: Fight }
/** A finished target into the DPS page's recent list: newest first, MAX_RECENT at most. */
export const addRecent = (list: RecentFight[], r: RecentFight) => [r, ...list].slice(0, MAX_RECENT);

export function toRecord(f: Fight, profile: Profile | null | undefined, mapId: number | null, now: number): FightRecord {
  const t = f.target!;
  return {
    id: `${now}:${t.name}`, endMs: now, battleTimeMs: f.battleTimeMs, boss: t.name || "Unknown boss", maxHp: t.maxHp,
    killed: hpLeft(t) === 0, hpLeft: hpLeft(t), mapId, char: profile?.name ?? "", gearScore: profile?.gearScore ?? null,
    combatPower: profile?.combatPower ?? null, rows: f.rows,
  };
}

/** fights.json's format: 2 = packed by `packFight` (none = as kept in memory, before it). */
export const FIGHTS_FORMAT = 2;
/** Packed series count thousands of damage: a chart can't tell 30 729 841 from 30 730 000. */
const SERIES_UNIT = 1000;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const packSkill = (s: SkillRow): SkillRow => ({ ...s, share: r3(s.share), critRate: r3(s.critRate) });

/**
 * A fight as fights.json keeps it (~60% smaller with the compact store): rows without `dps` / `hps` (damage or heal
 * over the fight's time, exactly), shares and rates to 3 decimals, series in SERIES_UNIT. `unpackFight` undoes it.
 */
export function packFight(r: FightRecord): unknown {
  const rows = r.rows.map(({ dps: _d, hps: _h, ...x }) => ({
    ...x, share: r3(x.share), ...(x.critRate != null ? { critRate: r3(x.critRate) } : {}),
    skills: x.skills.map(packSkill), healSkills: x.healSkills.map(packSkill),
  }));
  const series = r.series && Object.fromEntries(Object.entries(r.series).map(([k, v]) => [k, v.map((n) => Math.round(n / SERIES_UNIT))]));
  return { ...r, rows, ...(r.timeline ? { timeline: r.timeline.map(Math.round) } : {}), ...(series ? { series } : {}) };
}

const texts = new WeakMap<FightRecord, string>();
/** A fight's JSON for fights.json, made once per fight: a logged fight never changes (a save wrote all ~580 again). */
export function savedText(r: FightRecord): string {
  let text = texts.get(r);
  if (text === undefined) texts.set(r, (text = JSON.stringify(packFight(r))));
  return text;
}

export function unpackFight(x: FightRecord): FightRecord {
  const secs = Math.max(1, x.battleTimeMs / 1000);
  const series = x.series && Object.fromEntries(Object.entries(x.series).map(([k, v]) => [k, v.map((n) => n * SERIES_UNIT)]));
  return { ...x, rows: x.rows.map((r) => ({ ...r, dps: r.damage / secs, hps: r.heal / secs })), ...(series ? { series } : {}) };
}

export const you = (r: FightRecord) => r.rows.find((x) => x.isYou);
/** Your DPS in a fight, 0 when you are not in it. */
export const yourDps = (r: FightRecord) => you(r)?.dps ?? 0;

export interface Best { fights: number; kills: number; dps?: FightRecord; fastest?: FightRecord }

/** Per boss: your best DPS and your fastest kill. */
export function personalBests(log: FightRecord[]): Record<string, Best> {
  const out: Record<string, Best> = {};
  for (const f of log) {
    const b = (out[f.boss] ??= { fights: 0, kills: 0 });
    b.fights++;
    if (yourDps(f) > 0 && (!b.dps || yourDps(f) > yourDps(b.dps))) b.dps = f;
    if (f.killed) { b.kills++; if (!b.fastest || f.battleTimeMs < b.fastest.battleTimeMs) b.fastest = f; }
  }
  return out;
}

/** A new fight into the log: newest first, the oldest dropped past MAX_FIGHTS unless it is a personal best. */
export function addFight(log: FightRecord[], r: FightRecord): FightRecord[] {
  const all = [r, ...log];
  if (all.length <= MAX_FIGHTS) return all;
  const best = new Set(Object.values(personalBests(all)).flatMap((b) => [b.dps?.id, b.fastest?.id]));
  return all.filter((f, i) => i < MAX_FIGHTS || best.has(f.id));
}

export interface SkillDiff { name: string; icon: string | null; dot: boolean; a?: SkillRow; b?: SkillRow; dpsA: number; dpsB: number }

/** Your skills in two fights, matched by name, by damage per second (the runs differ in length), biggest first. */
export function compareSkills(a: FightRecord, b: FightRecord): SkillDiff[] {
  const per = (s: SkillRow | undefined, f: FightRecord) => (s ? s.damage / Math.max(1, f.battleTimeMs / 1000) : 0);
  const sa = you(a)?.skills ?? [], sb = you(b)?.skills ?? [];
  const names = [...new Set([...sa, ...sb].map((s) => s.name))];
  return names.map((name) => {
    const x = sa.find((s) => s.name === name), y = sb.find((s) => s.name === name);
    const s = (x ?? y)!;
    return { name, icon: s.icon, dot: s.dot, a: x, b: y, dpsA: per(x, a), dpsB: per(y, b) };
  }).sort((p, q) => Math.max(q.dpsA, q.dpsB) - Math.max(p.dpsA, p.dpsB));
}

/** A per-skill rate the Compare tables show. */
export type RateKey = "crit" | "perfect" | "double" | "multi";
/** One rate of a skill in both runs (0..1; null = no data on that side: skill missing, DoT, older record) and the higher side. */
export interface RatePair { a: number | null; b: number | null; better: "a" | "b" | null }

/** A skill's rate in both runs, computed as the single run's view does (crit = the row's rate, the rest = `hitRates`). */
export function rateDiff(d: SkillDiff, key: RateKey): RatePair {
  const rate = (s: SkillRow | undefined): number | null => {
    if (!s || s.dot) return null;
    return key === "crit" ? s.critRate : hitRates(s.q)?.[key] ?? null;
  };
  const a = rate(d.a), b = rate(d.b);
  const pa = a === null ? 0 : Math.round(a * 100), pb = b === null ? 0 : Math.round(b * 100); // as the cells show them
  return { a, b, better: a === null || b === null || pa === pb ? null : pb > pa ? "b" : "a" };
}

/** A fight as plain text, to paste in a chat. */
export function fightText(r: FightRecord): string {
  const head = `${r.boss} · ${clock(r.battleTimeMs)}${r.killed ? " · killed" : ""} · ${new Date(r.endMs).toLocaleString()}`;
  const rows = [...r.rows].sort((p, q) => q.damage - p.damage)
    .map((p, i) => `${i + 1}. ${displayName(p)}${p.job ? ` (${p.job})` : ""}  ${short(p.dps)}/s  ${p.share.toFixed(1)}%`);
  return [head, ...rows].join("\n");
}

/** What a new fight beats on its boss, against the log before it: your best DPS, your fastest kill.
 *  Nothing for the first fight on a boss (no best to beat yet). */
export function newBests(log: FightRecord[], r: FightRecord): ("dps" | "fastest")[] {
  const b = personalBests(log)[r.boss];
  if (!b) return [];
  return [
    ...(b.dps && yourDps(r) > yourDps(b.dps) ? ["dps" as const] : []),
    ...(r.killed && b.fastest && r.battleTimeMs < b.fastest.battleTimeMs ? ["fastest" as const] : []),
  ];
}
