// Run with: node --test "server/**/*.test.ts"
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  can, DEFAULT_PERMS, mergeWeeks, MAX_WEEKS, parseAvailability, parseGuest, SLOTS_HEX, permsOf, CALLUP_TITLE, callupPost, callupCancelPost, CANCELLED_TITLE, cellOf, dueAlerts, isWebhook, MAX_MESSAGE, nextSend, parseCallup, MAX_CUBES, MAX_FIGHT, MAX_LEAD, MAX_POSTS, MAX_ROWS, MAX_TIMERS, nextDue, normCode, parseAdmin, parseBossPost,
  parseCubePost, parseGuildCreate, parseGuildFight, parseJoin, parseMePost, parseRedeemPost, parseServerId, parseShare, redeemKey, TIME_RANGE, dropKey, parseDropPost, parseDropVote,
} from "./validate.ts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const ID = "0b9f6c7e-1a2b-4c3d-8e9f-0123456789AB";
const t = (bossId: number, timeMs: number, extra = {}) => ({ mapId: 999, bossId, name: "Boss", up: false, timeMs, seenMs: 1, ...extra });

test("boss post: clock shifted, seenMs stamped, mapId forced, unknown time kept at 0", () => {
  // Player clock 10 min fast.
  const p = parseBossPost({ install: ID, serverId: 2001, sentMs: NOW + 10 * MIN, maps: [{ mapId: 5, timers: [t(1, NOW + 40 * MIN), t(2, 0)] }] }, NOW);
  assert.deepEqual(p, {
    install: ID.toLowerCase(), serverId: 2001,
    maps: [{ mapId: 5, timers: [
      { mapId: 5, bossId: 1, name: "Boss", up: false, timeMs: NOW + 30 * MIN, seenMs: NOW },
      { mapId: 5, bossId: 2, name: "Boss", up: false, timeMs: 0, seenMs: NOW },
    ] }],
  });
});

test("boss post: bad timers dropped, names clamped, maps left empty skipped", () => {
  const p = parseBossPost({ install: ID, serverId: 1, sentMs: NOW, maps: [
    { mapId: 5, timers: [t(1, NOW + TIME_RANGE + 1), t(0, NOW), t(3, NaN), t(4, NOW, { up: "yes" }), t(5, NOW, { name: "x".repeat(99) }), t(6, NOW, { name: 7 })] },
    { mapId: 6, timers: [t(1, -5)] },
  ] }, NOW);
  assert.deepEqual(p?.maps.map((m) => m.timers.map((x) => [x.bossId, x.name.length])), [[[5, 64], [6, 0]]]);
});

test("boss post: whole body rejected when the frame is wrong", () => {
  const ok = { install: ID, serverId: 1, sentMs: NOW, maps: [] };
  assert.ok(parseBossPost(ok, NOW));
  for (const bad of [null, [], "x", { ...ok, install: "abc" }, { ...ok, serverId: 0 }, { ...ok, serverId: 1.5 },
    { ...ok, sentMs: "now" }, { ...ok, maps: {} }, { ...ok, maps: [{ mapId: -1, timers: [] }] },
    { ...ok, maps: [{ mapId: 1, timers: Array.from({ length: MAX_TIMERS + 1 }, (_, i) => t(i + 1, NOW)) }] }])
    assert.equal(parseBossPost(bad, NOW), null, JSON.stringify(bad)?.slice(0, 80));
});

test("cube post: shifted, null code kept, bad cubes and codes dropped", () => {
  const p = parseCubePost({ install: ID, sentMs: NOW - MIN, mapId: 20, codes: [1301199, 1301199, "x", -3], cubes: [
    { x: 1.5, y: 2, z: 3, code: 1301199, atMs: NOW - 2 * MIN },
    { x: 1, y: 2, z: 3, code: null, atMs: NOW },
    { x: Infinity, y: 2, z: 3, code: 1, atMs: NOW },
    { x: 1, y: 2, z: 3, code: 1, atMs: 0 },
    { x: 1, y: 2, z: 3, code: 2.5, atMs: NOW },
  ] }, NOW);
  assert.deepEqual(p, { install: ID.toLowerCase(), mapId: 20, codes: [1301199], cubes: [
    { x: 1.5, y: 2, z: 3, code: 1301199, atMs: NOW - MIN },
    { x: 1, y: 2, z: 3, code: null, atMs: NOW + MIN },
  ] });
  assert.equal(parseCubePost({ install: ID, sentMs: NOW, mapId: 20, cubes: Array(MAX_CUBES + 1).fill({}) }, NOW), null);
  assert.equal(parseCubePost({ install: ID, sentMs: NOW, mapId: 0, cubes: [] }, NOW), null);
  assert.deepEqual(parseCubePost({ install: ID, sentMs: NOW, mapId: 1, cubes: [] }, NOW)?.codes, []);
});

