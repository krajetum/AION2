// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { bossBoard, bossesByMap, bossKey, bossLabel, bossState, cleanFavorites, dueBossAlerts, favoriteSplit, isUnnamed, loadSpawns, notRead, overlayBosses, tilesChanged, mergeBosses, moveFavorite, nextBossWave, spotOf, takeBossSpots, toggleFavorite } from "./bosses.ts";
import type { BossAlert } from "./types.ts";

const MIN = 60_000;

test("boss alerts: armed bosses only, each lead once, last lead flagged, no late or unknown times", () => {
  const alerts: Record<string, BossAlert> = { 10: { leads: [10, 5], repeat: false } };
  const boss = b(1, 10, false, 100 * MIN, 0);
  const warned: Record<string, number> = {};
  assert.deepEqual(dueBossAlerts([boss, b(1, 11, false, 95 * MIN, 0)], alerts, warned, 80 * MIN), []);
  const first = dueBossAlerts([boss], alerts, warned, 91 * MIN);
  assert.deepEqual(first.map((d) => [d.leads, d.last, d.minutes]), [[[10], false, 9]]);
  warned[`${bossKey(boss)}@10`] = boss.timeMs;
  assert.deepEqual(dueBossAlerts([boss], alerts, warned, 92 * MIN), []);
  assert.deepEqual(dueBossAlerts([{ ...boss, timeMs: boss.timeMs + 137 }], alerts, warned, 92 * MIN), [], "same respawn, jittered (shared timers)");
  assert.deepEqual(dueBossAlerts([boss], alerts, warned, 96 * MIN).map((d) => [d.leads, d.last]), [[[5], true]]);
  // Opened late: both leads at once, so it is the last one too.
  assert.deepEqual(dueBossAlerts([boss], alerts, {}, 98 * MIN).map((d) => [d.leads, d.last]), [[[10, 5], true]]);
  assert.deepEqual(dueBossAlerts([b(1, 10, false, 50 * MIN, 0)], alerts, {}, 60 * MIN), [], "passed");
  assert.deepEqual(dueBossAlerts([b(1, 10, false, 0, 0)], alerts, {}, 60 * MIN), [], "no time");
  assert.deepEqual(dueBossAlerts([b(1, 10, true, 50 * MIN, 0)], alerts, {}, 52 * MIN), [], "up");
});

test("a recurrent alert fires again for the next respawn the map reports", () => {
  const alerts: Record<string, BossAlert> = { 10: { leads: [5], repeat: true } };
  const warned: Record<string, number> = {};
  const now1 = b(1, 10, false, 100 * MIN, 0);
  for (const d of dueBossAlerts([now1], alerts, warned, 97 * MIN)) warned[`${bossKey(d.boss)}@5`] = d.boss.timeMs;
  const next = b(1, 10, false, 220 * MIN, 150 * MIN);
  assert.equal(dueBossAlerts([next], alerts, warned, 216 * MIN).length, 1);
});

test("bosses by map: newest map first; up, due (soonest), passed, unknown", () => {
  const list = bossesByMap([
    b(1, 1, false, 0, 50), b(1, 2, false, 5, 50), b(1, 3, false, 300, 50), b(1, 4, true, 2, 50), b(1, 5, false, 100, 50),
    b(2, 9, true, 1, 90),
  ], 10);
  assert.deepEqual(list.map((m) => m.mapId), [2, 1]);
  assert.deepEqual(list[1].bosses.map((x) => x.bossId), [4, 5, 3, 2, 1]);
});
import type { BossTimer } from "./meter.ts";

const b = (mapId: number, bossId: number, up: boolean, timeMs: number, seenMs: number): BossTimer =>
  ({ mapId, bossId, name: `B${bossId}`, up, timeMs, seenMs });

