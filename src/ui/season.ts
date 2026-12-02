// The Season page's data for a character: the bundled Season 1 file, the counters kept for the character's name and, in the
// browser preview, the demo meter's (labelled, never saved). Shared by the Season page, Home and the sidebar's badge.
import json from "../assets/season-missions.json";
import { RESET_CONFIG as C, SEASON } from "../config.ts";
import type { MeterUpdate } from "../domain/meter.ts";
import { cardStates, fileFor, loadSeason, seasonTotals, seasonWeeks, weeksLeft, type SeasonKept } from "../domain/season.ts";
import { lastBoundary } from "../domain/time.ts";
import type { AppData } from "../domain/types.ts";

export const SEASON_FILE = loadSeason(json);

/** The kept counters of `name` (any case), else the demo meter's when previewing. */
export function keptFor(data: AppData, name: string | undefined, meter: MeterUpdate | undefined): { kept?: SeasonKept; demo: boolean } {
  const s = meter?.demo ? meter.missions?.season : null;
  if (s) return { demo: true, kept: { atMs: s.atMs, counters: Object.fromEntries(s.counters.map((c) => [c.id, [c.value, c.steps, c.ms]])), off: [] } };
  const key = name && Object.keys(data.seasonMissions).find((k) => k.trim().toLowerCase() === name.trim().toLowerCase());
  return { demo: false, kept: key ? data.seasonMissions[key] : undefined };
}

/** Cards and totals now. */
export function seasonView(kept: SeasonKept | undefined, now: number) {
  const file = fileFor(SEASON_FILE, now, SEASON);
  const states = cardStates(file, kept, lastBoundary("weekly", now, C), now);
  const weeksAfter = weeksLeft(now, C, SEASON.end);
  const weeksTotal = seasonWeeks(SEASON.start, SEASON.end, C);
  return { file, states, totals: seasonTotals(states, file, weeksTotal, weeksAfter), weeksAfter, weeksTotal };
}
