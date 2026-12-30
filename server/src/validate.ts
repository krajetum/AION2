// Request bodies from the app, checked and clamped at the trust boundary. Pure, no Workers APIs.
// Times come from the player's clock: shifted by `serverNow - sentMs` so a wrong clock can't push data into the future.

export const MAX_BODY = 16 * 1024;
export const MAX_TIMERS = 64; // per POST, all maps together
export const MAX_MAPS = 32;
export const MAX_CUBES = 50;
export const MAX_CODES = 50;
export const MAX_NAME = 64;
/** Times further than this from now (after the clock shift) are dropped. */
export const TIME_RANGE = 48 * 3600_000;
/** Grid of a cube spot, game units (SAME_SPOT in src/domain/map.ts). */
export const CELL = 300;

export interface BossTimer { mapId: number; bossId: number; name: string; up: boolean; timeMs: number; seenMs: number }
export interface BossPost { install: string; serverId: number; maps: { mapId: number; timers: BossTimer[] }[] }
export interface Cube { x: number; y: number; z: number; code: number | null; atMs: number }
export interface CubePost { install: string; mapId: number; cubes: Cube[]; codes: number[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Offset from the player's clock to ours, or null when `sentMs` isn't a time. */
function offsetOf(sentMs: unknown, serverNow: number): number | null {
  return isNum(sentMs) && sentMs > 0 ? serverNow - sentMs : null;
}

/** A player time on our clock, or null when out of range. 0 (unknown) stays 0. */
function shift(t: number, offset: number, serverNow: number): number | null {
  if (t === 0) return 0;
  const s = t + offset;
  return Math.abs(s - serverNow) <= TIME_RANGE ? s : null;
}

/** POST /v1/bosses. Null = 400. Bad timers are dropped, every timer is stamped `seenMs = serverNow`. */
export function parseBossPost(body: unknown, serverNow: number): BossPost | null {
  if (!isObj(body) || typeof body.install !== "string" || !UUID.test(body.install) || !isId(body.serverId)) return null;
  const offset = offsetOf(body.sentMs, serverNow);
  if (offset === null || !Array.isArray(body.maps) || body.maps.length > MAX_MAPS) return null;
  let total = 0;
  const maps: BossPost["maps"] = [];
  for (const m of body.maps) {
    if (!isObj(m) || !isId(m.mapId) || !Array.isArray(m.timers)) return null;
    total += m.timers.length;
    if (total > MAX_TIMERS) return null;
    const timers: BossTimer[] = [];
    for (const t of m.timers) {
      if (!isObj(t) || !isId(t.bossId) || typeof t.up !== "boolean" || !isNum(t.timeMs) || t.timeMs < 0) continue;
      const timeMs = shift(t.timeMs, offset, serverNow);
      if (timeMs === null) continue;
      const name = typeof t.name === "string" ? t.name.slice(0, MAX_NAME) : "";
      timers.push({ mapId: m.mapId, bossId: t.bossId, name, up: t.up, timeMs, seenMs: serverNow });
    }
    if (timers.length) maps.push({ mapId: m.mapId, timers });
  }
  return { install: body.install.toLowerCase(), serverId: body.serverId, maps };
}

/** POST /v1/cubes. Null = 400. Bad cubes and codes are dropped. */
export function parseCubePost(body: unknown, serverNow: number): CubePost | null {
  if (!isObj(body) || typeof body.install !== "string" || !UUID.test(body.install) || !isId(body.mapId)) return null;
  const offset = offsetOf(body.sentMs, serverNow);
  const codesIn = body.codes ?? [];
  if (offset === null || !Array.isArray(body.cubes) || body.cubes.length > MAX_CUBES
    || !Array.isArray(codesIn) || codesIn.length > MAX_CODES) return null;
  const cubes: Cube[] = [];
  for (const c of body.cubes) {
    if (!isObj(c) || !isNum(c.x) || !isNum(c.y) || !isNum(c.z) || !isNum(c.atMs) || c.atMs <= 0) continue;
    if (c.code != null && !isId(c.code)) continue;
    const atMs = shift(c.atMs, offset, serverNow);
    if (atMs === null) continue;
    cubes.push({ x: c.x, y: c.y, z: c.z, code: c.code ?? null, atMs });
  }
  const codes = [...new Set(codesIn.filter(isId))];
  return { install: body.install.toLowerCase(), mapId: body.mapId, cubes, codes };
}

export const MAX_GATHERS = 100;
/** A gathering spot's cell (game units): one install counts once per material and cell. */
export const GATHER_CELL = 500;
export interface GatherReport { x: number; y: number; z: number; item: number; atMs: number }
export interface GatherPost { install: string; mapId: number; gathers: GatherReport[] }

/** POST /v1/gathers. Null = 400. Bad gathers are dropped. */
export function parseGatherPost(body: unknown, serverNow: number): GatherPost | null {
  if (!isObj(body) || typeof body.install !== "string" || !UUID.test(body.install) || !isId(body.mapId)) return null;
  const offset = offsetOf(body.sentMs, serverNow);
  if (offset === null || !Array.isArray(body.gathers) || body.gathers.length > MAX_GATHERS) return null;
  const gathers: GatherReport[] = [];
  for (const g of body.gathers) {
    if (!isObj(g) || !isNum(g.x) || !isNum(g.y) || !isNum(g.z) || !isId(g.item) || !isNum(g.atMs) || g.atMs <= 0) continue;
    if (Math.abs(g.x) > 1e6 || Math.abs(g.y) > 1e6 || Math.abs(g.z) > 1e6) continue;
    // A spot gathered days ago is still a spot (apps send their saved ones): out of range = now.
    const atMs = shift(g.atMs, offset, serverNow) ?? serverNow;
    gathers.push({ x: g.x, y: g.y, z: g.z, item: g.item, atMs });
  }
  return { install: body.install.toLowerCase(), mapId: body.mapId, gathers };
}

export const gatherCellOf = (x: number, y: number) => `${Math.floor(x / GATHER_CELL)},${Math.floor(y / GATHER_CELL)}`;

export const MAX_SOULS = 100;
/** A soul point spot's cell (game units): one install counts once per pet and cell. */
export const SOUL_CELL = 500;
/** A mob's name as the game shows it: up to 40 characters, no control characters. */
export const MAX_MOB = 40;
export interface SoulReport { x: number; y: number; z: number; kind: number; mob: string; atMs: number }
export interface SoulPost { install: string; mapId: number; souls: SoulReport[] }

/** POST /v1/souls: your kills that gave a pet's soul points. Null = 400. Bad ones are dropped. */
export function parseSoulPost(body: unknown, serverNow: number): SoulPost | null {
  if (!isObj(body) || typeof body.install !== "string" || !UUID.test(body.install) || !isId(body.mapId)) return null;
  const offset = offsetOf(body.sentMs, serverNow);
  if (offset === null || !Array.isArray(body.souls) || body.souls.length > MAX_SOULS) return null;
  const souls: SoulReport[] = [];
  for (const s of body.souls) {
    if (!isObj(s) || !isNum(s.x) || !isNum(s.y) || !isNum(s.z) || !isId(s.kind) || s.kind > 1e6 || !isNum(s.atMs) || s.atMs <= 0) continue;
    if (Math.abs(s.x) > 1e6 || Math.abs(s.y) > 1e6 || Math.abs(s.z) > 1e6) continue;
    const mob = typeof s.mob === "string" ? s.mob.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_MOB) : "";
    // A kill from days ago is still a spot (apps send their saved ones): out of range = now.
    const atMs = shift(s.atMs, offset, serverNow) ?? serverNow;
    souls.push({ x: s.x, y: s.y, z: s.z, kind: s.kind, mob, atMs });
  }
  return { install: body.install.toLowerCase(), mapId: body.mapId, souls };
}

export const soulCellOf = (x: number, y: number) => `${Math.floor(x / SOUL_CELL)},${Math.floor(y / SOUL_CELL)}`;

/** The spot a cube belongs to: one install counts once per cell. */
// ponytail: fixed grid, two openings of one cube can straddle a cell edge; cluster by distance if spots come out split.
export function cellOf(x: number, y: number): string {
  return `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
}

/** The earliest respawn still to come on a map (a boss not up, time known and after `now`), or null. */
export function nextDue(timers: BossTimer[], now: number): number | null {
  let best: number | null = null;
  for (const t of timers) if (!t.up && t.timeMs > now && (best === null || t.timeMs < best)) best = t.timeMs;
  return best;
}

// ---- Guilds ----

export const MAX_GUILD_NAME = 32;
export const MAX_FIGHT = 8 * 1024; // one fight record, JSON
export const MAX_ROWS = 24;
export const MAX_LEAD = 15; // minutes; the cron reads the maps due within this
/** A guild code / officer key: 16 characters of base32 (A-Z, 2-7), dashes and spaces ignored. */
export const CODE_LEN = 16;
/** Discord posts per cron run: the free plan allows 50 subrequests per invocation. */
export const MAX_POSTS = 40;
/** A boss alerted once isn't alerted again for this long (its next respawn is hours away). */
export const POSTED_FOR = 30 * 60_000;

export interface Me { name: string; className: string; itemLevel: number | null; combatPower: number | null; serverId: number | null }
export interface Share { gear: boolean; fights: boolean }
export interface GuildCreate { install: string; name: string; serverId: number; me: Me }
export interface GuildJoin { install: string; code: string; me: Me; share: Share }
export interface MePost { install: string; leave: boolean; me: Me | null; share: Share }
export interface GuildFight { install: string; id: string; boss: string; endMs: number; battleMs: number; killed: boolean; record: string }
export interface GuildAdmin extends Auth {
  webhook?: string | null; leadMin?: number; bossAlerts?: boolean; remove?: string; rotateCode: boolean; test: boolean;
  setRole?: { name: string; role: Role }; perms?: Partial<Record<Perm, Role>>; claim: boolean;
}

// ---- Guild roles: Leader > Officer > Member, and per guild the lowest role that has each permission ----
export const ROLES = ["member", "officer", "leader"] as const;
export type Role = (typeof ROLES)[number];
export const PERMS = ["view.callups", "view.members", "view.fights", "view.raidplan", "view.raidsummary", "manage.callups", "manage.discord", "manage.members", "manage.invite"] as const;
export type Perm = (typeof PERMS)[number];
export const DEFAULT_PERMS: Record<Perm, Role> = {
  "view.callups": "member", "view.members": "member", "view.fights": "member", "view.raidplan": "member", "view.raidsummary": "member",
  "manage.callups": "officer", "manage.discord": "officer", "manage.members": "officer", "manage.invite": "officer",
};
export const isRole = (v: unknown): v is Role => ROLES.includes(v as Role);
export const isPerm = (v: unknown): v is Perm => PERMS.includes(v as Perm);
export const rank = (r: Role) => ROLES.indexOf(r);
/** A guild's stored table (JSON of overrides) over the defaults: unknown keys or roles are ignored. */
export function permsOf(json: string | null | undefined): Record<Perm, Role> {
  const out = { ...DEFAULT_PERMS };
  let o: unknown;
  try { o = JSON.parse(json ?? "{}"); } catch { return out; }
  if (isObj(o)) for (const [k, v] of Object.entries(o)) if (isPerm(k) && isRole(v)) out[k] = v;
  return out;
}
export const can = (role: Role, perm: Perm, perms: Record<Perm, Role>) => rank(role) >= rank(perms[perm]);

/** Who asks: their install (its role in the guild), and/or the leader key (old apps call it the officer key). */
export interface Auth { install: string | null; officerKey: string | null }
export function parseAuth(body: unknown): Auth | null {
  if (!isObj(body)) return null;
  const install = isInstall(body.install) ? body.install.toLowerCase() : null;
  const officerKey = normCode(body.officerKey);
  return install || officerKey ? { install, officerKey } : null;
}

const isInstall = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const count = (v: unknown) => (isNum(v) && v >= 0 && v < 1e12 ? Math.round(v) : null);

/** A code as typed (any case, dashes, spaces) → its canonical form, or null. */
export function normCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.toUpperCase().replace(/[\s-]/g, "");
  return s.length === CODE_LEN && /^[A-Z2-7]+$/.test(s) ? s : null;
}

/** Discord webhooks only: the Worker must not post to any URL a player sends. */
export function isWebhook(v: unknown): v is string {
  return typeof v === "string" && /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{1,25}\/[\w-]{1,100}$/.test(v);
}

export function parseMe(v: unknown): Me | null {
  if (!isObj(v)) return null;
  const name = text(v.name, MAX_NAME);
  if (!name) return null;
  return { name, className: text(v.className, MAX_NAME), itemLevel: count(v.itemLevel), combatPower: count(v.combatPower), serverId: isId(v.serverId) ? v.serverId : null };
}

/** Consent: gear on unless turned off (it's public on the official site anyway), fights only when turned on. */
export function parseShare(v: unknown): Share {
  return { gear: !(isObj(v) && v.gear === false), fights: isObj(v) && v.fights === true };
}

export function parseGuildCreate(body: unknown): GuildCreate | null {
  if (!isObj(body) || !isInstall(body.install) || !isId(body.serverId)) return null;
  const name = text(body.name, MAX_GUILD_NAME);
  const me = parseMe(body.me);
  return name && me ? { install: body.install.toLowerCase(), name, serverId: body.serverId, me } : null;
}

export function parseJoin(body: unknown): GuildJoin | null {
  if (!isObj(body) || !isInstall(body.install)) return null;
  const code = normCode(body.code);
  const me = parseMe(body.me);
  return code && me ? { install: body.install.toLowerCase(), code, me, share: parseShare(body.share) } : null;
}

export function parseMePost(body: unknown): MePost | null {
  if (!isObj(body) || !isInstall(body.install)) return null;
  const leave = body.leave === true;
  const me = body.me === undefined ? null : parseMe(body.me);
  if (!leave && body.me !== undefined && !me) return null;
  return { install: body.install.toLowerCase(), leave, me, share: parseShare(body.share) };
}

/** One fight (the app's FightRecord, trimmed): kept as the JSON sent once its fields check out. */
export function parseGuildFight(body: unknown): GuildFight | null {
  if (!isObj(body) || !isInstall(body.install) || !isObj(body.fight)) return null;
  const f = body.fight;
  const id = text(f.id, MAX_NAME);
  const boss = text(f.boss, MAX_NAME);
  if (!id || !boss || !isNum(f.endMs) || f.endMs <= 0 || !isNum(f.battleTimeMs) || f.battleTimeMs <= 0
    || typeof f.killed !== "boolean" || !Array.isArray(f.rows) || f.rows.length > MAX_ROWS || !f.rows.every(isObj)) return null;
  const record = JSON.stringify(f);
  if (record.length > MAX_FIGHT) return null;
  return { install: body.install.toLowerCase(), id, boss, endMs: f.endMs, battleMs: f.battleTimeMs, killed: f.killed, record };
}

/**
 * Guild management (each action checked against the asker's role in index.ts). `webhook: ""` or null removes it;
 * anything else must be a Discord webhook. `claim`: the leader key makes this install a Leader.
 */
export function parseAdmin(body: unknown): GuildAdmin | null {
  const auth = parseAuth(body);
  if (!auth || !isObj(body)) return null;
  const a: GuildAdmin = { ...auth, rotateCode: body.rotateCode === true, test: body.test === true, claim: body.claim === true };
  if (a.claim && !(a.install && a.officerKey)) return null;
  if (body.setRole !== undefined) {
    const r = body.setRole;
    const name = isObj(r) ? text(r.name, MAX_NAME) : "";
    if (!name || !isObj(r) || !isRole(r.role)) return null;
    a.setRole = { name, role: r.role };
  }
  if (body.perms !== undefined) {
    if (!isObj(body.perms)) return null;
    const perms: Partial<Record<Perm, Role>> = {};
    for (const [k, v] of Object.entries(body.perms)) {
      if (!isPerm(k) || !isRole(v)) return null;
      perms[k] = v;
    }
    a.perms = perms;
  }
  if (body.webhook !== undefined) {
    if (body.webhook === null || body.webhook === "") a.webhook = null;
    else if (isWebhook(body.webhook)) a.webhook = body.webhook;
    else return null;
  }
  if (body.leadMin !== undefined) {
    if (!isInt(body.leadMin) || body.leadMin < 1 || body.leadMin > MAX_LEAD) return null;
    a.leadMin = body.leadMin;
  }
  if (body.bossAlerts !== undefined) {
    if (typeof body.bossAlerts !== "boolean") return null;
    a.bossAlerts = body.bossAlerts;
  }
  if (body.remove !== undefined) {
    const name = text(body.remove, MAX_NAME);
    if (!name) return null;
    a.remove = name;
  }
  return a;
}

export interface DueMap { serverId: number; mapId: number; timers: BossTimer[] }
export interface AlertGuild { id: string; serverId: number; webhook: string; leadMin: number }
export interface Alert { guildId: string; webhook: string; keys: string[]; content: string }

/** The key of a boss in `guild_posts`. */
export const alertKey = (t: BossTimer) => `${t.mapId}:${t.bossId}`;

/**
 * One Discord message per guild with the bosses respawning within its lead time, skipping the ones in `posted`
 * (`guildId|key`, alerted within POSTED_FOR). At most MAX_POSTS messages; the rest go out on the next run.
 */
export function dueAlerts(maps: DueMap[], guilds: AlertGuild[], posted: Set<string>, now: number, max = MAX_POSTS): Alert[] {
  const out: Alert[] = [];
  for (const g of guilds) {
    if (out.length >= max) break;
    const due = maps.filter((m) => m.serverId === g.serverId).flatMap((m) => m.timers)
      .filter((t) => !t.up && t.timeMs > now && t.timeMs - now <= g.leadMin * 60_000 && !posted.has(`${g.id}|${alertKey(t)}`))
      .sort((a, b) => a.timeMs - b.timeMs);
    if (!due.length) continue;
    const lines = due.map((t) => {
      const s = Math.round(t.timeMs / 1000);
      return `**${(t.name || `Boss ${t.bossId}`).replace(/[*_`~|<>@]/g, "")}** respawns <t:${s}:R> (<t:${s}:t>)`;
    });
    out.push({ guildId: g.id, webhook: g.webhook, keys: due.map(alertKey), content: lines.join("\n").slice(0, 2000) });
  }
  return out;
}

// ---- Guild call-ups: an officer's planned raid, reminded at chosen times before it ----

export const CALLUP_TITLE = "Static reminder";
export const MAX_MESSAGE = 500;
export const MAX_LEADS = 5;
export const MAX_LEAD_MIN = 14 * 24 * 60; // 14 days
export const CALLUP_AHEAD = 60 * 24 * 3600_000; // a call-up at most 60 days ahead
export const MAX_CALLUPS = 20; // upcoming per guild
export type Ping = "none" | "here" | "everyone";
export interface CallupNew extends Auth { atMs: number; message: string; ping: Ping; leads: number[] }

/** Mentions typed in the message are removed: a ping only comes from `ping`. */
const unmention = (s: string) => s.replace(/@(everyone|here)/gi, "$1").replace(/<@[!&]?\d+>/g, "");

/** POST /v1/guilds/:id/callups. Null = 400. */
export function parseCallup(body: unknown, serverNow: number): CallupNew | null {
  const auth = parseAuth(body);
  if (!auth || !isObj(body)) return null;
  const offset = offsetOf(body.sentMs, serverNow);
  if (offset === null || !isNum(body.atMs)) return null;
  const atMs = Math.round(body.atMs + offset);
  if (atMs <= serverNow || atMs > serverNow + CALLUP_AHEAD) return null;
  const message = typeof body.message === "string" ? unmention(body.message).trim().slice(0, MAX_MESSAGE) : "";
  const ping = body.ping ?? "none";
  if (!message || (ping !== "none" && ping !== "here" && ping !== "everyone")) return null;
  if (!Array.isArray(body.leads) || !body.leads.length || body.leads.length > MAX_LEADS
    || !body.leads.every((l) => isInt(l) && l >= 0 && l <= MAX_LEAD_MIN)) return null;
  const leads = [...new Set(body.leads as number[])].sort((a, b) => b - a);
  return { ...auth, atMs, message, ping, leads };
}

/** The next reminder time after `after` (atMs - lead), or null when none is left. */
export function nextSend(atMs: number, leads: number[], after: number): number | null {
  let best: number | null = null;
  for (const l of leads) {
    const t = atMs - l * 60_000;
    if (t > after && (best === null || t < best)) best = t;
  }
  return best;
}

/** The Discord webhook body for a call-up: a fixed title, the officer's message, the time in each reader's zone. */
export function callupPost(c: { atMs: number; message: string; ping: Ping }) {
  const s = Math.round(c.atMs / 1000);
  return {
    username: "AION 2 Companion",
    content: c.ping === "none" ? "" : `@${c.ping}`,
    allowed_mentions: { parse: c.ping === "none" ? [] : ["everyone"] },
    embeds: [{ title: CALLUP_TITLE, description: c.message, color: 0xd8b45a, fields: [{ name: "When", value: `<t:${s}:F> (<t:${s}:R>)` }] }],
  };
}

export const CANCELLED_TITLE = "Raid cancelled";
/** The Discord post for a call-up cancelled with `announce`: same ping, red, the planned time, its message quoted. */
export function callupCancelPost(c: { atMs: number; message: string; ping: Ping }) {
  const s = Math.round(c.atMs / 1000);
  return {
    username: "AION 2 Companion",
    content: c.ping === "none" ? "" : `@${c.ping}`,
    allowed_mentions: { parse: c.ping === "none" ? [] : ["everyone"] },
    embeds: [{ title: CANCELLED_TITLE, description: `The raid planned for <t:${s}:F> is cancelled.`, color: 0xc0392b,
      fields: [{ name: "It was", value: c.message.slice(0, 1000) }] }],
  };
}

/** The serverId of GET /v1/bosses/:serverId, or null. */
export function parseServerId(s: string): number | null {
  if (!/^\d{1,9}$/.test(s)) return null;
  const n = Number(s);
  return isInt(n) && n > 0 ? n : null;
}

/** Raid plan: a week of hours (7 x 24, server time; every week's Monday 00:00 first, a Wednesday-keyed week Wednesday 00:00 first), one bit each, as 42 hex digits (domain/raidplan.ts). */
export const WEEK_HOURS = 168;
export const SLOTS_HEX = WEEK_HOURS / 4;
// "only this week" entries kept per member: the app's calendar shows this week and the next 3 (PLAN_WEEKS), keyed by the
// reset week's Wednesday since 2026-12-29; older apps keep Monday keys, so both can be there at once.
export const MAX_WEEKS = 8;
const DAY_MS = 86_400_000;
const isSlots = (v: unknown): v is string => typeof v === "string" && v.length === SLOTS_HEX && /^[0-9a-fA-F]+$/.test(v);
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A week's first day as the app sends it: a Monday (apps before 2026-12-29) or a Wednesday (the reset week, slots from
 *  Wednesday 00:00), a real date from last week to 3 weeks ahead (the zone's offset doesn't matter here). */
