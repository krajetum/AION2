// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepWho, hitRates, pctText, sumCounts, activeShare, activeText, advancedStats, clock, combatText, cpText, headText, hpLine, odyleText, hpText, fileSize, hpLeft, odyleFor, short, viewRows, type Fight, type MeterUpdate, type PlayerRow } from "./meter.ts";

test("Odyle energy only for the character it belongs to", () => {
  const u = { odyle: { basic: 30, charged: 840, owner: "Naicha" } } as MeterUpdate;
  assert.deepEqual(odyleFor(u, " naicha "), u.odyle);
  assert.equal(odyleFor(u, "Alt"), undefined);
  assert.equal(odyleFor({ odyle: { ...u.odyle!, owner: null } } as MeterUpdate, "Naicha"), undefined);
  assert.equal(odyleFor(undefined, "Naicha"), undefined);
});

test("short numbers", () => {
  assert.equal(short(950), "950");
  assert.equal(short(9_999), "9,999");
  assert.equal(short(12_345), "12.3K");
  assert.equal(short(4_560_000), "4.56M");
  assert.equal(short(2_500_000_000), "2.50B");
});

test("fight clock", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(65_400), "1:05");
  assert.equal(clock(-5), "0:00");
});

test("HP left: live HP wins, else max minus damage, clamped", () => {
  const t = { name: "", isBoss: true, maxHp: 1000, currentHp: -1, damageDealt: 250 };
  assert.equal(hpLeft(t), 0.75);
  assert.equal(hpLeft({ ...t, currentHp: 100 }), 0.1);
  assert.equal(hpLeft({ ...t, damageDealt: 5000 }), 0);
  assert.equal(hpLeft({ ...t, maxHp: 0 }), undefined);
});

const row = (id: number, damage: number, heal: number, damageTaken: number): PlayerRow => ({
  id, name: "", job: "", dps: damage / 10, damage, share: 0, hps: heal / 10, heal, combatPower: 0, gearScore: 0,
  isYou: false, inParty: false, isOthers: false, damageTaken, hitsTaken: 0, skills: [], healSkills: [],
});
const fight: Fight = { target: null, targetMode: "bossTargets", battleTimeMs: 10_000, rows: [row(1, 300, 0, 50), row(2, 100, 900, 0), row(3, 0, 100, 150)] };

test("healing view: only healers, ranked by healing, shares of the healing", () => {
  const v = viewRows(fight, "healing");
  assert.deepEqual(v.map((x) => [x.row.id, x.value, x.perSec, x.share]), [[2, 900, 90, 90], [3, 100, 10, 10]]);
});

test("damage taken view: per second over the fight", () => {
  const v = viewRows(fight, "taken");
  assert.deepEqual(v.map((x) => [x.row.id, x.value, x.perSec, x.share]), [[3, 150, 15, 75], [1, 50, 5, 25]]);
});

test("damage view keeps the engine's share", () => {
  assert.deepEqual(viewRows(fight, "damage").map((x) => x.row.id), [1, 2]);
});

test("file sizes", () => {
  assert.equal(fileSize(512), "512 B");
  assert.equal(fileSize(20_000), "20 KB");
  assert.equal(fileSize(1_500_000), "1.4 MB");
});

test("advancedStats: the meter's totals, else the kept skills; deaths with their times", () => {
  const r: PlayerRow = { id: 1, name: "A", job: "", dps: 1000, damage: 60_000, share: 0, hps: 0, heal: 0, combatPower: 0, gearScore: 0,
    isYou: true, inParty: true, isOthers: false, damageTaken: 12_000, hitsTaken: 8, deaths: 2, deathTimes: [65_000, 125_400], reviveTimes: [77_000, null], hits: 120, critRate: 0.25,
    skills: [], healSkills: [] };
  const s = Object.fromEntries(advancedStats(r, 60_000).map((x) => [x.label, `${x.value} | ${x.sub}`]));
  assert.equal(s.Hits, "120 | 2.0/s");
  assert.equal(s["Crit rate"], "25% | of direct hits");
  assert.equal(advancedStats(r, 150_000).find((x) => x.label === "Deaths")!.sub, "at 1:05 (dead 12 s), 2:05 (dead 25 s, not revived)");
  assert.equal(s["Damage taken"], "12.0K | 8 hits");
  assert.equal(s.Healing, "— | ");
  const old = { ...r, hits: undefined, critRate: undefined, deaths: undefined, deathTimes: undefined,
    skills: [{ name: "a", damage: 1, hits: 10, critRate: 0.5, share: 0, dot: false, icon: null }, { name: "b", damage: 1, hits: 30, critRate: 0, share: 0, dot: true, icon: null }] };
  const o = Object.fromEntries(advancedStats(old, 10_000).map((x) => [x.label, `${x.value} | ${x.sub}`]));
  assert.equal(o.Hits, "40 | 4.0/s");
  assert.equal(o["Crit rate"], "50% | 5 of 10 direct hits");
  assert.equal(o.Deaths, "— | ");
});

test("active time and HP text", () => {
  const r = { activeMs: 90_000 } as PlayerRow;
  assert.equal(activeShare(r, 120_000), 0.75);
  assert.equal(activeText(r, 120_000), "75%");
  assert.equal(activeText({ activeMs: 200_000 } as PlayerRow, 120_000), "100%");
  assert.equal(activeText({} as PlayerRow, 120_000), "—");
  assert.equal(hpText(0), "killed");
  assert.equal(hpText(0.123), "12% HP left");
  assert.equal(hpText(0.001), "1% HP left");
  assert.equal(hpText(undefined), "");
});

