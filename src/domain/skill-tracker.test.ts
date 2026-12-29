// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUFF_ID, buffGroup, buffKey, buffOf, filterBuffs, isBuff, takeBuffs, type BuffTimer, castOf, cdText, cleanSkillTracker, skillBase, picksOf, FLASH_MS, justReady, MAX_SEEN, takeCasts, timeLeft, togglePick, trackerKey, type Cooldown, type SkillList } from "./skill-tracker.ts";

const banner: Cooldown = { skill: 12450040, name: "Battlefield Banner", icon: "ICON_TE_SKILL_14", castMs: 10_000, cdMs: 52_250 };

test("skill tracker: takeCasts adds a new skill to that character, under the lowercased name", () => {
  const lists: Record<string, SkillList> = {};
  assert.equal(takeCasts(lists, " Randronirk ", [banner]), true);
  assert.equal(trackerKey(" Randronirk "), "randronirk");
  assert.deepEqual(lists, { randronirk: { seen: { "12450040": { name: "Battlefield Banner", icon: "ICON_TE_SKILL_14", cdMs: 52_250, lastMs: 10_000 } }, picked: [] } });
});

test("skill tracker: takeCasts saves a new skill or a new cooldown, not every cast", () => {
  const lists: Record<string, SkillList> = {};
  takeCasts(lists, "A", [banner]);
  assert.equal(takeCasts(lists, "A", [banner]), false);
  assert.equal(takeCasts(lists, "A", [{ ...banner, castMs: 65_000 }]), false, "cast again, same cooldown: nothing to save");
  assert.equal(lists.a.seen["12450040"].lastMs, 65_000, "kept in memory for the newest-first trim");
  assert.equal(takeCasts(lists, "A", [{ ...banner, castMs: 70_000, cdMs: 50_000 }]), true);
  assert.deepEqual(lists.a.seen["12450040"], { name: "Battlefield Banner", icon: "ICON_TE_SKILL_14", cdMs: 50_000, lastMs: 70_000 });
  assert.equal(takeCasts(lists, "", [banner]), false);
  assert.deepEqual(Object.keys(lists), ["a"]);
});

test("skill tracker: togglePick adds at the end and removes", () => {
  const l: SkillList = { seen: {}, picked: [1, 2] };
  togglePick(l, 3);
  assert.deepEqual(l.picked, [1, 2, 3]);
  togglePick(l, 1);
  assert.deepEqual(l.picked, [2, 3]);
});

test("skill tracker: timeLeft is cast + cooldown − now, 0 once ready", () => {
  assert.equal(timeLeft(banner, 10_000), 52_250);
  assert.equal(timeLeft(banner, 60_000), 2_250);
  assert.equal(timeLeft(banner, 62_250), 0);
  assert.equal(timeLeft(banner, 99_000), 0);
  assert.equal(timeLeft(undefined, 1), 0);
});

test("skill tracker: justReady only within FLASH_MS after ready", () => {
  assert.equal(justReady(banner, 62_249), false);
  assert.equal(justReady(banner, 62_250), true);
  assert.equal(justReady(banner, 62_250 + FLASH_MS - 1), true);
  assert.equal(justReady(banner, 62_250 + FLASH_MS), false);
  assert.equal(justReady(undefined, 1), false);
});

test("skill tracker: cdText: 1:45, 59, 1", () => {
  assert.equal(cdText(104_500), "1:45");
  assert.equal(cdText(60_000), "1:00");
  assert.equal(cdText(59_001), "1:00");
  assert.equal(cdText(59_000), "59");
  assert.equal(cdText(1), "1");
  assert.equal(cdText(0), "");
});