const WEEK_DAYS = new Set([1, 3]);
const isWeek = (v: unknown, now: number): v is string => {
  if (typeof v !== "string" || !WEEK_RE.test(v)) return false;
  const t = Date.parse(v + "T00:00:00Z");
  return Number.isFinite(t) && WEEK_DAYS.has(new Date(t).getUTCDay()) && t >= now - 8 * DAY_MS && t <= now + 22 * DAY_MS;
};
export interface AvailabilityPost { install: string; slots: string | null; week: { start: string; slots: string | null } | null }
/** Every week's hours (`slots`), and/or one week's (`week`: its hours, or null = back to every week's). */
export function parseAvailability(body: unknown, now: number): AvailabilityPost | null {
  if (!isObj(body) || !isInstall(body.install)) return null;
  const slots = body.slots === undefined ? null : isSlots(body.slots) ? body.slots.toLowerCase() : undefined;
  if (slots === undefined) return null;
  let week: AvailabilityPost["week"] = null;
  if (body.week !== undefined) {
    const w = body.week;
    if (!isObj(w) || !isWeek(w.start, now) || !(w.slots === null || isSlots(w.slots))) return null;
    week = { start: w.start, slots: w.slots === null ? null : (w.slots as string).toLowerCase() };
  }
  if (!slots && !week) return null;
  return { install: body.install.toLowerCase(), slots, week };
}
/** Guests per static (raid plan stand-ins who are not members). */
export const MAX_GUESTS = 20;
export interface GuestPost { auth: Auth; name: string; className: string; slots: string | null; week: AvailabilityPost["week"]; remove: boolean }
/**
 * An officer's guest: a name (not a member's), a class, every week's hours and/or one week's, like parseAvailability;
 * or `remove: true` to drop them. The officer is checked by the Worker (manage.callups).
 */
