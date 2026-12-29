// Guild > Raid plan: each member marks the hours they are free in a week (the page shows the reset week, Wednesday 00:00 to
// Tuesday 24:00, RAID_PLAN.timeZone, one grid for the whole guild: see "the reset week" below), every week or only for one week;
// officers see who is free when. A stored week = 168 hourly slots (day * 24 + hour; every week's hours Monday = day 0, a
// Wednesday-keyed week Wednesday = day 0), sent to the Worker as 42 hex digits (4 slots per digit, first slot = highest bit).
import { RAID_PLAN, RESET_CONFIG, type ResetConfig } from "../config.ts";
import { zonedParts, zonedToUtc } from "./time.ts";

export const WEEK_HOURS = 168;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Week = boolean[]; // WEEK_HOURS entries

export const slotOf = (day: number, hour: number) => day * 24 + hour;
export const emptyWeek = (): Week => Array(WEEK_HOURS).fill(false);

export function encodeWeek(w: Week): string {
  let out = "";
  for (let i = 0; i < WEEK_HOURS; i += 4) out += ((+!!w[i] << 3) | (+!!w[i + 1] << 2) | (+!!w[i + 2] << 1) | +!!w[i + 3]).toString(16);
  return out;
}
/** 42 hex digits → a week; anything else → empty. */
export function decodeWeek(hex: unknown): Week {
  const w = emptyWeek();
  if (typeof hex !== "string" || !/^[0-9a-fA-F]{42}$/.test(hex)) return w;
  for (let i = 0; i < 42; i++) {
    const n = parseInt(hex[i], 16);
    for (let b = 0; b < 4; b++) w[i * 4 + b] = !!(n & (8 >> b));
  }
  return w;
}

export type Block = { day: number; from: number; to: number; label: string };
/** What blocks an hour (maintenance, siege …), or null. */
export function blockOf(slot: number, blocked: Block[] = RAID_PLAN.blocked): string | null {
  const day = Math.floor(slot / 24), hour = slot % 24;
  return blocked.find((b) => b.day === day && hour >= b.from && hour < b.to)?.label ?? null;
}
/** A week with the blocked hours taken out. */
export const unblocked = (w: Week, blocked: Block[] = RAID_PLAN.blocked): Week => w.map((v, i) => v && !blockOf(i, blocked));

/** Free from `from` to `to` (hours, `to` excluded, 24 = midnight) on `day`, or not; blocked hours stay out. */
export function setRange(w: Week, day: number, from: number, to: number, free: boolean, blocked: Block[] = RAID_PLAN.blocked): Week {
  const out = [...w];
  for (let h = Math.max(0, from); h < Math.min(24, to); h++) out[slotOf(day, h)] = free && !blockOf(slotOf(day, h), blocked);
  return out;
}
/** A whole day free (all its hours that aren't blocked) or not. */
export const setDay = (w: Week, day: number, free: boolean, blocked: Block[] = RAID_PLAN.blocked) => setRange(w, day, 0, 24, free, blocked);

/** The Monday of the week holding `now`, in the plan's zone, as "YYYY-MM-DD" (the Worker's key for one week). */
export function weekOf(now: number, tz = RAID_PLAN.timeZone): string {
  const p = zonedParts(now, tz);
  const back = (p.weekday + 6) % 7; // days since Monday
  return new Date(Date.UTC(p.y, p.m0, p.d - back)).toISOString().slice(0, 10);
}
export const addWeeks = (week: string, n: number) => new Date(Date.parse(week + "T00:00:00Z") + n * 7 * 86_400_000).toISOString().slice(0, 10);
/** Weeks the Raid plan's calendar offers: this reset week + 3 (the Worker keeps up to MAX_WEEKS own entries, Monday and Wednesday keys). */
export const PLAN_WEEKS = 4;
/** The Monday of a calendar date "YYYY-MM-DD" (the date as shown, no zone). */
export function weekOfDate(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
}
/** A date the picker offers: its week is thisWeek or one of the next PLAN_WEEKS - 1. */
export const isPickable = (date: string, thisWeek: string) => { const w = weekOfDate(date); return w >= thisWeek && w < addWeeks(thisWeek, PLAN_WEEKS); };
/** "this week" / "next week" / "in 2 weeks" … for a week relative to thisWeek. */
export function weekTag(week: string, thisWeek: string): string {
  const n = Math.round((Date.parse(week) - Date.parse(thisWeek)) / (7 * 86_400_000));
  return n <= 0 ? "this week" : n === 1 ? "next week" : `in ${n} weeks`; // the page never shows a past week
}
/** The instant an hour of a week starts (for "now" and labels). */
export function slotStart(week: string, slot: number, tz = RAID_PLAN.timeZone): number {
  const [y, m, d] = week.split("-").map(Number);
  return zonedToUtc(y, m - 1, d + Math.floor(slot / 24), slot % 24, 0, tz);
}
/** The hour `now` is in, within `week`, or -1. */
export function slotNow(week: string, now: number, tz = RAID_PLAN.timeZone): number {
  if (weekOf(now, tz) !== week) return -1;
  const p = zonedParts(now, tz);
  return slotOf((p.weekday + 6) % 7, p.h);
}