test("cells and server ids", () => {
  assert.equal(cellOf(299, -1), "0,-1");
  assert.equal(cellOf(300, 650), "1,2");
  assert.equal(parseServerId("2001"), 2001);
  for (const s of ["0", "-1", "1.5", "abc", "", "1e3", "9999999999"]) assert.equal(parseServerId(s), null, s);
});

// ---- Guilds ----

const ME = { name: " Krajetum ", className: "Gladiator", itemLevel: 3012.6, combatPower: 120000 };
const CODE = "ABCD-EFGH-2345-6767";

test("codes: case, dashes and spaces ignored; wrong length or letters refused", () => {
  assert.equal(normCode(" abcd efgh 2345 6767 "), "ABCDEFGH23456767");
  assert.equal(normCode(CODE), "ABCDEFGH23456767");
  for (const bad of ["ABCD", "ABCDEFGH23456781", "ABCDEFGH234567670", 42, null]) assert.equal(normCode(bad), null);
});

test("webhook: only Discord webhooks", () => {
  assert.ok(isWebhook("https://discord.com/api/webhooks/123456/abc_DEF-9"));
  assert.ok(isWebhook("https://discordapp.com/api/webhooks/1/x"));
  for (const bad of ["http://discord.com/api/webhooks/1/x", "https://evil.com/api/webhooks/1/x", "https://discord.com.evil.com/api/webhooks/1/x",
    "https://discord.com/api/webhooks/1/x?wait=true", "https://discord.com/api/webhooks/x/y", 7]) assert.equal(isWebhook(bad), false, String(bad));
});

test("create / join: name trimmed, numbers rounded, consent defaults gear on and fights off", () => {
  assert.deepEqual(parseGuildCreate({ install: ID, name: "  Static  ", serverId: 1301, me: ME }), {
    install: ID.toLowerCase(), name: "Static", serverId: 1301, me: { name: "Krajetum", className: "Gladiator", itemLevel: 3013, combatPower: 120000, serverId: null },
  });
  assert.equal(parseGuildCreate({ install: ID, name: " ", serverId: 1301, me: ME }), null);
  assert.equal(parseGuildCreate({ install: "x", name: "S", serverId: 1301, me: ME }), null);
  assert.equal(parseGuildCreate({ install: ID, name: "S", serverId: 1301, me: { name: "" } }), null);
  const j = parseJoin({ install: ID, code: CODE, me: { name: "A", itemLevel: -3 } });
  assert.deepEqual(j?.share, { gear: true, fights: false });
  assert.equal(j?.me.itemLevel, null);
  assert.deepEqual(parseShare({ gear: false, fights: true }), { gear: false, fights: true });
  assert.equal(parseJoin({ install: ID, code: "nope", me: ME }), null);
});

test("me post: leave, share only, or a new card; a bad card refused", () => {
  assert.equal(parseMePost({ install: ID, leave: true })?.leave, true);
  assert.equal(parseMePost({ install: ID, share: { fights: true } })?.me, null);
  assert.equal(parseMePost({ install: ID, me: ME })?.me?.name, "Krajetum");
  assert.equal(parseMePost({ install: ID, me: { name: 3 } }), null);
  assert.equal(parseMePost({ install: ID, me: { ...ME, serverId: 2001 } })?.me?.serverId, 2001);
  assert.equal(parseMePost({ install: ID, me: { ...ME, serverId: "x" } })?.me?.serverId, null, "a bad server is dropped, the card kept");
});

