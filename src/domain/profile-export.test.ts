import { test } from "node:test";
import assert from "node:assert/strict";
import type { Equipment, ItemDetail, Piece, Profile } from "./armory.ts";
import { profileFileName, profileMarkdown, skillState } from "./profile-export.ts";

const AT = Date.UTC(2026, 11, 10, 14, 5);
const profile: Profile = {
  name: "Demo Alt", className: "Assassin", level: 45, itemLevel: 3060, combatPower: 210415, atMs: AT,
  serverName: "Baba", raceName: "Asmodian", title: "Escaped the bonds",
  stats: [{ name: "Might", value: 110, effects: ["Attack increase +11%"] }],
  boards: [{ id: 1, name: "Nezekan", open: 62, total: 88 }],
};
const piece = (slot: number, slotName: string, name: string, enchant = 15, exceed = 0): Piece =>
  ({ id: slot, name, grade: "Unique", icon: "", enchant, exceed, slot, slotName });
const dagger: ItemDetail = {
  name: "Ebony Dagger", grade: "Unique", category: "Dagger", level: 100, maxEnchant: 15,
  main: [{ id: "a", name: "Attack", value: "473", extra: "174", exceed: false }, { id: "b", name: "Accuracy", value: "50", extra: "0", exceed: false }],
  sub: [{ id: "c", name: "Combat Speed", value: "13%" }, { id: "d", name: "Might", value: "32", added: true }],
  manastones: [{ id: "e", name: "Attack", value: "+5", grade: "Legend" }],
  godstones: [{ name: "Theostone: Zikel's Vestige", desc: "1% chance to deal 5000 Fire damage\nCooldown: 1s", grade: "Legend" }],
  skills: [], set: null,
};
const chalice: ItemDetail = {
  name: "Chalice of Vigor", grade: "Unique", category: "Arcana", level: null, maxEnchant: 5, main: [], sub: [], manastones: [], godstones: [],
  skills: [{ name: "Insignia Explosion", level: 1 }, { name: "Quick Slice", level: null }],
  set: { name: "Primal Vigor", equipped: 5, bonuses: [{ pieces: 2, text: ["+60 PvE Attack"] }, { pieces: 4, text: ["+150 PvE Attack"] }] },
};
const eq: Equipment = {
  gear: [piece(1, "MainHand", "Ebony Dagger", 15, 4), piece(3, "Helmet", "Nuakum Helm", 11)],
  accessories: [piece(20, "Ring1", "Kromede Ring", 12)],
  arcana: [piece(40, "Arcana1", "Chalice of Vigor", 5)],
  pet: { name: "Mumu", level: null, icon: "" }, wing: { name: "Wings of Dawn", grade: "Epic", icon: "" },
  active: [{ id: 1, name: "Insignia Explosion", icon: "", level: 18, equipped: true }],
  passive: [{ id: 2, name: "Rear Smite", icon: "", level: 21, equipped: false }],
  stigma: [
    { id: 3, name: "Savage Fang", icon: "", level: 0, equipped: true },
    { id: 4, name: "Smoke Bomb", icon: "", level: 0, equipped: false },
    { id: 5, name: "Shadow Walk", icon: "", level: 20, equipped: true },
  ],
};
// Helmet failed (null), the ring never answered (absent).
const details = { 1: dagger, 3: null, 40: chalice };
const md = () => profileMarkdown({ profile, eq, details, serverName: "Baba" });

test("starts with the source line", () => {
  const [first, second] = md().split("\n");
  assert.match(first, /^Official AION 2 profile of Demo Alt, read by AION 2 Companion on 2026-12-10 14:05 UTC\.$/);
  assert.equal(second, "");
  assert.equal(md().split("\n")[2], "# Demo Alt — Assassin, Baba");
});

test("writes every section in order", () => {
  const text = md();
  const order = ["## Profile", "## Stats", "## Daevanion", "## Gear", "## Accessories", "## Arcana", "## Pet & wing", "## Skills", "### Active", "### Passive", "### Stigma"]
    .map((h) => text.indexOf(`\n${h}\n`));
  assert.ok(order.every((i) => i > 0), `missing a section: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  for (const line of ["- Item level: 3060", "- Combat power: 210415", "- Race: Asmodian", "- Might 110 — Attack increase +11%", "- Nezekan 62/88",
    "### MainHand: Ebony Dagger +15 (exceed 4)", "- Main: Attack 473 (+174), Accuracy 50", "- Bonus: Combat Speed 13%, Might 32 (Philosopher's Stone)",
    "- Manastones: Attack +5", "- Godstones: Theostone: Zikel's Vestige — 1% chance to deal 5000 Fire damage; Cooldown: 1s",
    "- Skills: Insignia Explosion 1, Quick Slice —", "- Set: Primal Vigor (5 equipped): 2: +60 PvE Attack; 4: +150 PvE Attack",
    "- Pet: Mumu", "- Wing: Wings of Dawn", "- Insignia Explosion: Lv 18 (equipped)", "- Rear Smite: Lv 21"])
    assert.ok(text.includes(line), `missing: ${line}`);
});

test("a piece not read says so", () => {
  assert.ok(md().includes("### Helmet: Nuakum Helm +11 — not read"));
  assert.ok(md().includes("### Ring1: Kromede Ring +12 — not read"));
});

test("skillState: level 0 equipped vs not", () => {
  assert.equal(skillState({ level: 0, equipped: true }), "equipped, level not given by the site");
  assert.equal(skillState({ level: 0, equipped: false }), "not learned");
  assert.equal(skillState({ level: 20, equipped: true }), "Lv 20");
  assert.ok(md().includes("- Savage Fang: equipped, level not given by the site"));
  assert.ok(md().includes("- Smoke Bomb: not learned"));
  assert.ok(md().includes("- Shadow Walk: Lv 20 (equipped)"));
});

test("missing values never print undefined or null", () => {
  const bare: Profile = { name: "X", className: "", level: null, itemLevel: null, combatPower: null, atMs: AT };
  for (const text of [md(), profileMarkdown({ profile: bare, eq: null, details: {}, serverName: "" })]) {
    assert.doesNotMatch(text, /undefined|null|NaN/);
  }
  const noEq = profileMarkdown({ profile: bare, eq: null, details: {}, serverName: "" });
  assert.ok(noEq.includes("Equipment: not read"));
  assert.ok(noEq.includes("- Level: —"));
});

test("added skill lines are marked and odd extras print cleanly", () => {
  const ring: ItemDetail = { ...chalice, set: null, skills: [{ name: "Insignia Explosion", level: 1, added: true }],
    main: [{ id: "a", name: "Attack", value: "88", extra: "+62", exceed: false }, { id: "b", name: "Speed", value: "1%", extra: "0%", exceed: false }] };
  const text = profileMarkdown({ profile, eq: { ...eq, accessories: [piece(20, "Ring1", "Kromede Ring", 12)] }, details: { ...details, 20: ring }, serverName: "Baba" });
  assert.ok(text.includes("- Skills: Insignia Explosion 1 (Philosopher's Stone)"));
  assert.ok(text.includes("- Main: Attack 88 (+62), Speed 1%"));
});

test("file name is safe and dated", () => {
  assert.equal(profileFileName("Demo Alt", "Baba", AT), "Demo_Alt-Baba-2026-12-10.md");
  assert.equal(profileFileName('a/b:c*?"<>|', "Ba ba", AT), "a_b_c______-Ba_ba-2026-12-10.md");
});