/** A member's hours as the Worker keeps them: every week's, and weeks that differ ("only this week"). */
export interface Availability { slots: string; weeks: Record<string, string>; updatedMs: number }
export interface MemberAvailability extends Availability { name: string; className: string; /** null: not known (a card from before servers were kept) */ serverId: number | null; /** not in the static: a stand-in an officer added */ guest?: boolean }

/** The hours that count for `week`: that week's own when set, else every week's; blocked hours out. */
export const hoursFor = (a: Pick<Availability, "slots" | "weeks"> | null | undefined, week: string): Week =>
  a ? unblocked(decodeWeek(a.weeks[week] ?? a.slots)) : emptyWeek();
/** Whether `week` has its own hours (an "only this week" entry). */
export const ownWeek = (a: Pick<Availability, "weeks"> | null | undefined, week: string) => !!a?.weeks[week];

/**
 * How an hour of the grid is coloured: free / not free every week, or only this week (free this week but not usually,
 * or usually free but not this week). Editing every week's hours: only the first two.
 */
export type HourKind = "free" | "freeWeek" | "busy" | "busyWeek";
export function hourKind(free: boolean, usual: boolean, onlyThisWeek: boolean): HourKind {
  if (!onlyThisWeek || free === usual) return free ? "free" : "busy";
  return free ? "freeWeek" : "busyWeek";
}

/** The Worker's answer, checked; null when it isn't one. */
export function parseAvailability(j: any): { mine: Availability | null; members: MemberAvailability[] | null; guests: MemberAvailability[] } | null {
  if (!j || typeof j !== "object") return null;
  const av = (a: any): Availability | null => a && typeof a.slots === "string" ? {
    slots: a.slots,
    weeks: a.weeks && typeof a.weeks === "object" ? Object.fromEntries(Object.entries(a.weeks).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "string")) as Record<string, string> : {},
    updatedMs: typeof a.updatedMs === "number" ? a.updatedMs : 0,
  } : null;
  const members = Array.isArray(j.members) ? j.members.flatMap((m: any) => {
    const a = av(m);
    return a && typeof m.name === "string" ? [{ ...a, name: m.name, className: typeof m.className === "string" ? m.className : "",
      serverId: typeof m.serverId === "number" && m.serverId > 0 ? m.serverId : null }] : [];
  }) : null;
  const guests = Array.isArray(j.guests) ? j.guests.flatMap((m: any) => {
    const a = av(m);
    return a && typeof m.name === "string" && m.name ? [{ ...a, name: m.name, className: typeof m.className === "string" ? m.className : "", serverId: null, guest: true }] : [];
  }) : [];
  return { mine: av(j.mine), members, guests };
}

export interface Who { name: string; className: string; guest?: boolean }
/** Who is free at each hour of `week`. */
export function freeBySlot(members: MemberAvailability[], week: string, read: (m: MemberAvailability, week: string) => Week = hoursFor): Who[][] {
  const out: Who[][] = Array.from({ length: WEEK_HOURS }, () => []);
  for (const m of members) {
    const h = read(m, week);
    h.forEach((free, i) => { if (free) out[i].push({ name: m.name, className: m.className, ...(m.guest && { guest: true }) }); });
  }
  return out;
}

