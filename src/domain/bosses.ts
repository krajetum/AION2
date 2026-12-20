// Field-boss respawn timers from the maps the player opened in game (the meter's "bosses"). Pure.
import { dueLeads } from "./alerts.ts";
import type { BossTimer } from "./meter.ts";
import { isMapKey, mapOf, type MapKey } from "./map.ts";
import type { BossAlert } from "./types.ts";

/** The saved timers with the maps read since: a map read again replaces its bosses.
 *  undefined when nothing is newer (the meter resends every map with each update). */
export function mergeBosses(saved: BossTimer[], fresh: BossTimer[]): BossTimer[] | undefined {
  const newer = newerMaps(saved, fresh);
  if (!newer.size) return undefined;
  return [...saved.filter((b) => !newer.has(b.mapId)), ...fresh.filter((b) => newer.has(b.mapId))];
}

/** The maps in `fresh` read later than the saved ones. */
export function newerMaps(saved: BossTimer[], fresh: BossTimer[]): Set<number> {
  const seen = new Map(saved.map((b) => [b.mapId, b.seenMs]));
  return new Set(fresh.filter((b) => b.seenMs > (seen.get(b.mapId) ?? -1)).map((b) => b.mapId));
}

/** up: up since timeMs (when the map was read) · due: respawns at timeMs · passed: its respawn time
 *  went by after the map was read (probably up) · unknown: the game gave no time. */
export type BossState = "up" | "due" | "passed" | "unknown";

export function bossState(b: BossTimer, now: number): BossState {
  if (b.up) return "up";
  if (!b.timeMs) return "unknown";
  return b.timeMs > now ? "due" : "passed";
}

/** The bosses worth a timer: the favourites first (in the player's order), then next respawns, then the ones up. */
export function bossBoard(bosses: BossTimer[], now: number, max = 6, favs: string[] = []): BossTimer[] {
  const fav = new Set(favs);
  const first = favs.flatMap((id) => timerOf(bosses, id) ?? []);
  const rest = bosses.filter((b) => !fav.has(String(b.bossId)));
  const due = rest.filter((b) => bossState(b, now) === "due").sort((a, b) => a.timeMs - b.timeMs);
  const up = rest.filter((b) => b.up).sort((a, b) => b.seenMs - a.seenMs);
  return [...first, ...due, ...up].slice(0, max);
}

// ---------- favourites (the player's starred bosses, by boss id, in their order) ----------

export function toggleFavorite(favs: string[], bossId: number): string[] {
  const id = String(bossId);
  return favs.includes(id) ? favs.filter((f) => f !== id) : [...favs, id];
}

/** The favourite at `from` moved to `to` (clamped); a `from` out of range changes nothing. */
export function moveFavorite(favs: string[], from: number, to: number): string[] {
  if (from < 0 || from >= favs.length) return [...favs];
  const out = [...favs];
  const [id] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, id);
  return out;
}

/** The favourites in the player's order (those with a timer), and every other boss by map. */
/** A favourite's timer: the newest read of that boss id (two maps could carry it), else none. */
const timerOf = (bosses: BossTimer[], id: string) =>
  bosses.filter((b) => String(b.bossId) === id).sort((a, b) => b.seenMs - a.seenMs)[0] as BossTimer | undefined;

/** A favourite with no timer now (its map not read since, or read on another server): a row "not read yet". */
export const notRead = (b: BossTimer) => b.seenMs === 0;

/** The Favourites panel: one row per favourite in the player's order (so a row's index is its place in `favs`), a
 *  favourite with no timer as `notRead`; the map panels without them. */
export function favoriteSplit(bosses: BossTimer[], favs: string[], now: number) {
  const fav = new Set(favs);
  return {
    favorites: favs.map((id) => timerOf(bosses, id) ?? { mapId: 0, bossId: Number(id), name: "", up: false, timeMs: 0, seenMs: 0 }),
    maps: bossesByMap(bosses.filter((b) => !fav.has(String(b.bossId))), now),
  };
}

export function cleanFavorites(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === "string" && /^\d+$/.test(x)))];
}

/** A boss's last position seen in game (the game sends it while the boss is up), by boss id. */
export type BossSpots = Record<string, { mapId: number; x: number; y: number; seenMs: number }>;

export function cleanBossSpots(v: unknown): BossSpots {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  return Object.fromEntries(Object.entries(v as Record<string, any>).filter(([id, s]) =>
    /^\d+$/.test(id) && s && ok(s.mapId) && ok(s.x) && ok(s.y) && ok(s.seenMs))
    .map(([id, s]) => [id, { mapId: s.mapId, x: s.x, y: s.y, seenMs: s.seenMs }]));
}

