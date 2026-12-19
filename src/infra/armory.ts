// Reads the official character search and profiles (domain/armory.ts) through the app's Rust side (`armory_get`);
// the browser preview can't (the site sends no CORS headers). Gently: at most 4 requests at once, started at least 150 ms
// apart (about what the official site does when it opens a profile). What the Players page asks for (searches, the
// profile, its pieces and boards) goes before the lookups other pages make in the background (`officialProfile`: the
// Arena's players and kill history, the static's members); a search is kept a minute (a failed one 5 s, after one
// retry), a profile 10 minutes, a failure a minute.
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  daevanionUrl, equipmentUrl, infoUrl, itemUrl, parseBoard, parseEquipment, parseInfo, parseItem, parseSearch, pickFound, searchUrl,
  type Board, type Equipment, type Found, type ItemDetail, type Piece, type Profile,
} from "../domain/armory.ts";
import { demoJson } from "./armory-demo.ts";
import { serversIn } from "../domain/servers.ts";
import { makeQueue } from "./queue.ts";

const SEARCH_MS = 60_000, PROFILE_MS = 10 * 60_000, FAILED_MS = 60_000, SEARCH_FAILED_MS = 5_000;
/** Requests in flight at once, and the least time between two starts. A request takes ~1 s to answer, so one at a time
 *  made a profile's ~25 pieces take half a minute (the player's video, 2026-11-06). */
const MAX_AT_ONCE = 4, START_GAP_MS = 150;
const cache = new Map<string, { until: number; p: Promise<any>; failed?: boolean }>();
/** Waiting requests: the page being looked at first, background lookups after, a clicked lookup (`urge`) first among
 *  those. The Arena's kill history asks for every player's profile: put first, they made a profile's pieces wait (the
 *  player: "the gear loads too slowly", 2026-11-25). */
const q = makeQueue(MAX_AT_ONCE, START_GAP_MS);

/** The site not answering: after `DOWN_AFTER` failures in a row (timeouts, errors: maintenance, 2026-11-25), background
 *  lookups fail at once for `DOWN_MS` instead of queueing; each took the 15 s timeout, and a kill history's hundred
 *  of them kept a profile "Reading…" for minutes. The page's own requests still go (one answer ends it). */
const DOWN_AFTER = 3, DOWN_MS = 60_000;
let failsInARow = 0, downUntil = 0;
export const siteDown = () => Date.now() < downUntil;
const DOWN_TEXT = "the official site is not answering (maintenance?)";

async function getJson(url: string, first = false): Promise<any> {
  // The browser preview: the demo characters (armory-demo.ts), through the queue as the site's answers.
  if (!isTauri()) { const done = await q.slot(first, url); try { return demoJson(url); } finally { done(); } }
  if (!first && siteDown()) throw new Error(DOWN_TEXT);
  const done = await q.slot(first, url);
  // A clicked URL is tried even when a background lookup queued it (the click shares its promise, `kept`).
  if (!first && !q.isUrgent(url) && siteDown()) { done(); throw new Error(DOWN_TEXT); }
  try {
    // From the Rust side (src-tauri/src/armory.rs): the HTTP plugin's Origin header gets a 403 from the search.
    const res = await invoke<{ status: number; json: boolean; body: string }>("armory_get", { url });
    // The site answers errors with an HTML page and status 200: only JSON counts.
    if (res.status < 200 || res.status >= 300 || !res.json) throw new Error(`HTTP ${res.status}`);
    const json = JSON.parse(res.body);
    failsInARow = 0; downUntil = 0;
    return json;
  } catch (e) {
    if (++failsInARow >= DOWN_AFTER) downUntil = Date.now() + DOWN_MS;
    throw e;
  } finally { done(); }
}

/** Fails after `ms` with "not answering" (a page's request waiting in the queue or on the site). */
export function within<T>(p: Promise<T>, ms = 25_000): Promise<T> {
  return Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(DOWN_TEXT)), ms))]);
}

/** A request kept `keepMs` (a failure `failedMs`); a `first` call (a click) tries again over a kept failure. */
function kept<T>(key: string, keepMs: number, make: () => Promise<T>, failedMs = FAILED_MS, first = false): Promise<T> {
  const now = Date.now(), k = cache.get(key);
  if (k && now < k.until && !(first && k.failed)) return k.p;
  const p = make();
  cache.set(key, { until: now + keepMs, p });
  p.catch(() => cache.set(key, { until: Date.now() + failedMs, p, failed: true }));
  return p;
}

