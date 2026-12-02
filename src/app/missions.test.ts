// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData } from "../domain/save-file.ts";
import type { MeterMissions } from "../domain/missions.ts";
import { ABYSS_COMMANDS, cleanDutyRewards, cleanMissionMarks, COMMANDS, KINA_CAP } from "../domain/missions.ts";
import { patchTasks, seedTasks } from "../domain/seed.ts";
import { popUndo } from "../domain/undo.ts";
import { takeMissions } from "./missions.ts";

const NOW = Date.UTC(2026, 11, 2, 11, 30); // 12:30 in Berlin
const REFRESH = Date.UTC(2026, 11, 3, 7);  // the board's next refresh
const board = (redeemed: number, owner: string | null = "Main", refreshMs = REFRESH) => ({ owner, accepted: 5, redeemed, refreshMs, atMs: NOW });
const none = (): MeterMissions => ({ board: null, redeems: [], purchases: [], kina: null });

function setup() {
  const data = defaultData();
  return { data, charId: data.characters[0].id, name: data.characters[0].name };
}
// The command tasks by name: their seed ids moved when the Season Quests rows went (seed v6).
const ABYSS = seedTasks().find((t) => t.name === ABYSS_COMMANDS)!.id, CMD = seedTasks().find((t) => t.name === COMMANDS)!.id;
const count = (data: ReturnType<typeof defaultData>, charId: string, id: string, i = 0) => data.progress[charId]?.[id]?.counts?.[i] ?? 0;

test("a higher board count steps the duty task; the same board again changes nothing", () => {
  const { data, charId, name } = setup();
  assert.equal(name, "Main");
  const r = takeMissions(data, { ...none(), board: board(2) }, charId, name, NOW);
  assert.deepEqual(r.ticked.map((t) => t.id), ["daily-1"]);
  assert.equal(count(data, charId, "daily-1"), 2);
  assert.equal(takeMissions(data, { ...none(), board: board(2) }, charId, name, NOW + 200).ticked.length, 0);
  assert.equal(count(data, charId, "daily-1"), 2);
  takeMissions(data, { ...none(), board: board(3) }, charId, name, NOW + 400);
  assert.equal(count(data, charId, "daily-1"), 3);
});

test("an undo of the game's tick stays undone", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), board: board(1) }, charId, name, NOW);
  popUndo(data, charId);
  assert.equal(count(data, charId, "daily-1"), 0);
  takeMissions(data, { ...none(), board: board(1) }, charId, name, NOW + 200);
  assert.equal(count(data, charId, "daily-1"), 0);
});

test("a board past its refresh, another character's or none is not taken", () => {
  const { data, charId, name } = setup();
  assert.equal(takeMissions(data, { ...none(), board: board(4, "Main", NOW - 1) }, charId, name, NOW).ticked.length, 0);
  assert.equal(takeMissions(data, { ...none(), board: board(4, "Alt") }, charId, name, NOW).ticked.length, 0);
  assert.equal(takeMissions(data, null, charId, name, NOW).ticked.length, 0);
  assert.equal(count(data, charId, "daily-1"), 0);
});

test("a new cycle counts from 0 again; never above the goal", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), board: board(5) }, charId, name, NOW);
  data.progress[charId]["daily-1"] = { done: false, counts: [0] }; // the app's daily reset
  takeMissions(data, { ...none(), board: board(1, "Main", REFRESH + 86_400_000) }, charId, name, REFRESH + 1000);
  assert.equal(count(data, charId, "daily-1"), 1);
  takeMissions(data, { ...none(), board: board(9, "Main", REFRESH + 86_400_000) }, charId, name, REFRESH + 2000);
  assert.equal(count(data, charId, "daily-1"), 5);
});

