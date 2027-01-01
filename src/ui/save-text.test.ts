import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { compileModule } from "svelte/compiler";
import { proxy } from "svelte/internal/client";

// The runes need Svelte's compiler: compiled here, its imports pointed at the installed package.
const url = new URL("./save-text.svelte.ts", import.meta.url);
const { js } = compileModule(stripTypeScriptTypes(readFileSync(url, "utf8")), { generate: "client", filename: "save-text.svelte.js" });
const code = js.code.replace(/(from\s+|import\s+)(['"])(svelte[^'"]*)\2/g, (_, a, q, m) => `${a}${q}${import.meta.resolve(m)}${q}`);
const { textOf } = await import(`data:text/javascript,${encodeURIComponent(code)}`) as typeof import("./save-text.svelte.ts");

test("textOf: always the whole JSON, whatever changed", async () => {
  let seed = 7;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const root = proxy({ data: { a: 1, text: "è \"q\"", none: undefined, list: [{ n: 1 }, { n: 2 }], names: {}, map: { pets: [{ x: 1, tags: ["t"] }], shared: [1, 2], by: {} } } as any });
  const text = textOf(() => root.data, ["map"]);
  const changes: ((d: any, i: number) => void)[] = [
    (d, i) => { d.a = i; },
    (d, i) => { d.list.push({ n: i }); },
    (d) => { d.list.shift(); },
    (d, i) => { if (d.list[0]) d.list[0].n = -i; },
    (d, i) => { const made = (d.names["n" + rand(5)] ??= {}); made.at = i; made.in = { deep: i }; }, // changed through the plain object
    (d) => { delete d.names["n" + rand(5)]; },
    (d, i) => { d["extra" + rand(3)] = { i }; },
    (d) => { delete d["extra" + rand(3)]; },
    (d, i) => { d.map.pets.push({ x: i, tags: [] }); },
    (d, i) => { d.map.pets.at(-1)?.tags.push("t" + i); },
    (d) => { d.map.pets.splice(rand(3), 1); },
    (d, i) => { d.map.shared = [i, i + 1]; },
    (d, i) => { d.map["k" + rand(2)] = i % 3 ? i : undefined; },
    (d) => { d.list.sort((a: any, b: any) => a.n - b.n); },
    () => { root.data = JSON.parse(JSON.stringify(root.data)); }, // an imported save
    () => {},
  ];
  for (let i = 1; i <= 600; i++) {
    for (let k = rand(3); k >= 0; k--) changes[rand(changes.length)](root.data, i);
    assert.equal(await text(), JSON.stringify(root.data), `after change ${i}`);
  }
});

test("textOf: a part that didn't change is not read again", async () => {
  let reads = 0;
  const big = { toJSON: () => { reads++; return "big"; } };
  const data = proxy({ a: 1, big: [big] } as any);
  const text = textOf(() => data);
  await text();
  data.a = 2;
  assert.equal(await text(), '{"a":2,"big":["big"]}');
  assert.equal(reads, 1);
});

test("textOf: a part replaced by an equal one is read once more, not at every save after", async () => {
  let reads = 0;
  const big = () => [{ toJSON: () => { reads++; return "big"; } }];
  const data = proxy({ a: 1, big: big() } as any);
  const text = textOf(() => data);
  await text();
  data.big = big(); // the Worker's list downloaded again, the same
  for (data.a = 2; data.a < 5; data.a++) await text();
  assert.equal(reads, 2);
});