test("fight: fields checked, size capped", () => {
  const fight = { id: "f1", boss: "Gartua", endMs: NOW, battleTimeMs: 90_000, killed: true, rows: [{ name: "A", dps: 1 }] };
  const f = parseGuildFight({ install: ID, fight });
  assert.equal(f?.battleMs, 90_000);
  assert.deepEqual(JSON.parse(f!.record), fight);
  assert.equal(parseGuildFight({ install: ID, fight: { ...fight, killed: "yes" } }), null);
  assert.equal(parseGuildFight({ install: ID, fight: { ...fight, rows: [1] } }), null);
  assert.equal(parseGuildFight({ install: ID, fight: { ...fight, rows: Array(MAX_ROWS + 1).fill({}) } }), null);
  assert.equal(parseGuildFight({ install: ID, fight: { ...fight, pad: "x".repeat(MAX_FIGHT) } }), null);
});

test("admin: webhook set or removed, lead in range, anything else refused", () => {
  assert.deepEqual(parseAdmin({ officerKey: CODE, webhook: "", leadMin: 10, test: true }),
    { install: null, officerKey: "ABCDEFGH23456767", webhook: null, leadMin: 10, rotateCode: false, test: true, claim: false });
  assert.equal(parseAdmin({ officerKey: CODE, webhook: "https://example.com/hook" }), null);
  assert.equal(parseAdmin({ officerKey: CODE, leadMin: MAX_LEAD + 1 }), null);
  assert.equal(parseAdmin({ officerKey: CODE, remove: " " }), null);
  assert.equal(parseAdmin({ webhook: "" }), null);
});

test("next due: earliest boss not up, in the future", () => {
  assert.equal(nextDue([t(1, NOW + 20 * MIN), t(2, NOW + 5 * MIN), t(3, NOW + MIN, { up: true }), t(4, NOW - MIN), t(5, 0)], NOW), NOW + 5 * MIN);
  assert.equal(nextDue([t(1, NOW - MIN)], NOW), null);
});

test("due alerts: within each guild's lead, its server only, posted ones skipped, one message per guild", () => {
  const maps = [
    { serverId: 1, mapId: 10, timers: [t(1, NOW + 3 * MIN, { mapId: 10, name: "**Gartua**" }), t(2, NOW + 12 * MIN, { mapId: 10 })] },
    { serverId: 2, mapId: 10, timers: [t(1, NOW + 2 * MIN, { mapId: 10 })] },
  ];
  const guilds = [
    { id: "a", serverId: 1, webhook: "w1", leadMin: 5 },
    { id: "b", serverId: 1, webhook: "w2", leadMin: 15 },
    { id: "c", serverId: 2, webhook: "w3", leadMin: 5 },
  ];
  const out = dueAlerts(maps, guilds, new Set(["c|10:1"]), NOW);
  assert.deepEqual(out.map((a) => [a.guildId, a.keys]), [["a", ["10:1"]], ["b", ["10:1", "10:2"]]]);
  const s = Math.round((NOW + 3 * MIN) / 1000);
  assert.equal(out[0].content, `**Gartua** respawns <t:${s}:R> (<t:${s}:t>)`);
  const many = Array.from({ length: MAX_POSTS + 5 }, (_, i) => ({ id: `g${i}`, serverId: 1, webhook: "w", leadMin: 5 }));
  assert.equal(dueAlerts(maps, many, new Set(), NOW).length, MAX_POSTS);
});

// ---- Call-ups ----

const DAY_MIN = 24 * 60;
const callup = (extra = {}) => ({ officerKey: CODE, sentMs: NOW, atMs: NOW + 3 * 24 * 60 * MIN, message: "Raid Gartua, bring pots", ping: "none", leads: [DAY_MIN, 2 * DAY_MIN], ...extra });

test("call-up: clock shifted, leads sorted and deduplicated, mentions stripped", () => {
  const c = parseCallup(callup({ sentMs: NOW + 10 * MIN, leads: [60, DAY_MIN, 60, 0], message: " @everyone go <@123> <@&456> @here " }), NOW);
  assert.equal(c?.atMs, NOW + 3 * 24 * 60 * MIN - 10 * MIN);
  assert.deepEqual(c?.leads, [DAY_MIN, 60, 0]);
  assert.equal(c?.message, "everyone go   here");
});