/** A day's best stretch: the most people free at once, the longest run of hours with all of the same people, who and which classes. */
export interface DayPeak { day: number; count: number; from: number; to: number; who: Who[]; classes: [string, number][] }
export function bestDays(members: MemberAvailability[], week: string, read: (m: MemberAvailability, week: string) => Week = hoursFor): DayPeak[] {
  const bySlot = freeBySlot(members, week, read);
  const days: DayPeak[] = [];
  for (let day = 0; day < 7; day++) {
    let best: DayPeak | null = null;
    for (let h = 0; h < 24; h++) {
      const who = bySlot[slotOf(day, h)];
      if (!who.length) continue;
      const names = new Set(who.map((w) => w.name));
      let to = h + 1; // extend while the same people (or more) stay free
      while (to < 24 && [...names].every((n) => bySlot[slotOf(day, to)].some((w) => w.name === n))) to++;
      if (!best || who.length > best.count || (who.length === best.count && to - h > best.to - best.from)) {
        best = { day, count: who.length, from: h, to, who, classes: classesOf(who) };
      }
    }
    if (best) days.push(best);
  }
  return days.sort((a, b) => b.count - a.count || (b.to - b.from) - (a.to - a.from) || a.day - b.day);
}
/** Shown for a member whose class neither their guild card nor their official profile gave. */
export const NO_CLASS = "Class unknown";
/** Classes and how many of each, most first; a missing class last-but-counted as NO_CLASS. */
export function classesOf(who: Who[]): [string, number][] {
  const n = new Map<string, number>();
  for (const w of who) n.set(w.className || NO_CLASS, (n.get(w.className || NO_CLASS) ?? 0) + 1);
  return [...n].sort((a, b) => +(a[0] === NO_CLASS) - +(b[0] === NO_CLASS) || b[1] - a[1] || a[0].localeCompare(b[0]));
}
/** Members whose guild card has no class (joined by typing a name, not seen by the meter) take the one found elsewhere. */
export const withClasses = <T extends Who>(members: T[], found: Record<string, string>): T[] =>
  members.map((m) => (m.className || !found[m.name] ? m : { ...m, className: found[m.name] }));
export const hourLabel = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

/**
 * A call-up's hours on one day, `from` to `to` (24 = midnight): who is free for all of them. Every day can be called,
 * even with nobody free yet (the player's choice, 2026-11-24: stand-ins come from outside the plan).
 */
export function dayWindow(bySlot: Who[][], day: number, from: number, to: number): DayPeak {
  const hours = [...Array(Math.max(0, to - from)).keys()].map((i) => bySlot[slotOf(day, from + i)] ?? []);
  const who = hours.length ? hours[0].filter((w) => hours.every((h) => h.some((x) => x.name === w.name))) : [];
  return { day, count: who.length, from, to, who, classes: classesOf(who) };
}
/** A day's hours when nobody has marked any: the evening. */
export const DEFAULT_WINDOW = { from: 20, to: 23 };
/** Its reminders: one at once (a lead as long as the wait, which the Worker posts within a minute), 3 h and 1 h before. */
export const CALLUP_LEADS = [180, 60];
const MAX_MESSAGE = 500; // the Worker's call-up message limit (server/src/validate.ts)

/**
 * The call-up for a day's best stretch: at its first hour, @everyone, the names of those free and "Your spot is not
 * guaranteed", posted now, 3 h and 1 h before. Null once that hour has begun.
 */
