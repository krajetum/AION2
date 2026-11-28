import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { daevanionUrl, equipmentUrl, infoUrl, itemUrl, parseBoard, parseEquipment, parseInfo, parseItem, parseSearch, searchUrl } from "../domain/armory.ts";
import { buildUpgrades } from "../domain/upgrades.ts";
import { DEMO_SERVER, demoJson } from "./armory-demo.ts";

const open = (name: string) => parseSearch(demoJson(searchUrl(name, DEMO_SERVER)!)).find((c) => c.name === name)!;

test("demo JSON parses", () => {
  const found = parseSearch(demoJson(searchUrl("demo", DEMO_SERVER)!));
  assert.equal(found.length, 10);
  for (const name of ["Demo Alt", "Demora"]) {
    const c = open(name);
    const p = parseInfo(demoJson(infoUrl(c.characterId, c.serverId)), 0)!;
    assert.equal(p.name, name);
    assert.ok(p.itemLevel && p.boards?.length);
    const eq = parseEquipment(demoJson(equipmentUrl(c.characterId, c.serverId)))!;
    assert.ok(eq.gear.length && eq.accessories.length && eq.arcana.length && eq.active.length);
    for (const piece of [...eq.gear, ...eq.accessories, ...eq.arcana]) assert.ok(parseItem(demoJson(itemUrl(piece, c.characterId, c.serverId))), piece.name);
    for (const b of p.boards!) assert.ok(parseBoard(demoJson(daevanionUrl(c.characterId, c.serverId, b.id))), b.name);
  }
});

test("other servers answer an empty search", () => {
  assert.deepEqual(parseSearch(demoJson(searchUrl("demo", 1301)!)), []);
});

test("Demo Broken's info throws", () => {
  const c = open("Demo Broken");
  assert.throws(() => demoJson(infoUrl(c.characterId, c.serverId)), /no demo answer/);
  assert.throws(() => demoJson("https://example.com/x"), /no demo answer/);
});

test("Demo Alt's upgrades cover every card the Upgrades tab draws", () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../assets/${f}`, import.meta.url), "utf8"));
  const c = open("Demo Alt");
  const eq = parseEquipment(demoJson(equipmentUrl(c.characterId, c.serverId)))!;
  const details = Object.fromEntries([...eq.gear, ...eq.accessories, ...eq.arcana].map((p) => [p.slot, parseItem(demoJson(itemUrl(p, c.characterId, c.serverId)))]));
  const up = buildUpgrades(eq, details, "Gladiator", { bis: read("bis.json").classes, mine: {}, carry: read("carry.json").classes, ranks: read("ranks.json") });
  assert.ok(up.todo.some((x) => !x.plan.steps.length && x.plan.add), "a piece with only a stone line");
  // Rings are ranked too since 2026-11-28 (ring-ranks): the demo's ring to reroll, its skills at the ring's rank.
  assert.ok(up.todo.some((x) => x.p.slotName.startsWith("Ring") && x.plan.steps.length && x.ranked), "a ring to reroll");
  assert.ok(up.arcana.some((a) => !a.plan.craft && a.plan.missing.length), "an arcana to farm");
});
