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

test("seed v6 sets the listed priorities where unset; a player's choice stays", () => {
  const by = (tasks: Task[], name: string, cat?: string) => tasks.find((t) => t.cadence === "weekly" && t.name === name && (!cat || t.category === cat))!;
  // A v5 save: the old seed's goals, no priorities; the player set one priority and changed one task's goals.
  const v5: Task[] = seedTasks().map((t) => ({ ...t, priority: undefined, goals: t.goals?.map(({ priority: _p, ...g }) => g) }));
  by(v5, "Odyle Energy (Wind Breeze Shop)").goals = [{ target: 20 }];
  by(v5, "Odyle Energy", "Morph").goals = undefined;
  by(v5, "Soul Codex (Nightmare Shop)").goals = [{ target: 5 }];
  by(v5, "Potential Stone (Abyss Shop)").goals = [{ target: 2 }];
  by(v5, "Soul Crystal (Wind Breeze Shop)").priority = 3; // the player's
  by(v5, "Silver Medals").goals = [{ target: 7 }];        // the player's
  const out = patchTasks(v5, 5);
  const wind = by(out, "Odyle Energy (Wind Breeze Shop)");
  assert.equal(wind.priority, 3);
  assert.deepEqual(wind.goals, [{ label: "Server", target: 16 }, { label: "Character", target: 4 }]);
  assert.deepEqual(by(out, "Odyle Energy", "Morph").goals, [{ label: "Server", target: 16 }, { label: "Character", target: 4 }]);
  assert.equal(by(out, "Odyle Energy", "Morph").priority, 3);
  assert.deepEqual(by(out, "Abyss Command Stones (Abyss Command Merchant)").goals!.map((g) => g.priority), [3, 3, 2, 1]);
  assert.equal(by(out, "Command Algard Quest Scroll (Command Merchant)").priority, 3);
  assert.equal(by(out, "Soul Crystal (Wind Breeze Shop)").priority, 3, "the player's choice stays");
  assert.deepEqual([by(out, "Soul Codex (Nightmare Shop)").priority, by(out, "Soul Codex (Nightmare Shop)").goals], [1, [{ target: 3 }]]);
  for (const n of ["Lesser Abyssal Manastone (Abyss Shop)", "Lesser Abyssal Soulstone (Abyss Shop)", "Merit Chests (Abyss Proof)"]) assert.equal(by(out, n).priority, 1, n);
  assert.deepEqual(by(out, "Potential Stone (Abyss Shop)").goals, [{ label: "Must", target: 2, priority: 3 }, { label: "Extra", target: 1, priority: 1 }]);
  assert.deepEqual([by(out, "Silver Medals").priority, by(out, "Silver Medals").goals], [1, [{ target: 7 }]], "goals the player changed stay");
  assert.equal(by(out, "Daily Dungeon").priority, undefined, "tasks not listed stay unset");
  // A fresh install has them from the seed.
  assert.equal(by(seedTasks(), "Command Algard Quest Scroll (Command Merchant)").priority, 3);
});

test("goal priority clamped 1-3 on load", () => {
  const d = defaultData();
  d.tasks[0].goals = [{ target: 1, priority: 9 }, { target: 2, priority: 0 }, { target: 3, priority: "x" as any }, { target: 4, priority: 2 }];
  const goals = normalize(d).tasks[0].goals!;
  assert.deepEqual(goals.map((g) => g.priority), [3, undefined, undefined, 2]);
  assert.equal(goals.some((g) => "priority" in g && g.priority === undefined), false, "no empty key");
});

test("seed v7: the run and key tasks get their weekly goals where they have none; a player's stay", () => {
  const goal = (tasks: Task[], n: string) => tasks.find((t) => t.cadence === "weekly" && t.name === n)!.goals;
  const want = { "Daily Dungeon": [{ target: 14 }], "Nightmare Tickets": [{ label: "Runs", target: 14 }], "Shugo Keys": [{ target: 21 }], "Ascension Trial": [{ target: 3 }] };
  for (const [n, g] of Object.entries(want)) assert.deepEqual(goal(seedTasks(), n), g, `fresh: ${n}`);
  const v6 = seedTasks().map((t) => (t.name in want ? { ...t, goals: undefined } : t));
  v6.find((t) => t.name === "Shugo Keys")!.goals = [{ target: 15 }]; // the player's
  const out = patchTasks(v6, 6);
  assert.deepEqual(goal(out, "Daily Dungeon"), [{ target: 14 }]);
  assert.deepEqual(goal(out, "Shugo Keys"), [{ target: 15 }]);
  assert.equal(out.find((t) => t.name === "Nightmare Tickets")!.note, "1x under 1 min", "notes stay");
  assert.equal(SEED_VERSION, 7);
});