export function callupFor(d: DayPeak, week: string, now: number, tz = RAID_PLAN.timeZone, dayNames: readonly string[] = DAY_NAMES): { atMs: number; message: string; ping: "everyone"; leads: number[] } | null {
  const atMs = slotStart(week, slotOf(d.day, d.from), tz);
  const wait = Math.floor((atMs - now) / 60_000);
  if (wait < 1) return null;
  const tail = "\nYour spot is not guaranteed.";
  if (!d.who.length) return { atMs, message: `Raid: ${dayNames[d.day]} ${hourLabel(d.from)}–${hourLabel(d.to)} (server time).${tail}`, ping: "everyone", leads: [...new Set([wait, ...CALLUP_LEADS])].sort((a, b) => b - a) };
  const head = `Raid: ${d.count} ${d.count === 1 ? "player is" : "players are"} free ${hourLabel(d.from)}–${hourLabel(d.to)} (server time).\n`;
  const names = d.who.map((w) => (w.guest ? `${w.name} (guest)` : w.name));
  let list = names.join(", ");
  for (let n = names.length; n > 0 && head.length + "Signed up: ".length + list.length + tail.length > MAX_MESSAGE; n--) {
    list = `${names.slice(0, n - 1).join(", ")} and ${names.length - n + 1} more`;
  }
  return { atMs, message: `${head}Signed up: ${list}${tail}`, ping: "everyone", leads: [...new Set([wait, ...CALLUP_LEADS])].sort((a, b) => b - a) };
}

// ---------- the reset week (2026-12-29): the page's week runs from the weekly reset's day (Wednesday) to the day before ----------
// Every week's hours stay Monday-first on the Worker (older apps read them); a reset week's own hours are kept under its
// Wednesday in view order (slot 0 = Wednesday 00:00). Old Monday-keyed entries are read as a fallback until they expire.

/** Monday-based index (0 = Monday) of the weekly reset's day in the plan's zone (worked out from a reset instant, not the UTC weekday). */
export const RESET_DAY = (() => {
  const { weekday, hour, minute } = RESET_CONFIG.weekly;
  const at = zonedToUtc(2027, 0, 3 + weekday, hour, minute, RESET_CONFIG.timeZone); // 3 January 2027 is a Sunday
  return (zonedParts(at, RAID_PLAN.timeZone).weekday + 6) % 7;
})();
/** Monday-based day → view day (0 = the reset day), and back. */
export const toView = (day: number) => (day - RESET_DAY + 7) % 7;
export const fromView = (day: number) => (day + RESET_DAY) % 7;
export const VIEW_DAYS = [...DAYS.slice(RESET_DAY), ...DAYS.slice(0, RESET_DAY)] as readonly string[];
export const VIEW_DAY_NAMES = [...DAY_NAMES.slice(RESET_DAY), ...DAY_NAMES.slice(0, RESET_DAY)] as readonly string[];
/** The blocked hours on view days. */
export const VIEW_BLOCKED: Block[] = RAID_PLAN.blocked.map((b) => ({ ...b, day: toView(b.day) }));

/** A Monday-first week in view order, and back. */
export function rotateToView(w: Week): Week {
  const out = emptyWeek();
  for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) out[slotOf(toView(d), h)] = !!w[slotOf(d, h)];
  return out;
}
export function rotateFromView(w: Week): Week {
  const out = emptyWeek();
  for (let v = 0; v < 7; v++) for (let h = 0; h < 24; h++) out[slotOf(fromView(v), h)] = !!w[slotOf(v, h)];
  return out;
}

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The reset day on or before a calendar date "YYYY-MM-DD" (the date as shown, no zone). */
export function resetWeekOfDate(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  return isoDay(d.getTime() - toView((d.getUTCDay() + 6) % 7) * DAY);
}
/** The reset day on or before the day holding `now`, in the plan's zone, "YYYY-MM-DD" (the page's week and its Worker key). */
export function resetWeekOf(now: number, tz = RAID_PLAN.timeZone): string {
  const p = zonedParts(now, tz);
  return isoDay(Date.UTC(p.y, p.m0, p.d) - toView((p.weekday + 6) % 7) * DAY);
}
/** A date the picker offers: its reset week is thisWeek or one of the next PLAN_WEEKS - 1. */
export const isPickableReset = (date: string, thisWeek: string) => { const w = resetWeekOfDate(date); return w >= thisWeek && w < addWeeks(thisWeek, PLAN_WEEKS); };
/** The hour `now` is in within the reset week starting `wed`, or -1. */
export function viewSlotNow(wed: string, now: number, tz = RAID_PLAN.timeZone): number {
  if (resetWeekOf(now, tz) !== wed) return -1;
  const p = zonedParts(now, tz);
  return slotOf(toView((p.weekday + 6) % 7), p.h);
}