test("call-up: refused when past, too far, empty, bad ping or bad leads", () => {
  for (const bad of [
    callup({ atMs: NOW - MIN }), callup({ atMs: NOW + 61 * 24 * 60 * MIN }), callup({ message: "  " }),
    callup({ ping: "role" }), callup({ leads: [] }), callup({ leads: [1, 2, 3, 4, 5, 6] }), callup({ leads: [-1] }), callup({ leads: [15 * DAY_MIN] }),
    callup({ leads: [1.5] }), callup({ officerKey: "x" }), callup({ sentMs: undefined }),
  ]) assert.equal(parseCallup(bad, NOW), null, JSON.stringify(bad));
  assert.equal(parseCallup(callup({ ping: "everyone" }), NOW)?.ping, "everyone");
  assert.equal(parseCallup(callup({ message: "x".repeat(MAX_MESSAGE + 50) }), NOW)?.message.length, MAX_MESSAGE);
});

test("next send: the earliest reminder still to come", () => {
  const at = NOW + 3 * 24 * 60 * MIN;
  assert.equal(nextSend(at, [2 * DAY_MIN, DAY_MIN, 0], NOW), at - 2 * DAY_MIN * MIN);
  assert.equal(nextSend(at, [2 * DAY_MIN, DAY_MIN, 0], at - 2 * DAY_MIN * MIN), at - DAY_MIN * MIN);
  assert.equal(nextSend(at, [5 * DAY_MIN, DAY_MIN], NOW), at - DAY_MIN * MIN); // 5 days before is already past
  assert.equal(nextSend(at, [0], at), null);
});

test("call-up post: fixed title, the message, the ping only when asked", () => {
  const at = NOW + 60 * MIN, s = Math.round(at / 1000);
  const quiet = callupPost({ atMs: at, message: "Raid", ping: "none" });
  assert.equal(quiet.embeds[0].title, CALLUP_TITLE);
  assert.equal(quiet.embeds[0].description, "Raid");
  assert.equal(quiet.embeds[0].fields[0].value, `<t:${s}:F> (<t:${s}:R>)`);
  assert.equal(quiet.content, "");
  assert.deepEqual(quiet.allowed_mentions.parse, []);
  const loud = callupPost({ atMs: at, message: "Raid", ping: "here" });
  assert.equal(loud.content, "@here");
  assert.deepEqual(loud.allowed_mentions.parse, ["everyone"]);
});

test("admin: boss alerts switch must be a boolean", () => {
  assert.equal(parseAdmin({ officerKey: CODE, bossAlerts: false })?.bossAlerts, false);
  assert.equal(parseAdmin({ officerKey: CODE })?.bossAlerts, undefined);
  assert.equal(parseAdmin({ officerKey: CODE, bossAlerts: "yes" }), null);
});

// ---- Roles ----

test("auth: an install, the leader key, or both; neither = refused", () => {
  assert.deepEqual(parseAdmin({ install: ID })?.install, ID.toLowerCase());
  assert.equal(parseAdmin({ install: ID })?.officerKey, null);
  assert.equal(parseAdmin({ install: "nope", officerKey: "x" }), null);
  assert.equal(parseCallup(callup({ officerKey: undefined, install: ID }), NOW)?.install, ID.toLowerCase());
  assert.equal(parseAdmin({ install: ID, claim: true }), null); // claiming needs the key
  assert.equal(parseAdmin({ install: ID, officerKey: CODE, claim: true })?.claim, true);
});

test("admin: role changes and permission tables, known roles and permissions only", () => {
  assert.deepEqual(parseAdmin({ install: ID, setRole: { name: " Hopex ", role: "officer" } })?.setRole, { name: "Hopex", role: "officer" });
  assert.equal(parseAdmin({ install: ID, setRole: { name: "Hopex", role: "admin" } }), null);
  assert.equal(parseAdmin({ install: ID, setRole: { name: " ", role: "member" } }), null);
  assert.deepEqual(parseAdmin({ install: ID, perms: { "view.fights": "officer" } })?.perms, { "view.fights": "officer" });
  assert.equal(parseAdmin({ install: ID, perms: { "view.everything": "member" } }), null);
  assert.equal(parseAdmin({ install: ID, perms: { "view.fights": "god" } }), null);
});

