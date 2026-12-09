import { test } from "node:test";
import assert from "node:assert/strict";
import { makeQueue } from "./queue.ts";

const tick = () => new Promise((r) => setTimeout(r, 0));
const noSleep = () => Promise.resolve();

/** Queues `slot` calls on a 1-wide queue whose slot is taken, and records the order they start in. */
function setup() {
  const q = makeQueue(1, 0, () => 0, noSleep);
  const order: string[] = [];
  const dones: Record<string, () => void> = {};
  const ask = (name: string, first = false, url = name) =>
    q.slot(first, url).then((done) => { order.push(name); dones[name] = done; });
  return { q, order, dones, ask };
}

test("urgent waiter starts before earlier later waiters", async () => {
  const { q, order, dones, ask } = setup();
  await ask("busy");
  ask("a"); ask("b"); ask("c");
  q.urge("c");
  dones.busy(); await tick();
  dones.c(); await tick();
  dones.a(); await tick();
  assert.deepEqual(order, ["busy", "c", "a", "b"]);
});

test("first waiters still go before urgent", async () => {
  const { q, order, dones, ask } = setup();
  await ask("busy");
  ask("u"); q.urge("u");
  ask("f", true);
  dones.busy(); await tick();
  dones.f(); await tick();
  assert.deepEqual(order, ["busy", "f", "u"]);
});

test("an urgent url queued again (a retry) keeps its place", async () => {
  const { q, order, dones, ask } = setup();
  await ask("busy");
  ask("u"); q.urge("u");
  dones.busy(); await tick();       // u starts
  ask("x"); ask("u2", false, "u");  // the retry of u, after x
  dones.u(); await tick();
  assert.deepEqual(order, ["busy", "u", "u2"]);
});

test("empty url is never urgent", async () => {
  const { q, order, dones, ask } = setup();
  await ask("busy");
  ask("a"); ask("b", false, "");
  q.urge("");
  dones.busy(); await tick();
  assert.deepEqual(order, ["busy", "a"]);
});

test("at most max in flight, gapMs apart", async () => {
  let t = 1000;
  const sleeps: number[] = [];
  const q = makeQueue(2, 150, () => t, async (ms) => { sleeps.push(ms); });
  const started: number[] = [];
  const d1 = await q.slot(); started.push(1);
  const d2 = await q.slot(); started.push(2);
  q.slot().then(() => started.push(3));
  await tick();
  assert.deepEqual(started, [1, 2]);
  assert.deepEqual(sleeps, [150]);
  t = 2000; d1(); await tick();
  assert.deepEqual(started, [1, 2, 3]);
  d2();
});

test("isUrgent: an urged url, never an empty one", () => {
  const q = makeQueue(1, 0, () => 0, noSleep);
  q.urge("a"); q.urge("");
  assert.equal(q.isUrgent("a"), true);
  assert.equal(q.isUrgent("b"), false);
  assert.equal(q.isUrgent(""), false);
});
