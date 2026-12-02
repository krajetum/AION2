// Season missions use cases: the game's counters kept per character name (auto-missions part 2).
import type { AppData } from "../domain/types.ts";
import type { MeterSeason } from "../domain/missions.ts";
import type { SeasonKept } from "../domain/season.ts";

/** The character's kept counters: the save's entry for its name in any case (as the page reads it), else a new one. */
function keptOf(data: AppData, name: string): SeasonKept {
  const key = Object.keys(data.seasonMissions).find((k) => k.trim().toLowerCase() === name.trim().toLowerCase()) ?? name;
  return (data.seasonMissions[key] ??= { atMs: 0, counters: {}, off: [] });
}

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