test("rewards summed per week, each redeem once", () => {
  const { data, charId, name } = setup();
  const redeems = [
    { owner: "Main", kind: "duty" as const, instance: 429, atMs: NOW, gains: [{ code: 930100001, amount: 58_000 }, { code: 503700033, amount: 1 }] },
    { owner: "Main", kind: "command" as const, instance: 435, atMs: NOW + 1000, gains: [{ code: 930100001, amount: 50_000 }] },
    { owner: "Alt", kind: "duty" as const, instance: 1, atMs: NOW + 2000, gains: [{ code: 930100001, amount: 9 }] },
  ];
  takeMissions(data, { ...none(), redeems }, charId, name, NOW + 3000);
  takeMissions(data, { ...none(), redeems }, charId, name, NOW + 3200);
  const [w] = data.dutyRewards.Main;
  assert.deepEqual({ duties: w.duties, commands: w.commands, gains: w.gains }, { duties: 1, commands: 1, gains: { 930100001: 108_000, 503700033: 1 } });
});

test("older weeks are dropped past five", () => {
  const { data, charId, name } = setup();
  const WEEK = 7 * 86_400_000;
  const redeems = [0, 1, 2, 3, 4, 5, 6].map((k) => ({ owner: "Main", kind: "duty" as const, instance: k, atMs: NOW - k * WEEK, gains: [] }));
  takeMissions(data, { ...none(), redeems: redeems.reverse() }, charId, name, NOW + 1000);
  assert.equal(data.dutyRewards.Main.length, 5);
  assert.ok(data.dutyRewards.Main[0].weekMs > data.dutyRewards.Main[4].weekMs, "newest first");
});

test("a command purchase steps its goal by the count; other goods are ignored", () => {
  const { data, charId, name } = setup();
  const purchases = [
    { owner: "Main", merchant: 26771, goods: 0x0de399fd, count: 2, atMs: NOW },
    { owner: "Main", merchant: 19321, goods: 0x0e4e69c0, count: 1, atMs: NOW },
    { owner: "Main", merchant: 1, goods: 123, count: 4, atMs: NOW },
  ];
  const r = takeMissions(data, { ...none(), purchases }, charId, name, NOW + 100);
  assert.deepEqual(r.ticked.map((t) => t.id).sort(), [ABYSS, CMD].sort());
  assert.equal(count(data, charId, CMD), 2);
  assert.deepEqual([0, 1, 2, 3].map((i) => count(data, charId, ABYSS, i)), [0, 0, 0, 1]);
  takeMissions(data, { ...none(), purchases }, charId, name, NOW + 200);
  assert.equal(count(data, charId, CMD), 2, "each purchase once");
});

test("the Kina count is kept; at the cap the task is ticked once and said", () => {
  const { data, charId, name } = setup();
  const kina = (amount: number) => ({ owner: "Main", amount, gameMs: NOW, atMs: NOW });
  takeMissions(data, { ...none(), board: board(0), kina: kina(8_776) }, charId, name, NOW);
  assert.equal(data.missionMarks.Main.kina?.amount, 8_776);
  const r = takeMissions(data, { ...none(), board: board(0), kina: kina(KINA_CAP) }, charId, name, NOW + 100);
  assert.equal(r.capReached, true);
  assert.equal(data.progress[charId]["daily-2"].done, true);
  data.progress[charId]["daily-2"].done = false; // the player unticks it
  const again = takeMissions(data, { ...none(), board: board(0), kina: kina(KINA_CAP + 5) }, charId, name, NOW + 200);
  assert.equal(again.capReached, false);
  assert.equal(data.progress[charId]["daily-2"].done, false);
});

test("a deleted task is left alone", () => {
  const { data, charId, name } = setup();
  data.tasks = data.tasks.filter((t) => t.id !== "daily-1");
  assert.equal(takeMissions(data, { ...none(), board: board(2) }, charId, name, NOW).ticked.length, 0);
});