test("a map read again replaces its bosses; nothing newer = no change", () => {
  const saved = [b(1, 10, false, 500, 100), b(2, 20, true, 50, 100)];
  assert.equal(mergeBosses(saved, [b(1, 10, false, 500, 100)]), undefined);
  assert.equal(mergeBosses(saved, []), undefined);
  assert.deepEqual(mergeBosses(saved, [b(1, 11, false, 900, 200), b(2, 20, true, 50, 100)]),
    [b(2, 20, true, 50, 100), b(1, 11, false, 900, 200)]);
  assert.deepEqual(mergeBosses([], [b(3, 30, false, 0, 1)]), [b(3, 30, false, 0, 1)]);
});

test("boss state and board order: next respawns, then up", () => {
  assert.equal(bossState(b(1, 1, true, 0, 0), 10), "up");
  assert.equal(bossState(b(1, 1, false, 0, 0), 10), "unknown");
  assert.equal(bossState(b(1, 1, false, 20, 0), 10), "due");
  assert.equal(bossState(b(1, 1, false, 5, 0), 10), "passed");
  const board = bossBoard([b(1, 1, true, 0, 5), b(1, 2, false, 300, 0), b(1, 3, false, 200, 0), b(1, 4, false, 5, 0)], 10);
  assert.deepEqual(board.map((x) => x.bossId), [3, 2, 1]);
  assert.equal(bossBoard([b(1, 2, false, 300, 0), b(1, 3, false, 200, 0)], 10, 1).length, 1);
});

test("next boss wave: every boss due in the same minute, only those", () => {
  const now = Date.parse("2026-10-23T14:00:00Z");
  const b = (bossId: number, name: string, at: string, up = false) =>
    ({ mapId: 1, bossId, name, up, timeMs: Date.parse(at), seenMs: now - 60_000 });
  const wave = nextBossWave([
    b(1, "Zeta", "2026-10-23T14:30:10Z"), b(2, "Alpha", "2026-10-23T14:30:50Z"), // same minute
    b(3, "Later", "2026-10-23T14:31:00Z"), b(4, "Up now", "2026-10-23T13:00:00Z", true),
    b(5, "Passed", "2026-10-23T13:59:00Z"),
  ], now);
  assert.deepEqual(wave, { timeMs: Date.parse("2026-10-23T14:30:10Z"), names: ["Alpha", "Zeta"] });
  assert.deepEqual(nextBossWave([b(3, "Later", "2026-10-23T14:31:00Z")], now).names, ["Later"]);
  assert.deepEqual(nextBossWave([b(4, "Up now", "2026-10-23T13:00:00Z", true)], now), { timeMs: 0, names: [] });
});

test("boss names: the player's, the game's, or Unknown boss", () => {
  const b = (bossId: number, name: string) => ({ mapId: 1, bossId, name, up: false, timeMs: 0, seenMs: 0 });
  assert.equal(bossLabel(b(101006, "Bodyguard Teegant")), "Bodyguard Teegant");
  assert.equal(bossLabel(b(2002, "Boss 2002")), "Unknown boss #2002");
  assert.equal(bossLabel(b(2002, "")), "Unknown boss #2002");
  assert.equal(bossLabel(b(2002, "Boss 2002"), { 2002: "Abyss Lord" }), "Abyss Lord");
  assert.ok(isUnnamed("Boss 2004") && !isUnnamed("Argo, the Spirit King"));
});

test("Abyss bosses the game doesn't name: known ones, the rest still to name", () => {
  const b = (bossId: number) => ({ mapId: 20, bossId, name: `Boss ${bossId}`, up: false, timeMs: 0, seenMs: 0 });
  assert.equal(bossLabel(b(2007)), "Executor Argo");
  assert.equal(bossLabel(b(2004)), "Guardian Lord Nahma");
  assert.equal(bossLabel(b(2002)), "Unknown boss #2002");
  assert.equal(bossLabel(b(2007), { 2007: "Argo (after siege)" }), "Argo (after siege)");
});