test("skill tracker: cleanSkillTracker drops picks not seen and malformed entries, keeps MAX_SEEN newest", () => {
  assert.deepEqual(cleanSkillTracker(undefined), {});
  assert.deepEqual(cleanSkillTracker([1]), {});
  const seen: Record<string, unknown> = { "5": { name: "X", cdMs: 1000, lastMs: 5 }, bad: { name: "Y", cdMs: 1, lastMs: 1 }, "6": { name: 3 } };
  assert.deepEqual(cleanSkillTracker({ a: { seen, picked: [5, 6, 7, "5"] }, b: "no" }), { a: { seen: { "5": { name: "X", cdMs: 1000, lastMs: 5 } }, picked: [5] } });
  const many = Object.fromEntries(Array.from({ length: MAX_SEEN + 5 }, (_, i) => [String(i + 1), { name: "S", cdMs: 1000, lastMs: i }]));
  const kept = cleanSkillTracker({ a: { seen: many, picked: [1, MAX_SEEN + 5] } }).a;
  assert.equal(Object.keys(kept.seen).length, MAX_SEEN);
  assert.deepEqual(kept.picked, [MAX_SEEN + 5]);
});

test("skill tracker: picksOf gives the picked skills in order, with their name and icon", () => {
  const l: SkillList = { seen: { "1": { name: "Taunt", cdMs: 1, lastMs: 1 }, "2": { name: "Banner", icon: "I", cdMs: 1, lastMs: 1 } }, picked: [2, 1, 3] };
  assert.deepEqual(picksOf(l), [{ skill: 2, name: "Banner", icon: "I" }, { skill: 1, name: "Taunt" }]);
  assert.deepEqual(picksOf(undefined), []);
});

// The skill id carries the specializations equipped (12450040 = Battlefield Banner with spec 4): changing them changes
// the id the game sends. A pick made before the change must keep tracking the skill.
test("skill tracker: another specialization is the same skill: the newer id replaces the older and the pick follows", () => {
  const lists: Record<string, SkillList> = {};
  takeCasts(lists, "A", [banner]);
  togglePick(lists.a, 12450040);
  const respecced: Cooldown = { ...banner, skill: 12450030, castMs: 90_000, cdMs: 50_000 };
  assert.equal(takeCasts(lists, "A", [respecced]), true);
  assert.deepEqual(Object.keys(lists.a.seen), ["12450030"]);
  assert.deepEqual(lists.a.picked, [12450030]);
  assert.equal(takeCasts(lists, "A", [banner]), false, "the older cast, still in the meter's list, changes nothing");
  assert.deepEqual(Object.keys(lists.a.seen), ["12450030"]);
});

test("skill tracker: castOf finds the newest cast of the skill under any specialization", () => {
  const old: Cooldown = { ...banner, skill: 12450040, castMs: 10_000 };
  const now: Cooldown = { ...banner, skill: 12450030, castMs: 90_000 };
  assert.equal(castOf([old, now], 12450040), now);
  assert.equal(castOf([now, old], 12450030), now);
  assert.equal(castOf([old], 12120040), undefined, "Taunt is another skill");
  assert.equal(skillBase(12011230), 1201);
  assert.equal(skillBase(3_012_345), 3_012_345, "not a class skill: its own id");
});

test("skill tracker: cleanSkillTracker merges a skill saved under several specializations", () => {
  const got = cleanSkillTracker({ a: { seen: {
    "12450040": { name: "Battlefield Banner", cdMs: 52_250, lastMs: 10_000 },
    "12450030": { name: "Battlefield Banner", cdMs: 50_000, lastMs: 90_000 },
    "12120040": { name: "Taunt", cdMs: 21_750, lastMs: 5_000 },
  }, picked: [12450040, 12120040, 12450030] } });
  assert.deepEqual(Object.keys(got.a.seen).sort(), ["12120040", "12450030"]);
  assert.deepEqual(got.a.picked, [12450030, 12120040]);
});

// Buffs (2026-12-16, buff-timers.plan.md): the meter's timed buffs on you, one entry per name, picked with the skills.
const frenzy: BuffTimer = { abnormal: 10000008, name: "Frenzy", icon: "ICON_BUFF", endMs: 20_000, lengthMs: 10_000, stacks: 1 };