test("seed v5: the command tasks get their goals; a v4 save too", () => {
  const seeded = seedTasks();
  assert.deepEqual(seeded.find((t) => t.id === ABYSS)!.goals!.map((g) => [g.label, g.target]), [["Grey", 5], ["Green", 5], ["Blue", 5], ["Gold", 5]]);
  assert.deepEqual(seeded.find((t) => t.id === CMD)!.goals!.map((g) => g.target), [12]);
  const v4 = seeded.map((t) => (t.id === ABYSS || t.id === CMD ? { ...t, goals: undefined } : t));
  const patched = patchTasks(v4, 4);
  assert.equal(patched.find((t) => t.id === ABYSS)!.goals!.length, 4);
  assert.equal(patched.find((t) => t.id === CMD)!.goals![0].target, 12);
});

test("the saved rewards and marks are cleaned", () => {
  assert.deepEqual(cleanDutyRewards({ Main: [{ weekMs: 1, duties: 2, commands: 0, gains: { 930100001: 5, x: 3, 7: "a" } }, null], "": [] }),
    { Main: [{ weekMs: 1, duties: 2, commands: 0, gains: { 930100001: 5 } }] });
  assert.deepEqual(cleanMissionMarks({ Main: { refreshMs: 1, redeemed: 2, redeemMs: 3, buyMs: 4, kina: { amount: "x" } }, Bad: { refreshMs: 1 } }),
    { Main: { refreshMs: 1, redeemed: 2, redeemMs: 3, buyMs: 4 } });
});

test("review: a duty ticked by hand isn't counted again; the game's count is the floor", () => {
  const { data, charId, name } = setup();
  data.progress[charId] = { "daily-1": { done: false, counts: [2] } };
  takeMissions(data, { ...none(), board: board(2) }, charId, name, NOW);
  assert.equal(count(data, charId, "daily-1"), 2);
  takeMissions(data, { ...none(), board: board(3) }, charId, name, NOW + 100);
  assert.equal(count(data, charId, "daily-1"), 3);
});

test("review: the command tasks are found by name in an older save's ids", () => {
  const { data, charId, name } = setup();
  // A save from before 2026-11-04: the command tasks at weekly-28 / weekly-29, another task at the id the seed gives them now.
  data.tasks = data.tasks.map((t) => t.id === ABYSS ? { ...t, id: "weekly-28" } : t.id === CMD ? { ...t, id: "weekly-29" } : t);
  data.tasks.push({ id: CMD, cadence: "weekly", category: "Buy", name: "Soul Codex (Nightmare Shop)", enabled: true, order: 99, goals: [{ target: 3 }] });
  takeMissions(data, { ...none(), purchases: [{ owner: "Main", merchant: 26771, goods: 0x0de399fd, count: 2, atMs: NOW }] }, charId, name, NOW + 100);
  assert.equal(count(data, charId, "weekly-29"), 2);
  assert.equal(count(data, charId, CMD), 0);
});

test("review: one purchase of four rarities is one undo step", () => {
  const { data, charId, name } = setup();
  const purchases = [0xbd, 0xbe, 0xbf, 0xc0].map((x) => ({ owner: "Main", merchant: 19321, goods: 0x0e4e6900 + x, count: 1, atMs: NOW }));
  takeMissions(data, { ...none(), purchases }, charId, name, NOW + 100);
  popUndo(data, charId);
  assert.deepEqual([0, 1, 2, 3].map((i) => count(data, charId, ABYSS, i)), [0, 0, 0, 0]);
});

test("review: yesterday's Kina count read after the refresh isn't today's", () => {
  const { data, charId, name } = setup();
  const before = Date.UTC(2026, 11, 3, 6, 30), after = Date.UTC(2026, 11, 3, 7, 5);
  const r = takeMissions(data, { ...none(), board: board(0, "Main", Date.UTC(2026, 11, 4, 7)), kina: { owner: "Main", amount: KINA_CAP, gameMs: before, atMs: before } }, charId, name, after);
  assert.equal(r.capReached, false);
  assert.equal(data.progress[charId]?.["daily-2"]?.done ?? false, false);
});

