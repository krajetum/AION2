// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultData, normalize } from "./save-file.ts";
import { patchTasks, SEED_VERSION, seedTasks } from "./seed.ts";
import type { Task } from "./types.ts";

test("save file: a save from before 2026-11-04 gets the Sanctuary on and Chaotic Outer Reshanta, once", () => {
  const old: Task[] = [
    { id: "weekly-8", cadence: "weekly", category: "Content", name: "Abyss Siege + Corridors", enabled: true, order: 8 },
    { id: "weekly-9", cadence: "weekly", category: "Content", name: "Sanctuary", enabled: false, order: 9, note: "Not in the game yet" },
    { id: "weekly-10", cadence: "weekly", category: "Season Quests", name: "Battlefield", enabled: true, order: 10 },
  ];
  const d = normalize({ version: 1, tasks: old, characters: [{ id: "c", name: "Main" }] });
  assert.equal(d.version, SEED_VERSION);
  const sanctuary = d.tasks.find((t) => t.name === "Sanctuary")!;
  assert.ok(sanctuary.enabled && sanctuary.note?.includes("Ludra"));
  const outer = d.tasks.find((t) => t.name === "Chaotic Outer Reshanta")!;
  assert.equal(outer.id, "weekly-outer-reshanta");
  assert.ok(outer.order > 9 && outer.order < 10);
  // Deleted afterwards: not added again.
  const again = normalize({ ...d, tasks: d.tasks.filter((t) => t.id !== outer.id) });
  assert.ok(!again.tasks.some((t) => t.name === "Chaotic Outer Reshanta"));
});

test("save file: a v2 save gets the 2026-11-18 notes, an edited note stays", () => {
  const old: Task[] = [
    { id: "daily-2", cadence: "daily", category: "Content", name: "Pet/Kina Farm", enabled: true, order: 2, note: "Daily cap 1M Kina" },
    { id: "weekly-9", cadence: "weekly", category: "Content", name: "Sanctuary", enabled: true, order: 9,
      note: "Abyssal Forge: Ludra · Normal 2,800 / Hard 3,000 item level · 1 h" },
    { id: "weekly-1", cadence: "weekly", category: "Content", name: "Daily Dungeon", enabled: true, order: 1, note: "Daily cap 1M Kina" },
  ];
  const d = normalize({ version: 2, tasks: old, characters: [{ id: "c", name: "Main" }] });
  assert.ok(d.tasks.find((t) => t.name === "Pet/Kina Farm")!.note!.includes("Bound Kina"));
  assert.ok(d.tasks.find((t) => t.name === "Sanctuary")!.note!.includes("Easy"));
  assert.equal(d.tasks.find((t) => t.name === "Daily Dungeon")!.note, "Daily cap 1M Kina");
  assert.ok(!d.tasks.some((t) => t.name === "Chaotic Outer Reshanta"));
});

test("save file: a v3 save gets the event Sanctuary once and the Daily Dungeon note, a player's note stays", () => {
  const old: Task[] = [
    { id: "weekly-0", cadence: "weekly", category: "Content", name: "Daily Dungeon", enabled: true, order: 0 },
    { id: "weekly-10", cadence: "weekly", category: "Content", name: "Chaotic Outer Reshanta", enabled: true, order: 10 },
    { id: "weekly-11", cadence: "weekly", category: "Season Quests", name: "Battlefield", enabled: true, order: 11 },
  ];
  const d = normalize({ version: 3, tasks: old, characters: [{ id: "c", name: "Main" }] });
  assert.ok(d.tasks.find((t) => t.name === "Daily Dungeon")!.note!.includes("Crobakhi"));
  const ev = d.tasks.find((t) => t.name === "Corroded Decontamination Facility")!;
  assert.equal(ev.id, "weekly-corroded-event");
  assert.ok(ev.order > 10 && ev.order < 11);
  assert.equal(ev.goals?.[0].target, 7);
  // Deleted afterwards: not added again.
  const again = normalize({ ...d, tasks: d.tasks.filter((t) => t.id !== ev.id) });
  assert.ok(!again.tasks.some((t) => t.name === "Corroded Decontamination Facility"));
  const mine = normalize({ version: 3, tasks: [{ ...old[0], note: "Mine" }], characters: [{ id: "c", name: "Main" }] });
  assert.equal(mine.tasks.find((t) => t.name === "Daily Dungeon")!.note, "Mine");
});

test("save file: a Sanctuary task the player changed is left alone", () => {
  const t: Task = { id: "weekly-9", cadence: "weekly", category: "Content", name: "Sanctuary", enabled: false, order: 9, note: "Skip" };
  const d = normalize({ tasks: [t], characters: [{ id: "c", name: "Main" }] });
  assert.deepEqual(d.tasks.find((x) => x.name === "Sanctuary"), t);
});

test("save file: the sound theme is kept when known, else default", () => {
  const theme = (soundTheme?: unknown) => normalize({ tasks: [], characters: [{ id: "c", name: "Main" }], settings: { soundTheme } }).settings.soundTheme;
  assert.equal(theme("scream"), "scream");
  assert.equal(theme("premium"), "premium");
  assert.equal(theme("nope"), "default");
  assert.equal(theme(), "default");
});

test("save file: custom sounds keep each channel's known theme", () => {
  const s = normalize({ tasks: [], characters: [{ id: "c", name: "Main" }], settings: { soundTheme: "custom", channelThemes: { cube: "pingy", shugo: "nope", news: 3 } } }).settings;
  assert.equal(s.soundTheme, "custom");
  assert.deepEqual(s.channelThemes, { cube: "pingy" });
  assert.deepEqual(normalize({ tasks: [], characters: [{ id: "c", name: "Main" }] }).settings.channelThemes, {});
});

test("save file: following the played character is off by default and in older saves; a kept choice stays", () => {
  const save = (settings?: object) => normalize({ ...defaultData(), settings });
  assert.equal(defaultData().settings.followPlaying, false);
  assert.equal(save({ sumKina: true }).settings.followPlaying, false);
  assert.equal(save({ followPlaying: true }).settings.followPlaying, true);
  assert.equal(save({ followPlaying: "yes" }).settings.followPlaying, false);
});

test("seed v6 removes Season Quests once, keeps the rest", () => {
  const v5 = [...seedTasks(), { id: "weekly-12", cadence: "weekly" as const, category: "Season Quests", name: "Battlefield", enabled: true, order: 12 },
    { id: "weekly-13", cadence: "weekly" as const, category: "Season Quests", name: "Abyss Time", enabled: false, order: 13 }];
  const out = patchTasks(v5, 5);
  assert.equal(out.some((t) => t.category === "Season Quests"), false);
  assert.equal(out.length, seedTasks().length);
  assert.equal(seedTasks().some((t) => t.category === "Season Quests"), false, "a fresh install has none");
  // A Season Quests task added after v6 by the player stays.
  const mine = { id: "x", cadence: "weekly" as const, category: "Season Quests", name: "Mine", enabled: true, order: 1 };
  assert.equal(patchTasks([...seedTasks(), mine], 6).some((t) => t.id === "x"), true);
});

test("an old save's season field is dropped", () => {
  const d = normalize({ ...defaultData(), season: { c1: { coins: 5, thisWeek: 0, claimed: {}, hardPvp: {}, excluded: {} } }, version: 5 } as any);
  assert.equal("season" in d, false);
  assert.equal(d.version, SEED_VERSION);
  assert.equal("season" in defaultData(), false);
});