/** Keeps each up boss's position from the meter's timers (a newer read replaces). True if it changed. */
export function takeBossSpots(spots: BossSpots, bosses: BossTimer[]): boolean {
  let changed = false;
  for (const b of bosses) {
    const [x, y] = b.pos ?? [];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const id = String(b.bossId), old = spots[id];
    if (old && old.seenMs >= b.seenMs) continue;
    spots[id] = { mapId: b.mapId, x: x!, y: y!, seenMs: b.seenMs };
    changed = true;
  }
  return changed;
}

/** Where a boss spawns on one of the app's map pictures (game units). */
export type BossSpot = { key: MapKey; x: number; y: number };

/** A boss's spawn point: the one the meter saw (on a map the app draws), else the bundled one, else null. */
export function spotOf(bossId: number, seen: BossSpots, bundled: Record<string, BossSpot>): BossSpot | null {
  const s = seen[String(bossId)], key = s ? mapOf(s.mapId) : null;
  if (s && key) return { key, x: s.x, y: s.y };
  return bundled[String(bossId)] ?? null;
}

/** The bundled spawn points (`src/assets/boss-spawns.json`), shape checked: entries on maps the app doesn't draw dropped. */
export function loadSpawns(raw: unknown): Record<string, BossSpot> {
  const spawns = (raw as { spawns?: unknown } | null)?.spawns;
  if (!spawns || typeof spawns !== "object") return {};
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  return Object.fromEntries(Object.entries(spawns as Record<string, any>)
    .filter(([id, v]) => /^\d+$/.test(id) && v && isMapKey(v.map) && ok(v.x) && ok(v.y))
    .map(([id, v]) => [id, { key: v.map as MapKey, x: v.x, y: v.y }]));
}

/** The timers without the meter's positions, as the save keeps them. */
export const withoutPos = (bosses: BossTimer[]): BossTimer[] => bosses.map(({ pos: _, ...b }) => b);

const ORDER: Record<BossState, number> = { up: 0, due: 1, passed: 2, unknown: 3 };

/** Every boss by map (map read most recently first): up, then next respawns, then the rest. */
export function bossesByMap(bosses: BossTimer[], now: number): { mapId: number; seenMs: number; bosses: BossTimer[] }[] {
  const maps = new Map<number, BossTimer[]>();
  for (const b of bosses) maps.set(b.mapId, [...(maps.get(b.mapId) ?? []), b]);
  return [...maps].map(([mapId, list]) => ({
    mapId,
    seenMs: Math.max(...list.map((b) => b.seenMs)),
    bosses: list.sort((a, b) => ORDER[bossState(a, now)] - ORDER[bossState(b, now)]
      || (bossState(a, now) === "up" ? b.timeMs - a.timeMs : a.timeMs - b.timeMs) || a.name.localeCompare(b.name)),
  })).sort((a, b) => b.seenMs - a.seenMs);
}

/** Key for a boss's alerts in AppData.warnedEvent. */
export const bossKey = (b: BossTimer) => `boss:${b.mapId}:${b.bossId}`;

/** An armed boss whose respawn is now `lead` minutes (or less) away. last = the alert's shortest lead:
 *  a one-time alert is done after it. */
export interface DueBossAlert { boss: BossTimer; alert: BossAlert; leads: number[]; last: boolean; minutes: number }

/** The armed bosses with leads due and not yet warned (warned[`${bossKey}@${lead}`] === the respawn time).
 *  Only respawns still ahead: a time that passed while the app was closed is not announced late. */
export function dueBossAlerts(bosses: BossTimer[], alerts: Record<string, BossAlert>, warned: Record<string, number>, now: number): DueBossAlert[] {
  const out: DueBossAlert[] = [];
  for (const boss of bosses) {
    const alert = alerts[boss.bossId];
    if (!alert || bossState(boss, now) !== "due") continue;
    const key = bossKey(boss);
    // Same respawn within a minute: shared timers come back shifted by the network delay on each download.
    const leads = dueLeads(alert.leads, boss.timeMs - now, (l) => Math.abs((warned[`${key}@${l}`] ?? -Infinity) - boss.timeMs) < 60_000);
    if (!leads.length) continue;
    out.push({ boss, alert, leads, last: leads.includes(Math.min(...alert.leads)), minutes: Math.max(1, Math.round((boss.timeMs - now) / 60_000)) });
  }
  return out;
}
/** The meter has no name for some bosses (the Abyss's 2002-2005: not in A2Tools' tables) and sends
 *  "Boss <id>" or nothing; older saves keep that text. */