test("review: seed v5 finds the command tasks by name in an older save", () => {
  const old = seedTasks().map((t) => (t.name.includes("Command") ? { ...t, goals: undefined, id: t.id === ABYSS ? "old-abyss" : "old-algard" } : t));
  const patched = patchTasks(old, 1);
  assert.equal(patched.find((t) => t.id === "old-abyss")!.goals!.length, 4);
  assert.equal(patched.find((t) => t.id === "old-algard")!.goals![0].target, 12);
});

// ── Weekly shops (weekly-auto F1) ──────────────────────────────────────────────────────────────────────
const RESET = Date.UTC(2026, 11, 9, 7); // the Wind Breeze shop's "week ends" (2026-12-09 07:00 UTC)
const WEEK = Date.UTC(2026, 11, 2, 7);  // this week's start (config: Wednesday 07:00 UTC)
const seeded = (name: string) => seedTasks().find((t) => t.name === name)!.id;
const wind = (goods: number, bought: number, atMs = NOW, resetMs = RESET) =>
  ({ owner: "Main", shop: 0, goods, bought, buys: [] as [number, number][], listMs: atMs, resetMs, atMs });
const merchant = (goods: number, bought: number, sinceList: number, listMs: number, atMs = NOW, buys: [number, number][] = sinceList ? [[atMs, sinceList]] : []) =>
  ({ owner: "Main", shop: 990_001, goods, bought, buys, listMs, resetMs: 0, atMs });

test("a Wind Breeze total sets its goal; a list catches up; the same total again changes nothing", () => {
  const { data, charId, name } = setup();
  const odyle = seeded("Odyle Energy (Wind Breeze Shop)");
  const r = takeMissions(data, { ...none(), shop: [wind(1210, 12), wind(1209, 1)] }, charId, name, NOW);
  assert.deepEqual(r.ticked.map((t) => t.id), [odyle]);
  assert.deepEqual([0, 1].map((i) => count(data, charId, odyle, i)), [12, 1]);
  assert.equal(takeMissions(data, { ...none(), shop: [wind(1210, 12), wind(1209, 1)] }, charId, name, NOW + 200).ticked.length, 0);
  // Soul Crystal bought while the companion was off: the shop's list on opening says 5.
  takeMissions(data, { ...none(), shop: [wind(1172, 5)] }, charId, name, NOW + 400);
  assert.equal(count(data, charId, seeded("Soul Crystal (Wind Breeze Shop)")), 5);
});

test("an undo stays: the game's same total doesn't count again", () => {
  const { data, charId, name } = setup();
  const odyle = seeded("Odyle Energy (Wind Breeze Shop)");
  takeMissions(data, { ...none(), shop: [wind(1210, 3)] }, charId, name, NOW);
  popUndo(data, charId);
  assert.equal(count(data, charId, odyle), 0);
  takeMissions(data, { ...none(), shop: [wind(1210, 3)] }, charId, name, NOW + 200);
  assert.equal(count(data, charId, odyle), 0, "undone stays undone");
  takeMissions(data, { ...none(), shop: [wind(1210, 4)] }, charId, name, NOW + 400);
  assert.equal(count(data, charId, odyle), 4, "a new purchase: the game's total");
});

test("never below the player's own count", () => {
  const { data, charId, name } = setup();
  const soul = seeded("Soul Crystal (Wind Breeze Shop)");
  data.progress[charId] = { [soul]: { done: false, counts: [8] } };
  takeMissions(data, { ...none(), shop: [wind(1172, 5)] }, charId, name, NOW);
  assert.equal(count(data, charId, soul), 8);
});

