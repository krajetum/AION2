import { test } from "node:test";
import assert from "node:assert/strict";
import { resetLines, viewHours, viewUsual, ownView, viewPost, RESET_DAY, VIEW_DAYS, VIEW_DAY_NAMES, VIEW_BLOCKED, toView, fromView, rotateToView, rotateFromView, resetWeekOf, resetWeekOfDate, isPickableReset, viewSlotNow, addWeeks, isPickable, PLAN_WEEKS, weekOfDate, weekTag, bestDays, callupFor, dayWindow, parseAvailability, CALLUP_LEADS, hourKind, NO_CLASS, withClasses, blockOf, classesOf, decodeWeek, emptyWeek, encodeWeek, freeBySlot, hoursFor, setDay, setRange, slotNow, slotOf, slotStart, unblocked, weekOf, WEEK_HOURS, type MemberAvailability } from "./raidplan.ts";

const B = [
  { day: 2, from: 9, to: 15, label: "Maintenance" },
  { day: 3, from: 21, to: 22, label: "Siege" },
  { day: 5, from: 21, to: 22, label: "Siege" },
];

test("a week round-trips through 42 hex digits; junk decodes empty", () => {
  const w = emptyWeek();
  [0, 5, 23, 24, 100, 167].forEach((i) => (w[i] = true));
  const hex = encodeWeek(w);
  assert.equal(hex.length, 42);
  assert.deepEqual(decodeWeek(hex), w);
  assert.equal(hex[0], "8");
  assert.deepEqual(decodeWeek("zz"), emptyWeek());
  assert.equal(decodeWeek(null).length, WEEK_HOURS);
});

test("blocked hours: Wednesday 9-15 maintenance, Thursday and Saturday 21-22 siege", () => {
  assert.equal(blockOf(slotOf(2, 9), B), "Maintenance");
  assert.equal(blockOf(slotOf(2, 14), B), "Maintenance");
  assert.equal(blockOf(slotOf(2, 15), B), null);
  assert.equal(blockOf(slotOf(3, 21), B), "Siege");
  assert.equal(blockOf(slotOf(5, 21), B), "Siege");
  assert.equal(blockOf(slotOf(5, 22), B), null);
  assert.equal(blockOf(slotOf(1, 21), B), null);
});

test("a range or a whole day never marks blocked hours free", () => {
  const w = setRange(emptyWeek(), 2, 8, 18, true, B);
  assert.deepEqual([...Array(24).keys()].filter((h) => w[slotOf(2, h)]), [8, 15, 16, 17]);
  const d = setDay(emptyWeek(), 5, true, B);
  assert.equal(d.slice(slotOf(5, 0), slotOf(6, 0)).filter(Boolean).length, 23);
  assert.equal(setDay(d, 5, false, B).some(Boolean), false);
  const all = Array(WEEK_HOURS).fill(true);
  assert.equal(unblocked(all, B).filter((v) => !v).length, 6 + 1 + 1);
});

test("weeks: Monday in Paris time, across DST; slot starts and now", () => {
  // Sunday 2026-11-15 15:52 CET → the week of Monday 9 November
  const sunday = Date.UTC(2026, 10, 15, 14, 52);
  assert.equal(weekOf(sunday, "Europe/Paris"), "2026-11-09");
  // Sunday 23:30 UTC = Monday 00:30 Paris: already the next week
  assert.equal(weekOf(Date.UTC(2026, 10, 15, 23, 30), "Europe/Paris"), "2026-11-16");
  assert.equal(addWeeks("2026-11-09", 1), "2026-11-16");
  assert.equal(addWeeks("2026-10-19", 1), "2026-10-26"); // DST ended 25 Oct: dates, not hours
  assert.equal(slotStart("2026-11-09", slotOf(5, 21), "Europe/Paris"), Date.UTC(2026, 10, 14, 20)); // Sat 21:00 CET = 20:00 UTC
  assert.equal(slotNow("2026-11-09", sunday, "Europe/Paris"), slotOf(6, 15));
  assert.equal(slotNow("2026-11-16", sunday, "Europe/Paris"), -1);
});

const enc = (fn: (w: boolean[]) => boolean[]) => encodeWeek(fn(emptyWeek()));
const member = (name: string, className: string, slots: string, weeks: Record<string, string> = {}): MemberAvailability => ({ name, className, slots, weeks, updatedMs: 1, serverId: null });