test("combatText", () => {
  assert.equal(combatText(true), "In combat");
  assert.equal(combatText(false), "Out of combat");
  assert.equal(combatText(undefined), "Out of combat");
});

test("hpLine (big HP short)", () => {
  const t = (currentHp: number, maxHp: number, damageDealt = 0, name = "Melee Training Dummy") => ({ name, isBoss: false, maxHp, currentHp, damageDealt });
  assert.deepEqual(hpLine(t(25_893, 119_700)), { left: 25_893 / 119_700, text: "25,893 / 119,700", pct: "21.6%" });
  assert.deepEqual(hpLine(t(-1, 119_700, 19_700))?.text, "100,000 / 119,700"); // no current HP: max − damage dealt, as hpLeft
  assert.equal(hpLine(t(38_200_000, 40_000_000))?.text, "38.20M / 40.00M");
  assert.equal(hpLine(t(119_700, 119_700))?.pct, "100%");
  assert.equal(hpLine(t(0, 0)), null);
});

test("cpText", () => {
  assert.equal(cpText(265_800), "265.8K");
  assert.equal(cpText(0), null);
});

test("odyleText", () => {
  assert.equal(odyleText({ basic: 60, charged: 785, owner: "X" }), "60 (+785)");
  assert.equal(odyleText(null), null);
});

test("headText: status while not connected", () => {
  const u = (status: string, fighting?: boolean) => ({ status, fighting } as unknown as MeterUpdate);
  assert.equal(headText(u("waiting-game", true)), "Waiting for the game");
  assert.equal(headText(u("connected", true)), "In combat");
  assert.equal(headText(u("connected")), "Out of combat");
  assert.equal(headText(undefined), "Out of combat");
});

test("hitRates over direct hits", () => {
  const r = hitRates({ direct: 20, back: 5, front: 15, perfect: 4, double: 2, multi: 10, multiHits: 30 })!;
  assert.deepEqual(r, { back: 0.25, front: 0.75, perfect: 0.2, double: 0.1, multi: 0.5 });
  assert.equal(pctText(r.back), "25%");
  assert.equal(pctText(null), "—");
  assert.deepEqual(sumCounts([{ direct: 1, back: 1, front: 0, perfect: 0, double: 0, multi: 0, multiHits: 0 }, undefined,
    { direct: 3, back: 0, front: 3, perfect: 1, double: 1, multi: 1, multiHits: 2 }]), { direct: 4, back: 1, front: 3, perfect: 1, double: 1, multi: 1, multiHits: 2 });
  assert.equal(sumCounts([undefined]), undefined);
});

test("hitRates null without direct hits", () => {
  assert.equal(hitRates(undefined), null);
  assert.equal(hitRates({ direct: 0, back: 0, front: 0, perfect: 0, double: 0, multi: 0, multiHits: 0 }), null);
});

test("advancedStats adds the hit quality when the meter sent it", () => {
  const base = { id: 1, name: "A", job: "Templar", dps: 10, damage: 600, share: 100, hps: 0, heal: 0, combatPower: 0, gearScore: 0, isYou: true, inParty: true,
    isOthers: false, damageTaken: 0, hitsTaken: 0, skills: [], healSkills: [] } as PlayerRow;
  assert.equal(advancedStats(base, 60_000).some((x) => x.label === "Perfect"), false);
  const s = Object.fromEntries(advancedStats({ ...base, q: { direct: 20, back: 5, front: 15, perfect: 4, double: 2, multi: 10, multiHits: 30 } }, 60_000).map((x) => [x.label, `${x.value} | ${x.sub}`]));
  assert.equal(s["Perfect"], "20% | 4 of 20 direct hits");
  assert.equal(s["Double hit"], "10% | 2 of 20 direct hits");
  assert.equal(s["Multi-hit"], "50% | 30 extra hits");
  assert.equal(s["Back / Front"], "25% / 75% | of direct hits");
});

test("keepWho: everyone, your party reshared, or only you at 100% (the DPS Log keeps every row)", () => {
  const r = (id: number, damage: number, o: Partial<PlayerRow> = {}) => ({ id, name: String(id), job: "", dps: 0, damage, share: 0, hps: 0, heal: 0, combatPower: 0, gearScore: 0,
    isYou: false, inParty: false, isOthers: false, damageTaken: 0, hitsTaken: 0, skills: [], healSkills: [], ...o }) as PlayerRow;
  const f: Fight = { target: null, targetMode: "", battleTimeMs: 1000, rows: [r(1, 300, { isYou: true, inParty: true }), r(2, 100, { inParty: true }), r(3, 600), r(4, 50, { isOthers: true, inParty: true })] };
  assert.equal(keepWho(f, "all"), f);
  assert.deepEqual(keepWho(f, "party").rows.map((x) => [x.id, x.share]), [[1, 75], [2, 25]]);
  assert.deepEqual(keepWho(f, "me").rows.map((x) => [x.id, x.share]), [[1, 100]]);
  assert.equal(f.rows.length, 4, "the fight itself is left alone");
});