test("last week's totals are ignored", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), shop: [wind(1172, 5, WEEK - 3_600_000, WEEK), merchant(0x1ddce245, 9, 0, WEEK - 3_600_000, WEEK - 3_600_000)] }, charId, name, NOW);
  assert.equal(count(data, charId, seeded("Soul Crystal (Wind Breeze Shop)")), 0);
  assert.equal(count(data, charId, seeded("Lesser Abyssal Manastone (Abyss Shop)")), 0);
  // A purchase this week on top of last week's list: only what was bought since the list.
  takeMissions(data, { ...none(), shop: [merchant(0x1ddce245, 11, 2, WEEK - 3_600_000, NOW)] }, charId, name, NOW);
  assert.equal(count(data, charId, seeded("Lesser Abyssal Manastone (Abyss Shop)")), 2);
});

test("Potential Stone fills Must, then Extra; unknown goods ignored", () => {
  const { data, charId, name } = setup();
  const stone = seeded("Potential Stone (Abyss Shop)");
  takeMissions(data, { ...none(), shop: [merchant(0x1ddce259, 3, 0, NOW), merchant(0x12345678, 4, 0, NOW)] }, charId, name, NOW);
  assert.deepEqual([0, 1].map((i) => count(data, charId, stone, i)), [2, 1]);
  assert.deepEqual(Object.keys(data.progress[charId]), [stone]);
});

test("a restart counts nothing twice: the marks are in the save", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), shop: [wind(1210, 2)] }, charId, name, NOW);
  const saved = cleanMissionMarks(JSON.parse(JSON.stringify(data.missionMarks)));
  assert.deepEqual(saved.Main.shop, { weekMs: WEEK, totals: { "0:1210": 2 } });
  popUndo(data, charId);
  data.missionMarks = saved;
  takeMissions(data, { ...none(), shop: [wind(1210, 2)] }, charId, name, NOW + 60_000);
  assert.equal(count(data, charId, seeded("Odyle Energy (Wind Breeze Shop)")), 0);
});

// ── Runs (weekly-auto F2) ──────────────────────────────────────────────────────────────────────────────
import { runTask } from "../domain/missions.ts";
const run = (event: number, name: string, atMs = NOW) => ({ owner: "Main", event, name, atMs });
function withGoals(data: ReturnType<typeof defaultData>) {
  for (const [n, target] of [["Daily Dungeon", 14], ["Nightmare Tickets", 14], ["Ascension Trial", 3]] as const)
    data.tasks.find((t) => t.cadence === "weekly" && t.name === n)!.goals = [{ target }];
}

test("each kind of run counts its task once", () => {
  const { data, charId, name } = setup();
  withGoals(data);
  const runs = [run(12479, "BossChallenge_MapEvent"), run(12727, "Dungeon_Awaken_001_04_MapEvent"),
    run(14026, "DungeonWave_0001_MapEvent", NOW + 1), run(14147, "Dungeon_Daily_0002_MapEvent", NOW + 2)];
  const r = takeMissions(data, { ...none(), runs }, charId, name, NOW + 10);
  assert.deepEqual(r.ticked.map((t) => t.name).sort(), ["Ascension Trial", "Daily Dungeon", "Nightmare Tickets"]);
  assert.equal(count(data, charId, seeded("Daily Dungeon")), 2);
  assert.equal(count(data, charId, seeded("Nightmare Tickets")), 1);
  takeMissions(data, { ...none(), runs }, charId, name, NOW + 20);
  assert.equal(count(data, charId, seeded("Daily Dungeon")), 2, "the same runs again count nothing");
});

test("Sub, Prepare and Shugo events are no run for a task", () => {
  for (const n of ["Dungeon_Awaken_001_04_Sub_MapEvent", "DungeonWave_0001_Sub_MapEvent", "SF_Masquerade_01_D_Prepare_MapEvent", "SF_Masquerade_01_D_MapEvent", "DaevaHunter_D1_1_MapEvent"])
    assert.equal(runTask(n), null, n);
  assert.equal(runTask("BossChallenge_MapEvent"), "Nightmare Tickets");
});

