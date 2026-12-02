// Season Oath Coin use cases (per character).
import { emptySeason, SEASONAL, WEEKLY } from "../domain/season.ts";
import type { AppData } from "../domain/types.ts";

export const seasonOf = (data: AppData, charId: string) => (data.season[charId] ??= emptySeason());

const coins = (v: string) => Math.max(0, Math.round(+v) || 0);

export function setCoins(data: AppData, charId: string, v: string) { seasonOf(data, charId).coins = coins(v); }
export function setThisWeek(data: AppData, charId: string, v: string) { seasonOf(data, charId).thisWeek = coins(v); }

/** Coins claimed on SEASONAL[i]; 0 removes the entry. */
export function setClaimed(data: AppData, charId: string, i: number, v: string) {
  const s = seasonOf(data, charId), m = SEASONAL[i], c = coins(v);
  if (c) s.claimed[m.name] = c; else delete s.claimed[m.name];
}

/** Hard PvP flag of SEASONAL[i]; stored only when it differs from the mission's default. */
export function setHardPvp(data: AppData, charId: string, i: number, on: boolean) {
  const s = seasonOf(data, charId), m = SEASONAL[i];
  if (on === !!m.hardPvp) delete s.hardPvp[m.name]; else s.hardPvp[m.name] = on;
}

/** Steps done on SEASONAL[i] (clamped; all steps = fully claimed). Replaces a typed claimed amount. */
export function setSteps(data: AppData, charId: string, i: number, done: number) {
  const s = seasonOf(data, charId), m = SEASONAL[i], d = Math.max(0, Math.min(m.steps, Math.round(done) || 0));
  s.steps ??= {};
  if (d) s.steps[m.name] = d; else delete s.steps[m.name];
  delete s.claimed[m.name];
}

/** Steps done this week on WEEKLY[i]; a new week (`boundary` = last weekly reset) starts from nothing. */
export function setWeekSteps(data: AppData, charId: string, i: number, done: number, boundary: number) {
  const s = seasonOf(data, charId), m = WEEKLY[i], d = Math.max(0, Math.min(m.steps, Math.round(done) || 0));
  if (s.weekOf !== boundary) { s.weekSteps = {}; s.weekOf = boundary; }
  s.weekSteps ??= {};
  if (d) s.weekSteps[m.name] = d; else delete s.weekSteps[m.name];
}

/** Counted in the realistic projection = not hard PvP. */
export const setCounted = (data: AppData, charId: string, i: number, on: boolean) => setHardPvp(data, charId, i, !on);

/** Whether WEEKLY[i] counts in the projection. */
export function setIncluded(data: AppData, charId: string, i: number, on: boolean) {
  const s = seasonOf(data, charId), m = WEEKLY[i];
  if (on) delete s.excluded[m.name]; else s.excluded[m.name] = true;
}

// ── Season missions from the game (auto-missions part 2) ──────────────────────────────────────────────
import type { MeterSeason } from "../domain/missions.ts";
import type { SeasonKept } from "../domain/season.ts";

const keptOf = (data: AppData, name: string): SeasonKept => (data.seasonMissions[name] ??= { atMs: 0, counters: {}, off: [] });

/** The game's season counters into the save, under the app's character `name` (the meter's owner in any case); another
 *  character's or an unowned table is left. True when something changed (then `atMs` = now). Never called on the demo meter. */
export function takeSeasonMissions(data: AppData, m: MeterSeason | null | undefined, name: string, now: number): boolean {
  if (!m || !m.owner || m.owner.trim().toLowerCase() !== name.trim().toLowerCase()) return false;
  const k = keptOf(data, name);
  let changed = false;
  for (const c of m.counters) {
    const was = k.counters[c.id];
    // The game's own stamp, resent as it was (no local clock in it): equal = the same counter.
    if (was && was[0] === c.value && was[1] === c.steps && was[2] === c.ms) continue;
    k.counters[c.id] = [c.value, c.steps, c.ms];
    changed = true;
  }
  if (changed) k.atMs = now;
  return changed;
}

/** A card counted in "realistic" or not (the Counted switch). */
export function setCardCounted(data: AppData, name: string, id: number, on: boolean) {
  const k = keptOf(data, name), key = String(id);
  k.off = on ? k.off.filter((x) => x !== key) : k.off.includes(key) ? k.off : [...k.off, key];
}