test("permissions: stored overrides over the defaults, compared by rank", () => {
  assert.deepEqual(permsOf("{}"), DEFAULT_PERMS);
  assert.deepEqual(permsOf("not json"), DEFAULT_PERMS);
  const p = permsOf(JSON.stringify({ "view.fights": "officer", "manage.callups": "member", junk: "leader", "view.members": "god" }));
  assert.equal(p["view.fights"], "officer");
  assert.equal(p["view.members"], "member");
  assert.equal(can("member", "view.fights", p), false);
  assert.equal(can("officer", "view.fights", p), true);
  assert.equal(can("leader", "view.fights", p), true);
  assert.equal(can("member", "manage.callups", p), true);
  assert.equal(can("officer", "manage.discord", DEFAULT_PERMS), true);
  assert.equal(can("member", "manage.discord", DEFAULT_PERMS), false);
});

test("availability: every week's hours, one week's, or a week cleared; nothing else", () => {
  const h = "f".repeat(SLOTS_HEX), z = "0".repeat(SLOTS_HEX);
  const monday = "2027-01-18"; // NOW = 2027-01-15 (Friday)
  assert.deepEqual(parseAvailability({ install: ID, slots: h.toUpperCase() }, NOW), { install: ID.toLowerCase(), slots: h, week: null });
  assert.deepEqual(parseAvailability({ install: ID, week: { start: monday, slots: z } }, NOW), { install: ID.toLowerCase(), slots: null, week: { start: monday, slots: z } });
  assert.deepEqual(parseAvailability({ install: ID, week: { start: monday, slots: null } }, NOW)?.week, { start: monday, slots: null });
  assert.equal(parseAvailability({ install: ID }, NOW), null, "nothing to set");
  assert.equal(parseAvailability({ install: ID, slots: h + "0" }, NOW), null, "169 hours");
  assert.equal(parseAvailability({ install: ID, slots: "g".repeat(SLOTS_HEX) }, NOW), null);
  assert.equal(parseAvailability({ install: ID, week: { start: "2027-01-19", slots: z } }, NOW), null, "not a Monday");
  assert.equal(parseAvailability({ install: ID, week: { start: "2026-12-07", slots: z } }, NOW), null, "weeks ago");
  assert.equal(parseAvailability({ install: ID, week: { start: "2027-03-01", slots: z } }, NOW), null, "too far ahead");
  assert.equal(parseAvailability({ install: "nope", slots: h }, NOW), null);
});

test("availability weeks: set, cleared, past ones and extras dropped, junk ignored", () => {
  const a = "a".repeat(SLOTS_HEX), b = "b".repeat(SLOTS_HEX);
  const stored = JSON.stringify({ "2027-01-04": a, "2027-01-11": a, junk: a, "2027-01-25": "xyz" });
  assert.deepEqual(mergeWeeks(stored, { start: "2027-01-18", slots: b }, NOW), { "2027-01-11": a, "2027-01-18": b });
  assert.deepEqual(mergeWeeks(stored, { start: "2027-01-11", slots: null }, NOW), {});
  assert.deepEqual(mergeWeeks("not json", null, NOW), {});
  const many = Object.fromEntries(Array.from({ length: MAX_WEEKS + 1 }, (_, i) => [new Date(Date.UTC(2027, 0, 11 + 7 * i)).toISOString().slice(0, 10), a]));
  assert.equal(Object.keys(mergeWeeks(JSON.stringify(many), null, NOW)).length, MAX_WEEKS);
});

test("a cancelled call-up's post: same ping, red, the time it was planned for and its message", () => {
  const at = Date.UTC(2027, 0, 22, 19);
  const p = callupCancelPost({ atMs: at, message: "Raid: 9 free", ping: "everyone" });
  assert.equal(p.content, "@everyone");
  assert.deepEqual(p.allowed_mentions, { parse: ["everyone"] });
  assert.equal(p.embeds[0].title, CANCELLED_TITLE);
  assert.match(p.embeds[0].description, new RegExp(`<t:${at / 1000}:F>`));
  assert.equal(p.embeds[0].fields[0].value, "Raid: 9 free");
  assert.equal(callupCancelPost({ atMs: at, message: "x", ping: "none" }).content, "");
});