test("a new week counts from 0: last week's runs stay out", () => {
  const { data, charId, name } = setup();
  withGoals(data);
  takeMissions(data, { ...none(), runs: [run(1, "Dungeon_Daily_0002_MapEvent", WEEK - 60_000)] }, charId, name, NOW);
  assert.equal(count(data, charId, seeded("Daily Dungeon")), 0);
});

// ── Attempts left and Shugo keys used (weekly-auto F3) ─────────────────────────────────────────────────
import { attemptTask, cleanMissionMarks as clean } from "../domain/missions.ts";
const att = (content: number, base: number | null, bonus: number | null, owner: string | null = "Main", msLeft: number | null = null) =>
  ({ owner, content, base, bonus, msLeft, atMs: NOW });
const keysTask = (data: ReturnType<typeof defaultData>) => data.tasks.find((t) => t.name === "Shugo Keys")!;

test("a drop of the Shugo keys counts keys used; a rise doesn't; the first reading only marks", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), attempts: [att(1, 5, 16)] }, charId, name, NOW);
  assert.equal(count(data, charId, keysTask(data).id), 0, "first reading: mark only");
  const r = takeMissions(data, { ...none(), attempts: [att(1, 4, 16)] }, charId, name, NOW + 200);
  assert.deepEqual(r.ticked.map((t) => t.name), ["Shugo Keys"]);
  assert.equal(count(data, charId, keysTask(data).id), 1);
  takeMissions(data, { ...none(), attempts: [att(1, 4, 16)] }, charId, name, NOW + 400);
  takeMissions(data, { ...none(), attempts: [att(1, 7, 16)] }, charId, name, NOW + 600); // the daily +3
  assert.equal(count(data, charId, keysTask(data).id), 1);
  takeMissions(data, { ...none(), attempts: [att(1, 7, 15)] }, charId, name, NOW + 800); // a bonus key
  assert.equal(count(data, charId, keysTask(data).id), 2);
});

test("attempts are kept per character name for the task rows; another character's are not taken", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), attempts: [att(101, 12, 24), att(13, null, null, "Main", 10_800_000), att(4, 3, null, "Alt")] }, charId, name, NOW);
  const saved = clean(JSON.parse(JSON.stringify(data.missionMarks))).Main.attempts!;
  assert.deepEqual(saved["101"], { base: 12, bonus: 24, atMs: NOW });
  assert.deepEqual(saved["13"], { msLeft: 10_800_000, atMs: NOW });
  assert.equal(saved["4"], undefined);
  assert.equal(attemptTask(80_000_001), "Ascension Trial");
  assert.equal(attemptTask(999), null);
});

test("review: on last week's list, only this week's purchases count", () => {
  const { data, charId, name } = setup();
  // Tuesday: list read, 2 bought; Wednesday after the reset: 1 more, no new list.
  takeMissions(data, { ...none(), shop: [merchant(0x1ddce245, 3, 0, WEEK - 86_400_000, NOW, [[WEEK - 3_600_000, 2], [NOW, 1]])] }, charId, name, NOW);
  assert.equal(count(data, charId, seeded("Lesser Abyssal Manastone (Abyss Shop)")), 1);
});

test("review: a Potential Stone purchase is one undo step", () => {
  const { data, charId, name } = setup();
  const stone = seeded("Potential Stone (Abyss Shop)");
  takeMissions(data, { ...none(), shop: [merchant(0x1ddce259, 3, 0, NOW)] }, charId, name, NOW);
  popUndo(data, charId);
  assert.deepEqual([0, 1].map((i) => count(data, charId, stone, i)), [0, 0]);
});