export function parseGuest(body: unknown, now: number): GuestPost | null {
  if (!isObj(body)) return null;
  const auth = parseAuth(body);
  const name = text(body.name, MAX_NAME);
  if (!auth || !name) return null;
  if (body.remove === true) return { auth, name, className: "", slots: null, week: null, remove: true };
  const slots = body.slots === undefined ? null : isSlots(body.slots) ? body.slots.toLowerCase() : undefined;
  if (slots === undefined) return null;
  let week: AvailabilityPost["week"] = null;
  if (body.week !== undefined) {
    const w = body.week;
    if (!isObj(w) || !isWeek(w.start, now) || !(w.slots === null || isSlots(w.slots))) return null;
    week = { start: w.start, slots: w.slots === null ? null : (w.slots as string).toLowerCase() };
  }
  if (!slots && !week) return null;
  return { auth, name, className: text(body.className, MAX_NAME), slots, week, remove: false };
}

/** The stored weeks with one set or cleared, past ones (Monday more than 7 days ago) dropped, the latest MAX_WEEKS kept. */
export function mergeWeeks(json: string | null | undefined, week: AvailabilityPost["week"], now: number): Record<string, string> {
  let o: unknown;
  try { o = JSON.parse(json ?? "{}"); } catch { o = {}; }
  const out: Record<string, string> = {};
  if (isObj(o)) for (const [k, v] of Object.entries(o)) if (WEEK_RE.test(k) && isSlots(v)) out[k] = v;
  if (week) { if (week.slots === null) delete out[week.start]; else out[week.start] = week.slots; }
  const kept = Object.keys(out).filter((k) => Date.parse(k + "T00:00:00Z") >= now - 8 * DAY_MS).sort().slice(-MAX_WEEKS);
  return Object.fromEntries(kept.map((k) => [k, out[k]]));
}