/** The view hours of the reset week starting `wed`, blocked hours out: its own entry (view order), else old Monday-keyed entries'
 *  parts (the reset day to Sunday from the Monday before it, Monday-Tuesday from the Monday after), else every week's. */
export function viewHours(a: Pick<Availability, "slots" | "weeks"> | null | undefined, wed: string): Week {
  if (!a) return emptyWeek();
  if (a.weeks[wed]) return unblocked(decodeWeek(a.weeks[wed]), VIEW_BLOCKED);
  const mon = isoDay(Date.parse(wed + "T00:00:00Z") - RESET_DAY * DAY), next = addWeeks(mon, 1);
  const first = rotateToView(decodeWeek(a.weeks[mon] ?? a.slots)), second = rotateToView(decodeWeek(a.weeks[next] ?? a.slots));
  const out = emptyWeek();
  for (let v = 0; v < 7; v++) for (let h = 0; h < 24; h++) out[slotOf(v, h)] = (fromView(v) >= RESET_DAY ? first : second)[slotOf(v, h)];
  return unblocked(out, VIEW_BLOCKED);
}
/** Every week's hours in view order, blocked hours out (the grid's "usual" colours). */
export const viewUsual = (a: Pick<Availability, "slots"> | null | undefined): Week =>
  a ? unblocked(rotateToView(decodeWeek(a.slots)), VIEW_BLOCKED) : emptyWeek();
const sameWeek = (x: Week, y: Week) => x.every((v, i) => v === y[i]);
/** Whether the reset week's hours differ from every week's. */
export const ownView = (a: Pick<Availability, "slots" | "weeks"> | null | undefined, wed: string): boolean =>
  !!a && !sameWeek(viewHours(a, wed), viewUsual(a));

/** A post to the Worker: every week's hours (Monday-first) and/or one week's own (its key, view order; null = back to every week's). */
export type AvailPost = { slots?: Week; week?: { start: string; slots: Week | null } };
/** The one post that saves `hours` (view order) for the reset week `wed`: only this week = its Wednesday entry; every week = the
 *  hours rotated back to Monday-first, its own entry cleared, or kept as these hours while old Monday entries still differ. */
export function viewPost(a: Pick<Availability, "slots" | "weeks"> | null | undefined, wed: string, hours: Week, repeat: boolean): AvailPost {
  if (!repeat) return { week: { start: wed, slots: hours } };
  const slots = rotateFromView(hours);
  const after = { slots: encodeWeek(slots), weeks: Object.fromEntries(Object.entries(a?.weeks ?? {}).filter(([k]) => k !== wed)) };
  if (ownView(after, wed)) return { slots, week: { start: wed, slots: hours } };
  return a?.weeks[wed] ? { slots, week: { start: wed, slots: null } } : { slots };
}

/** Where a reset falls on a view day, in the plan's zone: the hour boundary (hour + minute / 60) and whether it is the weekly one. */
export interface ResetLine { day: number; at: number; weekly: boolean }
/** The resets of the reset week starting `wed`, one per day: the weekly one on its day, the daily one on the others (RESET_CONFIG, TO VERIFY).
 *  Each reset is placed by its instant in the plan's zone, so a reset near midnight lands on the day it really falls on. */
export function resetLines(wed: string, tz = RAID_PLAN.timeZone, cfg: ResetConfig = RESET_CONFIG): ResetLine[] {
  const start = Date.parse(wed + "T00:00:00Z");
  const byDay = new Map<number, ResetLine>();
  for (let i = -1; i <= 7; i++) {
    const d = new Date(start + i * DAY);
    const weekly = d.getUTCDay() === cfg.weekly.weekday;
    const { hour, minute } = weekly ? cfg.weekly : cfg.daily;
    const p = zonedParts(zonedToUtc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour, minute, cfg.timeZone), tz);
    const day = Math.round((Date.UTC(p.y, p.m0, p.d) - start) / DAY);
    if (day < 0 || day > 6 || (byDay.get(day)?.weekly && !weekly)) continue;
    byDay.set(day, { day, at: p.h + p.min / 60, weekly });
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}