test("Immortal Gartua's alert has its own channel (sound, volume, switch); other bosses the shared one", async () => {
  const { bossChannel, CHANNELS } = await import("./alerts.ts");
  assert.equal(bossChannel("Immortal Gartua"), "gartua");
  assert.equal(bossChannel(" immortal gartua "), "gartua");
  assert.equal(bossChannel("High Commander Lagta"), "boss");
  assert.deepEqual(CHANNELS.find((c) => c.id === "gartua")?.sound, ["gartua", "boss", "event"]);
});

test("favourites: toggleFavorite adds at the end and removes", () => {
  assert.deepEqual(toggleFavorite(["1"], 2), ["1", "2"]);
  assert.deepEqual(toggleFavorite(["1", "2"], 1), ["2"]);
});

test("favourites: moveFavorite moves an id", () => {
  assert.deepEqual(moveFavorite(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveFavorite(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(moveFavorite(["a", "b"], 0, 9), ["b", "a"]);
  assert.deepEqual(moveFavorite(["a", "b"], 5, 0), ["a", "b"]);
});

test("favourites: favoriteSplit takes favourites out of their maps, in order; none = none", () => {
  const all = [b(1, 10, false, 5 * MIN, 1), b(1, 11, false, 6 * MIN, 1), b(2, 20, true, 0, 2)];
  const s = favoriteSplit(all, ["20", "11", "99"], 0);
  assert.deepEqual(s.favorites.map((x) => x.bossId), [20, 11, 99], "one row per favourite, in order: the drag's indexes are the save's");
  assert.equal(notRead(s.favorites[2]), true, "a favourite with no timer now: not read yet, still listed");
  assert.equal(notRead(s.favorites[0]), false);
  assert.deepEqual(s.maps.map((m) => [m.mapId, m.bosses.map((x) => x.bossId)]), [[1, [10]]]);
  const none = favoriteSplit(all, [], 0);
  assert.deepEqual(none.favorites, []);
  assert.equal(none.maps.length, 2);
});

test("favourites: bossBoard lists favourites first", () => {
  const all = [b(1, 10, false, 5 * MIN, 1), b(1, 11, false, 60 * MIN, 1), b(2, 20, true, 0, 2)];
  assert.deepEqual(bossBoard(all, 0).map((x) => x.bossId), [10, 11, 20]);
  assert.deepEqual(bossBoard(all, 0, 6, ["11"]).map((x) => x.bossId), [11, 10, 20]);
  assert.deepEqual(bossBoard(all, 0, 2, ["20", "11"]).map((x) => x.bossId), [20, 11]);
  assert.deepEqual(bossBoard(all, 0, 6, ["99", "11"]).map((x) => x.bossId), [11, 10, 20], "a favourite with no timer isn't in the column");
  const twice = [...all, b(3, 11, false, 7 * MIN, 3)];
  assert.deepEqual(favoriteSplit(twice, ["11"], 0).favorites.map((x) => x.bossId), [11], "one row per favourite even if two maps carry its id");
  assert.deepEqual(bossBoard(twice, 0, 6, ["11"]).filter((x) => x.bossId === 11).length, 1);
});

test("favourites: cleanFavorites keeps digit strings once", () => {
  assert.deepEqual(cleanFavorites(["1", 2, "x", "1", "3"]), ["1", "3"]);
  assert.deepEqual(cleanFavorites("no"), []);
});

test("takeBossSpots keeps the newest position, ignores timers without one", () => {
  const t = (id: number, seenMs: number, pos?: [number, number, number]) =>
    ({ mapId: 1010, bossId: id, name: "", up: !!pos, timeMs: 0, seenMs, ...(pos ? { pos } : {}) }) as BossTimer;
  const spots = {};
  assert.equal(takeBossSpots(spots, [t(101007, 10, [-34622, -36461, 5899]), t(101002, 10)]), true);
  assert.deepEqual(spots, { "101007": { mapId: 1010, x: -34622, y: -36461, seenMs: 10 } });
  assert.equal(takeBossSpots(spots, [t(101007, 10, [-34622, -36461, 5899])]), false, "the same read again");
  assert.equal(takeBossSpots(spots, [t(101007, 5, [1, 2, 3])]), false, "an older read");
  assert.equal(takeBossSpots(spots, [t(101007, 20)]), false, "down now: the spot stays");
  assert.equal(takeBossSpots(spots, [t(101007, 30, [-34600, -36400, 5899])]), true);
  assert.equal((spots as any)["101007"].x, -34600);
});

test("spotOf: seen first, else bundled, else null", () => {
  const bundled = { "111001": { key: "asmodian" as const, x: 1, y: 2 }, "101007": { key: "elyos" as const, x: 9, y: 9 } };
  const seen = { "101007": { mapId: 1010, x: -34622, y: -36461, seenMs: 1 }, "111001": { mapId: 424242, x: 5, y: 5, seenMs: 1 } };
  assert.deepEqual(spotOf(101007, seen, bundled), { key: "elyos", x: -34622, y: -36461 });
  assert.deepEqual(spotOf(111001, seen, bundled), { key: "asmodian", x: 1, y: 2 }, "a seen map no picture shows: the bundled one");
  assert.equal(spotOf(2001, seen, bundled), null);
});

test("loadSpawns keeps well-formed spots on known maps", () => {
  const raw = { source: "x", date: "2026-12-20", spawns: {
    "111001": { map: "asmodian", x: -1000, y: 2000.5 },
    "111002": { map: "nowhere", x: 1, y: 1 },
    "111003": { map: "asmodian", x: "1", y: 1 },
    "abc": { map: "asmodian", x: 1, y: 1 },
  } };
  assert.deepEqual(loadSpawns(raw), { "111001": { key: "asmodian", x: -1000, y: 2000.5 } });
  assert.deepEqual(loadSpawns(null), {});
});

test("the bundled spawn file loads with every entry kept", async () => {
  const file = (await import("../assets/boss-spawns.json", { with: { type: "json" } })).default as { spawns: Record<string, unknown> };
  assert.equal(Object.keys(loadSpawns(file)).length, Object.keys(file.spawns).length);
});

test("overlayBosses: due within the lead, alive, soonest first, non-favourites left out", () => {
  const now = 1_000_000_000;
  const t = (bossId: number, up: boolean, timeMs: number) => ({ mapId: 1110, bossId, name: `Boss ${bossId}`, up, timeMs, seenMs: now - 60_000 });
  const bosses = [
    t(1, false, now + 4 * 60_000),   // due in 4 min
    t(2, false, now + 9 * 60_000),   // due in 9 min: outside a 5 min lead
    t(3, true, now - 60_000),        // alive
    t(4, false, now - 30_000),       // its time passed, no map read since: alive
    t(5, false, now + 60_000),       // not a favourite
    t(6, false, 0),                  // no time given
  ];
  const tiles = overlayBosses(bosses, ["1", "2", "3", "4", "6"], { "3": "Named" }, now, 5);
  assert.deepEqual(tiles.map((x) => [x.bossId, x.up]), [[3, true], [4, true], [1, false]]);
  assert.equal(tiles[0].name, "Named");
  assert.deepEqual(overlayBosses(bosses, ["1", "2"], {}, now, 10).map((x) => x.bossId), [1, 2]);
  assert.deepEqual(overlayBosses(bosses, [], {}, now, 15), []);
});

test("tilesChanged: a time a few ms off is the same, 2 min off is a change", () => {
  const a = [{ bossId: 1, name: "A", up: false, timeMs: 5_000_000 }];
  assert.equal(tilesChanged(a, [{ ...a[0], timeMs: 5_000_007 }]), false);
  assert.equal(tilesChanged(a, [{ ...a[0], timeMs: 5_120_000 }]), true);
  assert.equal(tilesChanged(a, [{ ...a[0], timeMs: 5_050_000 }]), true, "50 s later: the window would say Alive too early");
  assert.equal(tilesChanged(a, [{ ...a[0], up: true }]), true);
  assert.equal(tilesChanged(a, []), true);
  assert.equal(tilesChanged(a, [{ ...a[0], name: "B" }]), true);
});