test("only this week: that week's hours replace every week's, other weeks keep them", () => {
  const every = enc((w) => setRange(w, 0, 18, 22, true, B));
  const thisWeek = enc((w) => setRange(w, 4, 12, 18, true, B));
  const m = member("A", "Chanter", every, { "2026-11-16": thisWeek });
  assert.equal(hoursFor(m, "2026-11-16")[slotOf(0, 19)], false);
  assert.equal(hoursFor(m, "2026-11-16")[slotOf(4, 12)], true);
  assert.equal(hoursFor(m, "2026-11-23")[slotOf(0, 19)], true);
  assert.equal(hoursFor(null, "2026-11-16").some(Boolean), false);
});

test("best days: most people at once, the longest stretch they share, who and which classes", () => {
  const W = "2026-11-16";
  const ms = [
    member("Ann", "Chanter", enc((w) => setRange(w, 4, 18, 23, true, B))),   // Fri 18-23
    member("Bob", "Templar", enc((w) => setRange(setRange(w, 4, 20, 23, true, B), 0, 20, 21, true, B))), // Fri 20-23, Mon 20
    member("Cid", "Chanter", enc((w) => setRange(w, 4, 19, 22, true, B))),   // Fri 19-22
    member("Dee", "", enc((w) => setRange(w, 5, 20, 23, true, B))),          // Sat 20-23 (21 = siege)
  ];
  const days = bestDays(ms, W);
  assert.deepEqual(days.map((d) => [d.day, d.count, d.from, d.to]), [[4, 3, 20, 22], [0, 1, 20, 21], [5, 1, 20, 21]]);
  assert.deepEqual(days[0].who.map((w) => w.name), ["Ann", "Bob", "Cid"]);
  assert.deepEqual(days[0].classes, [["Chanter", 2], ["Templar", 1]]);
  assert.equal(freeBySlot(ms, W)[slotOf(5, 21)].length, 0, "nobody at the siege hour");
  assert.deepEqual(classesOf([{ name: "x", className: "" }, { name: "y", className: "" }, { name: "z", className: "Ranger" }]), [["Ranger", 1], [NO_CLASS, 2]]);
});

test("hour colours: every week's free / not free, or only this week's change", () => {
  assert.equal(hourKind(true, false, false), "free");
  assert.equal(hourKind(false, true, false), "busy", "editing every week: the usual hours don't matter");
  assert.equal(hourKind(true, true, true), "free");
  assert.equal(hourKind(true, false, true), "freeWeek");
  assert.equal(hourKind(false, true, true), "busyWeek");
  assert.equal(hourKind(false, false, true), "busy");
});

test("a member without a class on their card takes the one found in their official profile", () => {
  const ms = [member("Ann", "", "0".repeat(42)), member("Bob", "Templar", "0".repeat(42)), member("Cid", "", "0".repeat(42))];
  const out = withClasses(ms, { Ann: "Cleric", Bob: "Ranger" });
  assert.deepEqual(out.map((m) => m.className), ["Cleric", "Templar", ""], "a class on the card wins; none found stays empty");
});

test("call-up from a day's best stretch: its first hour, @everyone, the names, now + 3 h + 1 h", () => {
  const W = "2026-11-16";
  const who = Array.from({ length: 9 }, (_, i) => ({ name: `P${i + 1}`, className: "Cleric" }));
  const d = { day: 4, count: 9, from: 20, to: 22, who, classes: [] as [string, number][] }; // Friday 20 November 20:00 Paris
  const at = Date.UTC(2026, 10, 20, 19); // 20:00 CET
  const now = at - 26 * 3_600_000;
  const c = callupFor(d, W, now, "Europe/Paris")!;
  assert.equal(c.atMs, at);
  assert.equal(c.ping, "everyone");
  assert.deepEqual(c.leads, [26 * 60, ...CALLUP_LEADS]);
  assert.match(c.message, /9 players are free 20:00–22:00/);
  assert.match(c.message, /Signed up: P1, P2, P3, P4, P5, P6, P7, P8, P9/);
  assert.match(c.message, /Your spot is not guaranteed\.$/);
  assert.deepEqual(callupFor(d, W, at - 90 * 60_000, "Europe/Paris")!.leads, [180, 90, 60], "under 3 h: 3 h is past, the Worker posts at once anyway");
  assert.equal(callupFor(d, W, at, "Europe/Paris"), null, "already begun");
  const many = { ...d, count: 200, who: Array.from({ length: 200 }, (_, i) => ({ name: `Player${i}`, className: "" })) };
  const long = callupFor(many, W, now, "Europe/Paris")!;
  assert.ok(long.message.length <= 500);
  assert.match(long.message, /and \d+ more\nYour spot/);
});