/** Characters whose name contains `name` on that server. Throws when the site can't be read. */
export function searchPlayers(name: string, serverId: number, first = true): Promise<Found[]> {
  return kept(`s|${serverId}|${name.trim().toLowerCase()}`, SEARCH_MS, async () => {
    const url = searchUrl(name, serverId);
    if (!url) return [];
    // One retry: a server whose search failed once was left out of the region's results for a minute (the player
    // was "not found" on it).
    try { return parseSearch(await getJson(url, first)); } catch { await new Promise((r) => setTimeout(r, 400)); return parseSearch(await getJson(url, first)); }
  }, SEARCH_FAILED_MS, first);
}

/** Exact names first, then by level, then by name; one row per character. */
function ranked(list: Found[], name: string): Found[] {
  const n = name.trim().toLowerCase(), seen = new Set<string>();
  return list.filter((c) => !seen.has(c.characterId) && !!seen.add(c.characterId))
    .sort((a, b) => Number(b.name.toLowerCase() === n) - Number(a.name.toLowerCase() === n) || (b.level ?? 0) - (a.level ?? 0) || a.name.localeCompare(b.name));
}

/** A region search so far: the characters found, how many servers answered, failed, and were asked. */
export interface RegionSearch { found: Found[]; done: number; failed: number; total: number }

/**
 * Characters whose name contains `name` on every server of a region (`servers.ts` `serversIn`): the official search
 * asks for one server at a time, so one search per server (12 in Europe), before anything else in the 4-at-a-time
 * queue, each kept a minute. `onPart` gets the results as each server answers (the page shows them at once). Throws
 * only when no server could be read.
 */
export async function searchRegion(name: string, region: string, onPart?: (s: RegionSearch) => void): Promise<RegionSearch> {
  const servers = serversIn(region);
  const found: Found[] = [];
  let done = 0, failed = 0, firstError: unknown = null;
  const now = (): RegionSearch => ({ found: ranked(found, name), done, failed, total: servers.length });
  await Promise.all(servers.map((s) => searchPlayers(name, s.id).then(
    (list) => { found.push(...list); done++; onPart?.(now()); },
    (e) => { firstError ??= e; done++; failed++; onPart?.(now()); },
  )));
  if (failed && failed === servers.length) throw firstError;
  return now();
}

/** A character's profile, by the id the search gave. */
export function profileOf(characterId: string, serverId: number, first = true): Promise<Profile | null> {
  return kept(`p|${serverId}|${characterId}`, PROFILE_MS, async () => parseInfo(await getJson(infoUrl(characterId, serverId), first), Date.now()), FAILED_MS, first);
}

/** The profile of exactly that name on that server, or null when not found: a background lookup (after the Players
 *  page's). `first` = the player clicked it (an opened match, a player card): its requests go before the other
 *  background ones, even when already queued, and a kept failure is tried again. */
export async function officialProfile(name: string, serverId: number, first = false): Promise<Profile | null> {
  if (first) q.urge(searchUrl(name, serverId) ?? "");
  const hit = pickFound(await searchPlayers(name, serverId, first), name, serverId);
  if (!hit) return null;
  if (first) q.urge(infoUrl(hit.characterId, serverId));
  return profileOf(hit.characterId, serverId, first);
}

/** A character's equipment, arcana, pet, wings and skills, by the id the search gave. */
export function equipmentOf(characterId: string, serverId: number): Promise<Equipment | null> {
  return kept(`e|${serverId}|${characterId}`, PROFILE_MS, async () => parseEquipment(await getJson(equipmentUrl(characterId, serverId), true)));
}

/** A piece's details (stats, manastones, godstones, an arcana's skills and set). */
export function itemOf(p: Piece, characterId: string, serverId: number): Promise<ItemDetail | null> {
  return kept(`i|${serverId}|${characterId}|${p.slot}|${p.id}|${p.enchant + p.exceed}`, PROFILE_MS, async () => parseItem(await getJson(itemUrl(p, characterId, serverId), true)));
}

/** One Daevanion board's open nodes and what they give, by the profile's board id. */
export function boardOf(characterId: string, serverId: number, boardId: number): Promise<Board | null> {
  return kept(`d|${serverId}|${characterId}|${boardId}`, PROFILE_MS, async () => parseBoard(await getJson(daevanionUrl(characterId, serverId, boardId), true)));
}