test("skill tracker: takeBuffs files a buff once by name and saves only on news", () => {
  const lists: Record<string, SkillList> = {};
  assert.equal(takeBuffs(lists, "A", [frenzy]), true);
  const key = String(buffKey("Frenzy"));
  assert.ok(isBuff(+key) && +key >= BUFF_ID);
  assert.deepEqual(lists.a.buffs, { [key]: { name: "Frenzy", icon: "ICON_BUFF", lengthMs: 10_000, lastMs: 20_000 } });
  // Another id of the same buff (another spec), renewed: the same entry, no save; a length only from a fresh add.
  assert.equal(takeBuffs(lists, "A", [{ ...frenzy, abnormal: 10000015, endMs: 25_000, lengthMs: null }]), false);
  assert.equal(lists.a.buffs![key].lastMs, 25_000);
  assert.equal(takeBuffs(lists, "A", [{ ...frenzy, lengthMs: 12_000, endMs: 40_000 }]), true, "a new length is news");
  assert.equal(buffKey(" frenzy "), buffKey("Frenzy"));
  assert.notEqual(buffKey("Frenzy"), buffKey("Executor"));
});

test("skill tracker: picks hold skills and buffs in one order, and a buff pick survives casts and a reload", () => {
  const lists: Record<string, SkillList> = {};
  takeCasts(lists, "A", [banner]);
  takeBuffs(lists, "A", [frenzy]);
  togglePick(lists.a, buffKey("Frenzy"));
  togglePick(lists.a, 12450040);
  assert.deepEqual(picksOf(lists.a), [
    { skill: buffKey("Frenzy"), name: "Frenzy", icon: "ICON_BUFF" },
    { skill: 12450040, name: "Battlefield Banner", icon: "ICON_TE_SKILL_14" },
  ]);
  takeCasts(lists, "A", [{ ...banner, castMs: 99_000, cdMs: 50_000 }]);
  assert.deepEqual(lists.a.picked, [buffKey("Frenzy"), 12450040]);
  const back = cleanSkillTracker(JSON.parse(JSON.stringify(lists)));
  assert.deepEqual(back.a.picked, [buffKey("Frenzy"), 12450040]);
});

test("skill tracker: cleanSkillTracker keeps buffs and drops bad ones; old saves have none", () => {
  const k = String(buffKey("Frenzy"));
  const got = cleanSkillTracker({ a: { seen: {}, buffs: { [k]: { name: "Frenzy", lengthMs: 10_000, lastMs: 5 }, "x": { name: "Bad" }, "7": { lengthMs: 1 } }, picked: [+k] } });
  assert.deepEqual(got.a.buffs, { [k]: { name: "Frenzy", lengthMs: 10_000, lastMs: 5 } });
  assert.deepEqual(got.a.picked, [+k]);
  assert.equal(cleanSkillTracker({ a: { seen: {}, picked: [] } }).a.buffs, undefined);
});

test("skill tracker: buffOf finds the buff of a pick by name, any id", () => {
  const other: BuffTimer = { ...frenzy, abnormal: 18038601, endMs: 30_000, stacks: 2 };
  assert.equal(buffOf([frenzy, other], buffKey("Frenzy")), other, "the latest end");
  assert.equal(buffOf([frenzy], buffKey("Executor")), undefined);
});

test("skill tracker: two timers of one name in one update are one entry (longest length, first icon): no save loop", () => {
  const lists: Record<string, SkillList> = {};
  const a: BuffTimer = { ...frenzy, abnormal: 10000008, icon: "I1", lengthMs: 8_000 };
  const b: BuffTimer = { ...frenzy, abnormal: 10000015, icon: "I2", lengthMs: 10_000 };
  assert.equal(takeBuffs(lists, "A", [a, b]), true);
  assert.deepEqual(lists.a.buffs![String(buffKey("Frenzy"))], { name: "Frenzy", icon: "I1", lengthMs: 10_000, lastMs: 20_000 });
  assert.equal(takeBuffs(lists, "A", [a, b]), false, "the same update again saves nothing");
  assert.equal(takeBuffs(lists, "A", [b, a]), false, "nor in the other order");
});

