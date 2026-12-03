// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { charKey, cleanKept, isMine, toggleKeep, type KeptLines } from "./keep.ts";

test("keep: toggle on and off; an empty slot and character go", () => {
  const all: KeptLines = {}, k = charKey("Randronirk", 2018);
  toggleKeep(all, k, "Ring2", "Splendent Ebony Dragon Lord Ring", "HP");
  assert.deepEqual(all, { "randronirk@2018": { Ring2: { item: "Splendent Ebony Dragon Lord Ring", lines: ["HP"] } } });
  toggleKeep(all, k, "Ring2", "Splendent Ebony Dragon Lord Ring", "HP");
  assert.deepEqual(all, {});
});

test("keep: another item in the slot starts over", () => {
  const all: KeptLines = { "a@1": { Ring1: { item: "Old", lines: ["HP", "Block"] } } };
  toggleKeep(all, "a@1", "Ring1", "New", "MP");
  assert.deepEqual(all["a@1"].Ring1, { item: "New", lines: ["MP"] });
});

test("keep: cleanKept drops bad entries", () => {
  assert.deepEqual(cleanKept(null), {});
  assert.deepEqual(cleanKept({ "a@1": { Ring1: { item: "X", lines: ["HP", 3] }, Ring2: { item: 5, lines: [] }, Belt: { item: "Y", lines: [] } }, b: 4 }),
    { "a@1": { Ring1: { item: "X", lines: ["HP"] } } });
});

test("keep: isMine = the played character, or a name the companion holds", () => {
  const data = { characters: [{ id: "c1", name: "Alt" }], wallets: { Randronirk: {} as never }, pets: {} };
  assert.ok(isMine("Played", 2018, data, { name: "played", serverId: 2018 }));
  assert.ok(!isMine("Played", 2019, data, { name: "played", serverId: 2018 }));
  assert.ok(isMine("alt", 2001, data, null));
  assert.ok(isMine("RANDRONIRK", 2018, data, null));
  assert.ok(!isMine("Stranger", 2018, data, null));
});