test("any day can be called: the hours picked, who is free for all of them, guests marked", () => {
  const W = "2026-11-16";
  const ann = { name: "Ann", className: "Cleric", serverId: 1, slots: encodeWeek(setRange(emptyWeek(), 4, 18, 23, true)), weeks: {}, updatedMs: 0 } as MemberAvailability;
  const sub = { name: "Sub", className: "Ranger", serverId: null, guest: true, slots: encodeWeek(setRange(emptyWeek(), 4, 20, 22, true)), weeks: {}, updatedMs: 0 } as MemberAvailability;
  const by = freeBySlot([ann, sub], W);
  assert.deepEqual(dayWindow(by, 4, 20, 22).who.map((w) => w.name), ["Ann", "Sub"]);
  assert.deepEqual(dayWindow(by, 4, 20, 23).who.map((w) => w.name), ["Ann"], "Sub leaves at 22");
  const empty = dayWindow(by, 1, 20, 23);
  assert.equal(empty.count, 0);
  const at = Date.UTC(2026, 10, 17, 19);
  const c = callupFor(empty, W, at - 5 * 3_600_000, "Europe/Paris")!;
  assert.equal(c.atMs, at);
  assert.equal(c.message, "Raid: Tuesday 20:00–23:00 (server time).\nYour spot is not guaranteed.");
  assert.match(callupFor(dayWindow(by, 4, 20, 22), W, Date.UTC(2026, 10, 16), "Europe/Paris")!.message, /Signed up: Ann, Sub \(guest\)/);
});

test("the Worker's guests come back as guests", () => {
  const r = parseAvailability({ mine: null, members: [], guests: [{ name: "Sub", className: "Ranger", slots: "0".repeat(42), weeks: {} }, { name: "", slots: "0".repeat(42) }] })!;
  assert.deepEqual(r.guests.map((g) => [g.name, g.guest, g.serverId]), [["Sub", true, null]]);
  assert.deepEqual(parseAvailability({ mine: null })!.guests, []);
});

test("weekOfDate: a Monday is itself, a Sunday goes back 6 days, across a month and a year end", () => {
  assert.equal(weekOfDate("2026-12-07"), "2026-12-07");
  assert.equal(weekOfDate("2026-12-13"), "2026-12-07");
  assert.equal(weekOfDate("2026-11-01"), "2026-10-26");
  assert.equal(weekOfDate("2027-01-02"), "2026-12-28");
  assert.equal(weekOfDate("2026-10-25"), "2026-10-19"); // the DST change's Sunday: civil dates, no zone
});

test("isPickable: thisWeek's Monday and the Sunday 3 weeks on are pickable; the Sunday before and the Monday 4 weeks on are not", () => {
  const w = "2026-12-07";
  assert.equal(PLAN_WEEKS, 4);
  assert.ok(isPickable("2026-12-07", w));
  assert.ok(isPickable("2027-01-03", w));
  assert.ok(!isPickable("2026-12-06", w));
  assert.ok(!isPickable("2027-01-04", w));
});

test("weekTag: this week / next week / in 2 weeks / in 3 weeks", () => {
  const w = "2026-12-07";
  assert.deepEqual([0, 1, 2, 3].map((n) => weekTag(addWeeks(w, n), w)), ["this week", "next week", "in 2 weeks", "in 3 weeks"]);
});

// ---------- the reset week: Wednesday first (2026-12-29) ----------