test("review: a field the game left out is 0 (the last bonus key used counts)", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), attempts: [att(1, 4, 1)] }, charId, name, NOW);
  takeMissions(data, { ...none(), attempts: [att(1, 4, null)] }, charId, name, NOW + 200);
  assert.equal(count(data, charId, keysTask(data).id), 1);
  assert.deepEqual(data.missionMarks.Main.attempts!["1"], { base: 4, bonus: 0, atMs: NOW });
});

test("review: keys used after a daily refill the companion didn't see still count (+3 a day, at most 21)", () => {
  const { data, charId, name } = setup();
  const DAY = 86_400_000;
  data.missionMarks.Main = { refreshMs: 0, redeemed: 0, redeemMs: 0, buyMs: 0, attempts: { 1: { base: 5, bonus: 0, atMs: NOW - DAY } } };
  takeMissions(data, { ...none(), attempts: [{ ...att(1, 7, null), atMs: NOW }] }, charId, name, NOW);
  assert.equal(count(data, charId, keysTask(data).id), 1, "5 + 3 = 8, then 7: one key");
  data.missionMarks.Main.attempts!["1"] = { base: 20, bonus: 0, atMs: NOW - 2 * DAY };
  takeMissions(data, { ...none(), attempts: [{ ...att(1, 20, null), atMs: NOW + 1 }] }, charId, name, NOW + 1);
  assert.equal(count(data, charId, keysTask(data).id), 2, "capped at 21: 21 → 20");
});

// ── Morph Odyle (weekly-auto additions) ────────────────────────────────────────────────────────────────
test("a Morph craft sets the Morph Odyle goals, not the Content task of the same name", () => {
  const { data, charId, name } = setup();
  const morph = data.tasks.find((t) => t.category === "Morph" && t.name === "Odyle Energy")!;
  const content = data.tasks.find((t) => t.category === "Content" && t.name === "Odyle Energy")!;
  const craft = (recipe: number, bought: number) => ({ owner: "Main", shop: 1, goods: recipe, bought, buys: [] as [number, number][], listMs: NOW, resetMs: 0, atMs: NOW });
  takeMissions(data, { ...none(), shop: [craft(32_070_001, 2), craft(32_070_002, 2)] }, charId, name, NOW);
  assert.deepEqual([0, 1].map((i) => count(data, charId, morph.id, i)), [2, 2]);
  assert.equal(data.progress[charId][content.id], undefined);
});

// ── Chaotic Outer Reshanta countdown (weekly-auto additions) ───────────────────────────────────────────
import { chaoticLeft } from "../domain/missions.ts";
import { settleChaotic } from "./missions.ts";

test("Chaotic's time left counts down while inside, from the game's last number", () => {
  const kept = { msLeft: 3 * 3_600_000, atMs: NOW };
  assert.equal(chaoticLeft(kept, null, NOW + 600_000), 3 * 3_600_000, "outside: it stays");
  assert.equal(chaoticLeft(kept, NOW, NOW + 600_000), 3 * 3_600_000 - 600_000, "inside since the game said it");
  assert.equal(chaoticLeft(kept, NOW - 60_000, NOW + 60_000), 3 * 3_600_000 - 60_000, "inside from before: from the game's time");
  assert.equal(chaoticLeft(kept, NOW, NOW + 4 * 3_600_000), 0, "never below 0");
  assert.equal(chaoticLeft(undefined, NOW, NOW), null);
});

test("leaving the map or closing the game keeps the time left", () => {
  const { data, charId, name } = setup();
  takeMissions(data, { ...none(), attempts: [att(13, null, null, "Main", 3 * 3_600_000)] }, charId, name, NOW);
  assert.equal(settleChaotic(data, "Main", NOW, NOW + 11 * 60_000), true);
  assert.deepEqual(data.missionMarks.Main.attempts!["13"], { msLeft: 3 * 3_600_000 - 11 * 60_000, atMs: NOW + 11 * 60_000 });
  assert.equal(settleChaotic(data, "Nobody", NOW, NOW + 1), false);
});