test("redeem codes: trimmed, 4-40 letters/digits/dashes/underscores, one key per code in any case", () => {
  assert.deepEqual(parseRedeemPost({ install: ID, code: "  Aion2-Gift_2026 " }), { install: ID.toLowerCase(), code: "Aion2-Gift_2026", key: "AION2-GIFT_2026" });
  for (const bad of ["abc", "a".repeat(41), "has space", "-LEADING", "TRAILING-", "<script>", 42, null]) assert.equal(parseRedeemPost({ install: ID, code: bad }), null, String(bad));
  assert.equal(parseRedeemPost({ install: "nope", code: "GOODCODE" }), null);
  assert.equal(redeemKey("abCD-1"), redeemKey("ABcd-1"));
});

test("gather post: shifted, bad gathers dropped, the cell per material", async () => {
  const { parseGatherPost, gatherCellOf, MAX_GATHERS } = await import("./validate.ts");
  const p = parseGatherPost({ install: ID, sentMs: NOW - MIN, mapId: 1110, gathers: [
    { x: -185265, y: -56783, z: 35382, item: 610680050, atMs: NOW - 2 * MIN },
    { x: 1, y: 2, z: 3, item: 0, atMs: NOW },
    { x: 1, y: 2, z: 3, item: 610670044, atMs: 0 },
    { x: 2e6, y: 2, z: 3, item: 610670044, atMs: NOW },
    { x: 5, y: 6, z: 7, item: 610670044, atMs: NOW - 30 * 24 * 3600_000 }, // a saved spot from a month ago: kept, as now
  ] }, NOW);
  assert.deepEqual(p, { install: ID.toLowerCase(), mapId: 1110, gathers: [{ x: -185265, y: -56783, z: 35382, item: 610680050, atMs: NOW - MIN }, { x: 5, y: 6, z: 7, item: 610670044, atMs: NOW }] });
  assert.equal(parseGatherPost({ install: ID, sentMs: NOW, mapId: 1, gathers: Array(MAX_GATHERS + 1).fill({}) }, NOW), null);
  assert.equal(parseGatherPost({ install: "x", sentMs: NOW, mapId: 1, gathers: [] }, NOW), null);
  assert.equal(gatherCellOf(-185265, -56783), "-371,-114");
});

test("soul post: shifted, bad kills dropped, the mob's name cleaned, the cell per pet", async () => {
  const { parseSoulPost, soulCellOf, MAX_SOULS, MAX_MOB } = await import("./validate.ts");
  const p = parseSoulPost({ install: ID, sentMs: NOW - MIN, mapId: 600091, souls: [
    { x: -13720, y: 15158, z: 13599, kind: 1068, mob: " Enhanced Krao Test Subject\n", atMs: NOW - 2 * MIN },
    { x: 1, y: 2, z: 3, kind: 0, mob: "x", atMs: NOW },
    { x: 1, y: 2, z: 3, kind: 1077, mob: "x", atMs: 0 },
    { x: 2e6, y: 2, z: 3, kind: 1077, mob: "x", atMs: NOW },
    { x: 5, y: 6, z: 7, kind: 1077, atMs: NOW - 30 * 24 * 3600_000 }, // no name, from a month ago: kept, as now
    { x: 5, y: 6, z: 7, kind: 1077, mob: "y".repeat(80), atMs: NOW },
  ] }, NOW);
  assert.deepEqual(p, { install: ID.toLowerCase(), mapId: 600091, souls: [
    { x: -13720, y: 15158, z: 13599, kind: 1068, mob: "Enhanced Krao Test Subject", atMs: NOW - MIN },
    { x: 5, y: 6, z: 7, kind: 1077, mob: "", atMs: NOW },
    { x: 5, y: 6, z: 7, kind: 1077, mob: "y".repeat(MAX_MOB), atMs: NOW + MIN },
  ] });
  assert.equal(parseSoulPost({ install: ID, sentMs: NOW, mapId: 1, souls: Array(MAX_SOULS + 1).fill({}) }, NOW), null);
  assert.equal(parseSoulPost({ install: ID, sentMs: NOW, mapId: 0, souls: [] }, NOW), null);
  assert.equal(soulCellOf(-13720, 15158), "-28,30");
});