test("view days start on the reset day: Wednesday … Tuesday", () => {
  assert.equal(RESET_DAY, 2);
  assert.deepEqual([...VIEW_DAYS], ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"]);
  assert.deepEqual([...VIEW_DAY_NAMES], ["Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Monday", "Tuesday"]);
  assert.deepEqual([0, 1, 2, 6].map(toView), [5, 6, 0, 4]);
  assert.deepEqual([0, 5, 6].map(fromView), [2, 0, 1]);
});

test("VIEW_BLOCKED: Wednesday maintenance on view day 0, the sieges on Thursday and Saturday", () => {
  assert.deepEqual(VIEW_BLOCKED.map((b) => [b.day, b.from, b.label]), [[0, 9, "Maintenance"], [1, 21, "Siege"], [3, 21, "Siege"]]);
  assert.equal(blockOf(slotOf(0, 10), VIEW_BLOCKED), "Maintenance");
});

test("rotateToView: Monday-first every-week hours land on their weekday's view column, and back", () => {
  const w = emptyWeek();
  w[slotOf(0, 20)] = true; // Monday 20:00
  w[slotOf(2, 8)] = true;  // Wednesday 08:00
  const v = rotateToView(w);
  assert.equal(v[slotOf(5, 20)], true, "Monday = view day 5");
  assert.equal(v[slotOf(0, 8)], true, "Wednesday = view day 0");
  assert.equal(v.filter(Boolean).length, 2);
  assert.deepEqual(rotateFromView(v), w);
});

test("resetWeekOfDate / resetWeekOf: Monday and Tuesday belong to the Wednesday before", () => {
  assert.equal(resetWeekOfDate("2026-12-30"), "2026-12-30"); // Wednesday
  assert.equal(resetWeekOfDate("2027-01-03"), "2026-12-30"); // Sunday
  assert.equal(resetWeekOfDate("2027-01-04"), "2026-12-30"); // Monday
  assert.equal(resetWeekOfDate("2027-01-05"), "2026-12-30"); // Tuesday
  assert.equal(resetWeekOfDate("2027-01-06"), "2027-01-06");
  assert.equal(resetWeekOf(Date.UTC(2027, 0, 5, 22, 30)), "2026-12-30", "Tuesday 23:30 in Paris");
  assert.equal(resetWeekOf(Date.UTC(2027, 0, 5, 23, 30)), "2027-01-06", "Wednesday 00:30 in Paris");
});

test("isPickableReset offers this reset week + 3", () => {
  const w = "2026-12-30";
  assert.equal(isPickableReset("2026-12-30", w), true);
  assert.equal(isPickableReset("2027-01-26", w), true, "Tuesday of the 4th");
  assert.equal(isPickableReset("2027-01-27", w), false, "the 5th");
  assert.equal(isPickableReset("2026-12-29", w), false, "last week's Tuesday");
  assert.equal(weekTag("2027-01-13", w), "in 2 weeks");
});

test("viewSlotNow: the hour now within the reset week, Monday on view day 5", () => {
  assert.equal(viewSlotNow("2026-12-30", Date.UTC(2027, 0, 4, 19, 30)), slotOf(5, 20), "Monday 20:30 in Paris");
  assert.equal(viewSlotNow("2026-12-30", Date.UTC(2026, 11, 29, 19)), -1, "the Tuesday before");
});

const hexOf = (slots: number[]) => { const w = emptyWeek(); slots.forEach((i) => (w[i] = true)); return encodeWeek(w); };
const EVERY = hexOf([slotOf(0, 20), slotOf(2, 20)]); // every week: Monday and Wednesday 20:00 (Monday-first)

test("viewHours: every week rotated, an own Wednesday entry in view order, old Monday entries' parts", () => {
  const wed = "2027-01-06";
  assert.deepEqual(viewUsual({ slots: EVERY }), rotateToView(decodeWeek(EVERY)));
  assert.equal(viewHours({ slots: EVERY, weeks: {} }, wed)[slotOf(5, 20)], true, "Monday 20:00 on view day 5");
  const own = hexOf([slotOf(6, 21)]); // view order: Tuesday 21:00
  assert.deepEqual(viewHours({ slots: EVERY, weeks: { [wed]: own } }, wed), decodeWeek(own));
  // Old entries: the Monday before (2027-01-04) gives Wednesday-Sunday, the Monday after (2027-01-11) Monday-Tuesday.
  const before = hexOf([slotOf(0, 10), slotOf(4, 18)]), after = hexOf([slotOf(1, 7), slotOf(3, 7)]);
  const legacy = viewHours({ slots: EVERY, weeks: { "2027-01-04": before, "2027-01-11": after } }, wed);
  assert.deepEqual(legacy.flatMap((v, i) => (v ? [i] : [])), [slotOf(2, 18), slotOf(6, 7)], "Friday 18 from the first, Tuesday 7 from the second; their other days not this week's");
});

test("ownView: hours that differ from every week's, whatever key holds them", () => {
  const wed = "2027-01-06";
  assert.equal(ownView({ slots: EVERY, weeks: {} }, wed), false);
  assert.equal(ownView({ slots: EVERY, weeks: { [wed]: encodeWeek(rotateToView(decodeWeek(EVERY))) } }, wed), false, "an entry equal to every week's");
  assert.equal(ownView({ slots: EVERY, weeks: { [wed]: hexOf([3]) } }, wed), true);
  assert.equal(ownView({ slots: EVERY, weeks: { "2027-01-11": hexOf([slotOf(1, 7)]) } }, wed), true, "an old Monday entry's Tuesday");
  assert.equal(ownView({ slots: EVERY, weeks: { "2027-01-11": hexOf([slotOf(0, 20), slotOf(2, 7)]) } }, wed), false, "its Monday-Tuesday as usual, its Wednesday is next week's");
});

test("viewPost only this week is one Wednesday entry that viewHours reads back; it touches only its own key", () => {
  const wed = "2027-01-06", hours = emptyWeek();
  hours[slotOf(5, 19)] = true; hours[slotOf(6, 20)] = true; // Monday 19, Tuesday 20
  const a = { slots: EVERY, weeks: { "2027-01-13": hexOf([1]) } };
  const p = viewPost(a, wed, hours, false);
  assert.deepEqual(Object.keys(p), ["week"]);
  assert.equal(p.week!.start, wed);
  assert.deepEqual(viewHours({ ...a, weeks: { ...a.weeks, [wed]: encodeWeek(p.week!.slots!) } }, wed), hours);
});

test("viewPost repeat: every week rotated back, the own Wednesday entry cleared, none sent when there was none", () => {
  const wed = "2027-01-06", hours = rotateToView(decodeWeek(hexOf([slotOf(4, 21)]))); // Friday 21
  const p = viewPost({ slots: EVERY, weeks: { [wed]: hexOf([3]) } }, wed, hours, true);
  assert.deepEqual(p.slots, decodeWeek(hexOf([slotOf(4, 21)])), "Monday-first for the Worker");
  assert.deepEqual(p.week, { start: wed, slots: null });
  assert.equal(viewPost({ slots: EVERY, weeks: {} }, wed, hours, true).week, undefined);
  // An old Monday entry still differing: the reset week keeps what was saved under its Wednesday, so the view shows it.
  const old = viewPost({ slots: EVERY, weeks: { "2027-01-11": hexOf([slotOf(1, 7)]) } }, wed, hours, true);
  assert.deepEqual(old.week, { start: wed, slots: hours });
});

test("freeBySlot / bestDays read through viewHours; callupFor names the view's day", () => {
  const wed = "2027-01-06";
  const m = { name: "A", className: "Cleric", serverId: null, slots: EVERY, weeks: {}, updatedMs: 0 } as MemberAvailability;
  assert.deepEqual(freeBySlot([m], wed, viewHours)[slotOf(5, 20)].map((w) => w.name), ["A"]);
  const days = bestDays([m], wed, viewHours);
  assert.deepEqual(days.map((d) => d.day).sort(), [0, 5]);
  const c = callupFor(dayWindow(freeBySlot([], wed, viewHours), 5, 20, 22), wed, Date.UTC(2027, 0, 1), undefined, VIEW_DAY_NAMES)!;
  assert.match(c.message, /^Raid: Monday 20:00/);
});

test("resetLines: 07:00 UTC is 08:00 in Paris in winter, the weekly one on Wednesday", () => {
  const lines = resetLines("2026-12-30");
  assert.equal(lines.length, 7);
  assert.deepEqual(lines.map((l) => [l.day, l.at, l.weekly]), [[0, 8, true], [1, 8, false], [2, 8, false], [3, 8, false], [4, 8, false], [5, 8, false], [6, 8, false]]);
});

test("resetLines: 09:00 in a summer week; a reset at :30 sits inside its hour", () => {
  assert.deepEqual(resetLines("2027-07-07").map((l) => l.at), [9, 9, 9, 9, 9, 9, 9]);
  const cfg = { timeZone: "UTC", daily: { hour: 7, minute: 30 }, weekly: { weekday: 3, hour: 7, minute: 30 }, monthly: { day: 1, hour: 7, minute: 0 }, cloudMerchantMinute: 0 };
  assert.equal(resetLines("2026-12-30", "Europe/Paris", cfg)[0].at, 8.5);
});

test("resetLines: the day comes from the reset instant in the plan's zone (23:30 UTC on Wednesday = Thursday 00:30 in Paris)", () => {
  const cfg = { timeZone: "UTC", daily: { hour: 23, minute: 30 }, weekly: { weekday: 3, hour: 23, minute: 30 }, monthly: { day: 1, hour: 7, minute: 0 }, cloudMerchantMinute: 0 };
  const lines = resetLines("2026-12-30", "Europe/Paris", cfg);
  assert.deepEqual(lines.find((l) => l.weekly), { day: 1, at: 0.5, weekly: true });
  assert.equal(lines.length, 7);
});