// Redeem codes players share (Home > Codes): each lasts a week for everyone, unless REDEEM_EXPIRED_VOTES installs mark it expired.
export const REDEEM_TTL = 7 * 24 * 3600_000;
export const REDEEM_EXPIRED_VOTES = 5;
/** A removed or ended code stays known this long, so the same code can't be shared again meanwhile. */
export const REDEEM_KEEP = 30 * 24 * 3600_000;
export const MAX_REDEEM_LISTED = 50;
/** Letters, digits, dashes and underscores, 4-40 of them (the game's coupon codes as players type them). */
const REDEEM_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,38}[A-Za-z0-9]$/;

/** The code as shared (spaces trimmed), or null when it doesn't look like one. */
export function redeemCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim();
  return REDEEM_RE.test(c) ? c : null;
}
/** Two codes that differ only in case are the same code. */
export const redeemKey = (code: string) => code.toUpperCase();

export interface RedeemPost { install: string; code: string; key: string }
export function parseRedeemPost(body: unknown): RedeemPost | null {
  if (!isObj(body) || !isInstall(body.install)) return null;
  const code = redeemCode(body.code);
  return code ? { install: body.install.toLowerCase(), code, key: redeemKey(code) } : null;
}

// Twitch Drops campaigns players share (Home > Twitch Drops): listed until they end, unless DROP_EXPIRED_VOTES installs say they're wrong or over.
export const DROP_EXPIRED_VOTES = 5;
export const DROP_MAX_AHEAD = 60 * 24 * 3600_000;
export const MAX_DROPS_LISTED = 30;
export const MAX_DROP_TITLE = 80;
export const MAX_DROP_REWARDS = 300;
/** One campaign per title, whatever its case or spacing. */
export const dropKey = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();
const TWITCH_URL = /^https:\/\/(www\.)?twitch\.tv\/[\w\-./?=&%#]{0,200}$/;

export interface DropPost { install: string; key: string; title: string; rewards: string; url: string | null; startsMs: number | null; endsMs: number }
export function parseDropPost(body: unknown, now: number): DropPost | null {
  if (!isObj(body) || !isInstall(body.install)) return null;
  const title = text(body.title, MAX_DROP_TITLE + 1).replace(/\s+/g, " ");
  if (title.length < 3 || title.length > MAX_DROP_TITLE) return null;
  const rewards = text(body.rewards, MAX_DROP_REWARDS);
  const endsMs = body.endsMs;
  if (typeof endsMs !== "number" || !Number.isInteger(endsMs) || endsMs <= now || endsMs > now + DROP_MAX_AHEAD) return null;
  const s = body.startsMs;
  if (!(s === undefined || s === null || (typeof s === "number" && Number.isInteger(s) && s < endsMs))) return null;
  const u = body.url;
  if (!(u === undefined || u === null || u === "" || (typeof u === "string" && TWITCH_URL.test(u.trim())))) return null;
  return { install: body.install.toLowerCase(), key: dropKey(title), title, rewards, url: typeof u === "string" && u.trim() ? u.trim() : null,
    startsMs: typeof s === "number" ? s : null, endsMs };
}
/** A vote: the install and the campaign's title (its key is worked out here). */
export function parseDropVote(body: unknown): { install: string; key: string } | null {
  if (!isObj(body) || !isInstall(body.install) || typeof body.title !== "string") return null;
  const key = dropKey(body.title);
  return key.length >= 3 && key.length <= MAX_DROP_TITLE ? { install: body.install.toLowerCase(), key } : null;
}