test("save file: keptLines defaults to {} and is cleaned", () => {
  assert.deepEqual(defaultData().keptLines, {});
  const old = defaultData() as unknown as Record<string, unknown>;
  delete old.keptLines;
  assert.deepEqual(normalize(old).keptLines, {});
  assert.deepEqual(normalize({ ...defaultData(), keptLines: { "a@1": { Ring1: { item: "X", lines: ["HP"] } }, bad: 1 } }).keptLines,
    { "a@1": { Ring1: { item: "X", lines: ["HP"] } } });
});

test("save file: appTheme: old saves and junk values become default, puurfect is kept", () => {
  const theme = (appTheme?: unknown) => normalize({ tasks: [], characters: [{ id: "c", name: "Main" }], settings: { appTheme } }).settings.appTheme;
  assert.equal(theme("puurfect"), "puurfect");
  assert.equal(theme("nope"), "default");
  assert.equal(theme(3), "default");
  assert.equal(theme(), "default");
  assert.equal(defaultData().settings.appTheme, "default");
});

test("save file: normalize gives an empty skill tracker and the overlay off, keeps a clean one", () => {
  const old = normalize({ tasks: [], characters: [{ id: "c", name: "Main" }] });
  assert.deepEqual(old.skillTracker, {});
  assert.equal(old.settings.skillOverlay, false);
  const kept = normalize({ tasks: [], characters: [{ id: "c", name: "Main" }], skillTracker: { main: { seen: { "1": { name: "Taunt", cdMs: 21_750, lastMs: 5 } }, picked: [1, 2] } } });
  assert.deepEqual(kept.skillTracker, { main: { seen: { "1": { name: "Taunt", cdMs: 21_750, lastMs: 5 } }, picked: [1] } });
});

test("save file: the skill squares show in combat only by default; a bad value goes back to it", () => {
  assert.equal(defaultData().settings.skillOverlayMode, "combat");
  assert.equal(normalize({ ...defaultData(), settings: { ...defaultData().settings, skillOverlayMode: "always" } } as any).settings.skillOverlayMode, "always");
  assert.equal(normalize({ ...defaultData(), settings: { ...defaultData().settings, skillOverlayMode: "sometimes" } } as any).settings.skillOverlayMode, "combat");
  const old: any = defaultData();
  delete old.settings.skillOverlayMode;
  assert.equal(normalize(old).settings.skillOverlayMode, "combat");
});

test("save file: normalize gives empty boss favourites and spots", () => {
  const d = normalize({ tasks: [], characters: [{ id: "c", name: "Main" }] });
  assert.deepEqual(d.bossFavorites, []);
  assert.deepEqual(d.bossSpots, {});
  const kept = normalize({ tasks: [], characters: [{ id: "c", name: "Main" }], bossFavorites: ["101007", "x"], bossSpots: { "101007": { mapId: 1110, x: 1, y: 2, seenMs: 3 }, "5": { x: "no" } } });
  assert.deepEqual(kept.bossFavorites, ["101007"]);
  assert.deepEqual(kept.bossSpots, { "101007": { mapId: 1110, x: 1, y: 2, seenMs: 3 } });
});

test("save file: the boss overlay is off with a 5 min lead; bossOverlayLead other than 5/10/15 becomes 5", () => {
  assert.equal(defaultData().settings.bossOverlay, false);
  assert.equal(defaultData().settings.bossOverlayLead, 5);
  const withLead = (v: unknown) => normalize({ ...defaultData(), settings: { ...defaultData().settings, bossOverlayLead: v } } as any).settings.bossOverlayLead;
  assert.equal(withLead(15), 15);
  assert.equal(withLead(7), 5);
  assert.equal(withLead("10"), 5);
});

test("save file: old save gets empty Daevanion presets", () => {
  assert.deepEqual(defaultData().daevanionPresets, []);
  const old = defaultData() as unknown as Record<string, unknown>;
  delete old.daevanionPresets;
  assert.deepEqual(normalize(old).daevanionPresets, []);
});

test("save file: malformed Daevanion presets dropped", () => {
  const good = { name: "PvE", className: "Templar", points: { Ariel: 36 }, mode: "board", order: { Ariel: ["HP|false"] }, mins: {}, require: [], avoid: [], connect: false, owned: [] };
  assert.deepEqual(normalize({ ...defaultData(), daevanionPresets: [good, { name: "" }, "x"] }).daevanionPresets, [good]);
  assert.deepEqual(normalize({ ...defaultData(), daevanionPresets: "junk" }).daevanionPresets, []);
});

test("normalize fills meterWho", () => {
  const base = { tasks: [], characters: [{ id: "c", name: "Main" }] };
  assert.equal(defaultData().settings.meterWho, "all");
  assert.equal(normalize(base).settings.meterWho, "all");
  assert.equal(normalize({ ...base, settings: { meterWho: "me" } }).settings.meterWho, "me");
  assert.equal(normalize({ ...base, settings: { meterWho: "boss" } }).settings.meterWho, "all");
});