export const isUnnamed = (name: string) => !name.trim() || /^Boss \d+$/.test(name.trim());

/** Abyss boss names in A2Tools' NPC table (codes 2600xxx flagged as bosses), as suggestions when the
 *  player names an unnamed boss. Which world-map id is which boss is not in any data we have. */
export const ABYSS_BOSS_NAMES = [
  "Watcher Kaira", "Guardian Lord Nahma", "Enraged Guardian Lord Nahma", "Executor Tamasa", "Executor Argo", "Executor Kaira",
  "Daeva Reaper Akasha", "Heretic Remus", "Takshaka Air Raiders Captain", "Takshaka Strike Force Captain",
  "Division Commander Durdhara", "High Commander Nirmala", "Guardian Lord Prasada", "Executioner Dramos", "Turncoat Ducal",
  "Ravager Marakha",
];

/**
 * Abyss bosses the game data doesn't name, as the player saw them in game (2026-10-24: the boss up in
 * the Abyss and its id on the Field Bosses page). 2002 has no name or time in the game's map: maybe
 * Watcher Kaira, which roams, but not confirmed.
 */
export const KNOWN_BOSS_NAMES: Record<number, string> = {
  2003: "Guardian Lord Nahma", 2004: "Guardian Lord Nahma", 2005: "Guardian Lord Nahma",
  2006: "Executor Tamasa", 2007: "Executor Argo", 2008: "Executor Kaira",
};

/** Whether the player has to name this boss: the game data and KNOWN_BOSS_NAMES don't. */
export const needsName = (b: BossTimer) => isUnnamed(b.name) && !KNOWN_BOSS_NAMES[b.bossId];

/** A boss's name: the player's own for it, the game's, a known one, or "Unknown boss #id". */
export const bossLabel = (b: BossTimer, names: Record<string, string> = {}) =>
  names[b.bossId] || (isUnnamed(b.name) ? KNOWN_BOSS_NAMES[b.bossId] ?? `Unknown boss #${b.bossId}` : b.name);

/** The next field-boss respawn (events overlay): every boss due in that same minute, by name.
 *  Empty when no respawn time is ahead. */
export function nextBossWave(bosses: BossTimer[], now: number, names: Record<string, string> = {}): { timeMs: number; names: string[] } {
  const due = bosses.filter((b) => bossState(b, now) === "due");
  if (!due.length) return { timeMs: 0, names: [] };
  const minute = (t: number) => Math.floor(t / 60_000);
  const first = Math.min(...due.map((b) => b.timeMs));
  const wave = due.filter((b) => minute(b.timeMs) === minute(first));
  return { timeMs: first, names: [...new Set(wave.map((b) => bossLabel(b, names)))].sort((a, b) => a.localeCompare(b, "en", { numeric: true })) };
}

/** A tile of the favourites overlay: timeMs = when it respawns, or since when it is up. */
export interface BossTile { bossId: number; name: string; up: boolean; timeMs: number }
/** How long before a favourite's respawn the overlay shows it, in minutes (Settings › Overlays). */
export const BOSS_LEADS = [5, 10, 15] as const;

/** The overlay's tiles: favourites alive (up, or their respawn time passed with no map read since: alive until a map says
 *  otherwise) first, then the ones due within `leadMin`, soonest first. */
export function overlayBosses(bosses: BossTimer[], favs: string[], names: Record<string, string>, now: number, leadMin: number): BossTile[] {
  const fav = new Set(favs);
  return bosses
    .filter((b) => fav.has(String(b.bossId)))
    .map((b) => ({ bossId: b.bossId, name: bossLabel(b, names), up: b.up || (!!b.timeMs && b.timeMs <= now), timeMs: b.timeMs }))
    .filter((t) => t.up || (t.timeMs > 0 && t.timeMs - now <= leadMin * 60_000))
    .sort((a, b) => Number(b.up) - Number(a.up) || a.timeMs - b.timeMs);
}

/** Times from the meter or the Worker shift by the latency on each read: a move smaller than this is the same time. */
const TILE_SLACK_MS = 5_000;
/** Whether the overlay needs new tiles: other bosses, names or states, or a time moved more than the latency's jitter
 *  (never compared with ===; a bigger slack let the window say "Alive" before a respawn pushed back). */
export function tilesChanged(a: BossTile[], b: BossTile[]): boolean {
  return a.length !== b.length || a.some((t, i) => t.bossId !== b[i].bossId || t.up !== b[i].up || t.name !== b[i].name
    || Math.abs(t.timeMs - b[i].timeMs) >= TILE_SLACK_MS);
}