// 2026-12-19: the Buffs section's groups and search (buff-groups.plan.md).
test("skill tracker: a buff's group from the meter's kind; older saves and unknown kinds are Other", () => {
  assert.equal(buffGroup("class"), "class");
  for (const k of ["scroll", "food", "potion"]) assert.equal(buffGroup(k), "consumable");
  for (const k of ["buff", undefined, "weird"]) assert.equal(buffGroup(k), "other");
  const lists: Record<string, SkillList> = {};
  takeBuffs(lists, "A", [{ ...frenzy, name: "Executor", kind: "class" }]);
  assert.equal(lists.a.buffs![String(buffKey("Executor"))].kind, "class");
  assert.equal(takeBuffs(lists, "A", [{ ...frenzy, name: "Executor", kind: "class" }]), false, "same kind: no save");
  // A buff seen before kinds (no kind kept) takes one when seen again: saved once.
  delete lists.a.buffs![String(buffKey("Executor"))].kind;
  assert.equal(takeBuffs(lists, "A", [{ ...frenzy, name: "Executor", kind: "class" }]), true);
  const back = cleanSkillTracker(JSON.parse(JSON.stringify(lists)));
  assert.equal(back.a.buffs![String(buffKey("Executor"))].kind, "class");
  const bad = cleanSkillTracker({ a: { seen: {}, buffs: { [String(buffKey("X"))]: { name: "X", lengthMs: 1, lastMs: 1, kind: 5 } }, picked: [] } });
  assert.equal(bad.a.buffs![String(buffKey("X"))].kind, undefined);
});

test("skill tracker: filterBuffs keeps names containing the text (any case) and every ticked one", () => {
  const all = [{ id: 1, name: "Executor" }, { id: 2, name: "Frenzy" }, { id: 3, name: "Food: Steak" }];
  assert.deepEqual(filterBuffs(all, "", []).map((b) => b.id), [1, 2, 3]);
  assert.deepEqual(filterBuffs(all, " exec ", []).map((b) => b.id), [1]);
  assert.deepEqual(filterBuffs(all, "FRE", [3]).map((b) => b.id), [2, 3], "ticked ones stay");
});

test("skill tracker: a name with class and other ids is Class, and stays Class (review 2026-12-19: Punishment, Slow…)", () => {
  const lists: Record<string, SkillList> = {};
  const other: BuffTimer = { ...frenzy, name: "Punishment", abnormal: 10000020, kind: "buff" };
  const cls: BuffTimer = { ...frenzy, name: "Punishment", abnormal: 120900001, kind: "class" };
  takeBuffs(lists, "A", [other, cls]);
  const key = String(buffKey("Punishment"));
  assert.equal(lists.a.buffs![key].kind, "class", "any class id wins in one update");
  assert.equal(takeBuffs(lists, "A", [other]), false, "only the other id later: still Class, no save");
  assert.equal(lists.a.buffs![key].kind, "class");
});

test("takeBuffs keeps Judgment Damage Stacks apart from Judgment, both Class", () => {
  const lists: Record<string, SkillList> = {};
  const stacks: BuffTimer = { abnormal: 122400301, name: "Judgment Damage Stacks", icon: null, endMs: 9_690, lengthMs: 3_000, stacks: 4, kind: "class" };
  const other: BuffTimer = { abnormal: 122400501, name: "Judgment", icon: null, endMs: 9_690, lengthMs: 3_000, stacks: 1, kind: "class" };
  takeBuffs(lists, "A", [stacks, other]);
  const seen = lists.a.buffs!;
  assert.notEqual(buffKey("Judgment Damage Stacks"), buffKey("Judgment"));
  assert.equal(seen[buffKey("Judgment Damage Stacks")].name, "Judgment Damage Stacks");
  assert.equal(seen[buffKey("Judgment")].name, "Judgment");
  assert.deepEqual([seen[buffKey("Judgment Damage Stacks")].kind, seen[buffKey("Judgment")].kind], ["class", "class"]);
});