test("raid plan guest: a name, a class and hours like a member's, or removed", () => {
  const h = "f".repeat(SLOTS_HEX);
  const g = parseGuest({ install: ID, name: "  Stand In ", className: "Cleric", slots: h }, NOW);
  assert.deepEqual(g, { auth: { install: ID.toLowerCase(), officerKey: null }, name: "Stand In", className: "Cleric", slots: h, week: null, remove: false });
  assert.equal(parseGuest({ install: ID, name: "X", remove: true }, NOW)?.remove, true);
  assert.equal(parseGuest({ install: ID, name: "", slots: h }, NOW), null, "no name");
  assert.equal(parseGuest({ name: "X", slots: h }, NOW), null, "nobody asking");
  assert.equal(parseGuest({ install: ID, name: "X" }, NOW), null, "no hours");
  assert.equal(parseGuest({ install: ID, name: "X", slots: "zz" }, NOW), null);
});

const DAY = 86_400_000;
test("twitch drops: a title, an end within 60 days, only twitch.tv links; one key per title in any case or spacing", () => {
  const ok = { install: ID, title: "  AION 2   Launch Drops ", rewards: "Mount skin", endsMs: NOW + DAY, url: "https://www.twitch.tv/directory/category/aion-2" };
  assert.deepEqual(parseDropPost(ok, NOW), { install: ID.toLowerCase(), key: "aion 2 launch drops", title: "AION 2 Launch Drops", rewards: "Mount skin",
    url: "https://www.twitch.tv/directory/category/aion-2", startsMs: null, endsMs: NOW + DAY });
  assert.equal(parseDropPost({ ...ok, url: "" }, NOW)?.url, null);
  for (const bad of [{ title: "ab" }, { title: "x".repeat(81) }, { endsMs: NOW }, { endsMs: NOW + 61 * DAY }, { endsMs: "soon" },
    { url: "https://evil.example/twitch.tv" }, { url: "http://twitch.tv/x" }, { startsMs: NOW + 2 * DAY }, { install: "nope" }])
    assert.equal(parseDropPost({ ...ok, ...bad }, NOW), null, JSON.stringify(bad));
  assert.deepEqual(parseDropVote({ install: ID, title: "aion 2  LAUNCH drops" }), { install: ID.toLowerCase(), key: "aion 2 launch drops" });
  assert.equal(parseDropVote({ install: ID, title: 5 }), null);
  assert.equal(dropKey("A  b C"), dropKey("a b c"));
});

test("mergeWeeks keeps the latest MAX_WEEKS (8): Monday and Wednesday keys side by side", () => {
  const a = "a".repeat(SLOTS_HEX);
  const keys = ["2027-01-11", "2027-01-13", "2027-01-18", "2027-01-20", "2027-01-25", "2027-01-27", "2027-02-01", "2027-02-03", "2027-02-08"];
  assert.equal(MAX_WEEKS, 8);
  assert.deepEqual(Object.keys(mergeWeeks(JSON.stringify(Object.fromEntries(keys.map((k) => [k, a]))), null, NOW)), keys.slice(1));
});

test("availability: a reset week's Wednesday is a week too, a Thursday isn't; guests the same", () => {
  const z = "0".repeat(SLOTS_HEX);
  assert.deepEqual(parseAvailability({ install: ID, week: { start: "2027-01-20", slots: z } }, NOW)?.week, { start: "2027-01-20", slots: z });
  assert.deepEqual(parseAvailability({ install: ID, week: { start: "2027-01-13", slots: null } }, NOW)?.week, { start: "2027-01-13", slots: null }, "this reset week, 2 days back");
  assert.deepEqual(parseAvailability({ install: ID, week: { start: "2027-02-03", slots: z } }, NOW)?.week, { start: "2027-02-03", slots: z }, "3 reset weeks ahead");
  assert.equal(parseAvailability({ install: ID, week: { start: "2027-01-21", slots: z } }, NOW), null, "a Thursday");
  assert.equal(parseGuest({ install: ID, name: "X", week: { start: "2027-01-20", slots: z } }, NOW)?.week?.start, "2027-01-20");
});

test("roles: every member sees the Raid plan's summary by default", () => {
  assert.equal(DEFAULT_PERMS["view.raidsummary"], "member");
});
