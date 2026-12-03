import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENTS } from "../config.ts";
import { animOf, ANIMS, asleep, SLEEP_MS, countShakes, cueOf, eventsNow, FIGHT_MS, frameAt, grab, lastStart, mood, newBody, release, sheetFor, CAT, catCell, catPos, SHEET_COLS, SHEET_ROWS, sheetRows, step, throwVelocity, WINTER_ANIMS, winterSheet, EXTRAS, COCOA_CHANCE, COCOA_MS, SKATE_CHANCE, SKATE_SPEED, GIFT_MS, noSnow, hitSnow, layersOf, snowStuck, shakeOff, snowTick, SHAKE_OFF_MS, SNOW_MELT_MS, throwSnowball, SNOWBALL_MS, SNOWBALL_SPEED, incoming, outgoing, snowballAt, flightMs, arrived, WALK_SPEED, wakeCocoa, type Body } from "./mascot.ts";

const T = 1_000_000;

test("the sheet: class, gender and the server's faction", () => {
  assert.equal(sheetFor("Gladiator", "m", 1304), "gladiator-m-elyos");
  assert.equal(sheetFor("spiritmaster", "f", 2318), "spiritmaster-f-asmo");
  assert.equal(sheetFor("Cleric", "f", 0), "cleric-f-elyos"); // faction unknown: white wings
  assert.equal(sheetFor("Brawler", "m", 1304), null); // no mascot drawn for it
  assert.equal(SHEET_COLS, 6);
  assert.equal(SHEET_ROWS, 12);
});

test("frames loop, the landing stops on its last", () => {
  assert.equal(frameAt("walk", 0), 0);
  assert.equal(frameAt("walk", 1000 / 8 * 7), 1);
  assert.equal(frameAt("land", 10_000), ANIMS.land.frames - 1);
});

test("cues: event and boss alerts shout, the rest nothing", () => {
  assert.equal(cueOf(["rift", "event"]), "shout");
  assert.equal(cueOf(["shugo", "event"]), "shout");
  assert.equal(cueOf(["gartua", "boss", "event"]), "shout");
  assert.equal(cueOf(["boss", "event"]), "shout");
  assert.equal(cueOf(["reset"]), null);
  assert.equal(cueOf(["auto", "check"]), null);
});

test("mood: shout, then a cube opened, then the rift, then the invasion's fight, then a cube in view", () => {
  const base = { now: T, cues: [], cubeInView: false, lastOpened: null };
  const rift = { rift: true, fight: false }, fight = { rift: false, fight: true };
  assert.equal(mood(base), null);
  assert.equal(mood({ ...base, cubeInView: true }), "happy");
  assert.equal(mood({ ...base, events: rift, cubeInView: true }), "rift");
  assert.equal(mood({ ...base, events: fight, cubeInView: true }), "fight");
  assert.equal(mood({ ...base, events: { rift: true, fight: true } }), "rift");
  assert.equal(mood({ ...base, lastOpened: { byYou: true, atMs: T - 1000 }, events: rift }), "celebrate");
  assert.equal(mood({ ...base, lastOpened: { byYou: false, atMs: T - 1000 } }), "sad");
  assert.equal(mood({ ...base, lastOpened: { byYou: false, atMs: T - 6000 } }), null);
  assert.equal(mood({ ...base, cues: [{ kind: "shout", atMs: T - 1000 }], lastOpened: { byYou: true, atMs: T } }), "shout");
  assert.equal(mood({ ...base, cues: [{ kind: "shout", atMs: T + 5000 }] }), null); // a cue from the future (clock change)
  // The app's own moments: a cheer or a sulk for 5 s, over the rift.
  assert.equal(mood({ ...base, events: rift, cues: [{ kind: "cheer", atMs: T - 1000 }] }), "celebrate");
  assert.equal(mood({ ...base, cues: [{ kind: "sulk", atMs: T - 1000 }] }), "sad");
  assert.equal(mood({ ...base, cues: [{ kind: "cheer", atMs: T - 6000 }] }), null);
  // It dozes off after 5 quiet minutes on the ground, never with something going on or in the air.
  const idle = { ...newBody(0, T), state: "idle" as const };
  assert.equal(asleep(idle, null, T, T - SLEEP_MS), true);
  assert.equal(asleep(idle, null, T, T - SLEEP_MS + 1), false);
  assert.equal(asleep(idle, "happy", T, 0), false);
  assert.equal(asleep(newBody(0, T), null, T, 0), false);
});

const W = 800, H = 300, SIZE = 96;
const run = (b: Body, ms: number, rand = () => 0.5) => {
  let t = T;
  for (let i = 0; i < ms / 16; i++) { t += 16; b = step(b, 0.016, t, W, H, SIZE, rand); }
  return { b, t };
};

test("it drops in, lands, then walks within the stage", () => {
  const { b } = run(newBody(100, T), 1000);
  assert.equal(b.y, 0);
  assert.ok(["land", "idle", "walk"].includes(b.state));
  const later = run(b, 20_000, () => 0.3).b;
  assert.ok(later.x >= 0 && later.x <= W - SIZE);
});

test("thrown: bounces off the walls, lands, dizzy if it was shaken", () => {
  let b = release(grab(newBody(100, T)), 3000, 800, 0, T);
  assert.equal(b.vx, 1600); // capped
  b = run(b, 3000).b;
  assert.ok(b.x >= 0 && b.x <= W - SIZE);
  assert.equal(b.y, 0);
  const shaken = run(release({ ...grab(newBody(100, T)), y: 50 }, 0, 0, 5, T), 800).b;
  assert.equal(shaken.state, "dizzy");
  assert.equal(animOf(shaken, "happy"), "dizzy"); // being handled wins over the mood
});

test("shakes and throw speed from the pointer's samples", () => {
  const s = [0, 20, 40, 60, 80, 100].map((t, i) => ({ t: T + t, x: i % 2 ? 40 : 0, y: 0 }));
  assert.equal(countShakes(s, T + 100), 4);
  assert.equal(countShakes([{ t: T, x: 0, y: 0 }, { t: T + 50, x: 5, y: 0 }, { t: T + 90, x: 0, y: 0 }], T + 90), 0); // tiny jitter
  const v = throwVelocity([{ t: T, x: 0, y: 100 }, { t: T + 50, x: 50, y: 50 }, { t: T + 100, x: 100, y: 0 }]);
  assert.deepEqual(v, { vx: 1000, vy: 1000 });
});

test("animation: handling, then the mood, then walking", () => {
  const b = newBody(0, T);
  assert.equal(animOf({ ...b, state: "held" }, "shout"), "held");
  assert.equal(animOf({ ...b, state: "walk" }, null), "walk");
  assert.equal(animOf({ ...b, state: "walk" }, "rift"), "rift");
  assert.equal(animOf({ ...b, state: "idle" }, null), "idle");
});

test("events: the rift while it is open, the invasion's first 3 minutes, the festival's first 3 minutes", () => {
  const Z = "Europe/Paris";
  const at = (h: number, m: number, s = 0) => Date.UTC(2026, 10, 21, h - 1, m, s); // Paris = UTC+1 in November
  // Rift at 02:00, 05:00 … Paris (config), open `duration` minutes.
  const rift = EVENTS.find((e) => e.id === "rift")!;
  assert.equal(lastStart(rift, at(20, 4), Z), at(20, 0));
  assert.equal(lastStart(rift, at(20, 0), Z), at(20, 0));
  assert.equal(eventsNow(at(20, 0), Z).rift, true);
  assert.equal(eventsNow(at(20, rift.duration - 1, 59), Z).rift, true);
  assert.equal(eventsNow(at(20, rift.duration), Z).rift, false);
  assert.equal(eventsNow(at(19, 59), Z).rift, false);
  // Invasion at :30, Shugo at :00 every hour (config, reset zone).
  const inv = EVENTS.find((e) => e.id === "invasion")!, shugo = EVENTS.find((e) => e.id === "shugo")!;
  const t0 = lastStart(inv, at(15, 40), Z);
  assert.equal(eventsNow(t0 + FIGHT_MS - 1, Z).fight, true);
  assert.equal(eventsNow(t0 + FIGHT_MS, Z).fight, false);
  const s0 = lastStart(shugo, at(15, 40), Z);
  assert.equal(eventsNow(s0 + 1000, Z).festival, true);
  assert.equal(eventsNow(s0 + 3 * 60_000, Z).festival, false);
});

// --- winter (the winter theme: 1 December - 6 January) ---------------------------------------------------------------

test("winter rows come after the normal ones", () => {
  assert.deepEqual(Object.entries(ANIMS).slice(0, 12).map(([, a]) => a.row), [...Array(12).keys()]);
  assert.deepEqual(WINTER_ANIMS.map((a) => ANIMS[a].row), [12, 13, 14, 15, 16]);
  assert.equal(SHEET_ROWS, 12);
  assert.equal(sheetRows(false), 12);
  assert.equal(sheetRows(true), 17);
  assert.equal(EXTRAS.snowcover.frames, 7);
});

test("the winter sheet while the theme is on", () => {
  assert.equal(winterSheet("gladiator-m-elyos", true), "gladiator-m-elyos-winter");
  assert.equal(winterSheet("gladiator-m-elyos", false), "gladiator-m-elyos");
});

/** A fixed random: the values in order, counting the calls. */
const seq = (...v: number[]) => { const f = () => { f.calls++; return v.shift() ?? 0.5; }; f.calls = 0; return f; };
const idleDue = (): Body => ({ ...newBody(100, T), y: 0, state: "idle", until: T });

test("cocoa: a pause in winter, now and then", () => {
  // idle → another pause (≥ 0.65), its length, then the cocoa roll
  const b = step(idleDue(), 0.016, T, W, H, SIZE, seq(0.9, 0.5, COCOA_CHANCE - 0.001), true);
  assert.equal(b.act, "cocoa");
  assert.equal(b.until, T + COCOA_MS);
  assert.equal(animOf(b, null, true), "cocoa");
  assert.equal(step(idleDue(), 0.016, T, W, H, SIZE, seq(0.9, 0.5, COCOA_CHANCE), true).act, undefined);
  // it ends back to the usual idle/walk, without the mug
  const after = step(b, 0.016, T + COCOA_MS, W, H, SIZE, seq(0.9, 0.5, 0.9), true);
  assert.equal(after.act, undefined);
  // a walk that reaches its target takes a pause, which can be a cocoa too
  const walking: Body = { ...idleDue(), state: "walk", target: 100 };
  assert.equal(step(walking, 0.016, T, W, H, SIZE, seq(0.5, 0.01), true).act, "cocoa");
});

test("skates: a walk in winter, faster", () => {
  const b = step(idleDue(), 0.016, T, W, H, SIZE, seq(0.1, 0.9, SKATE_CHANCE - 0.001), true);
  assert.equal(b.state, "walk");
  assert.equal(b.act, "skate");
  assert.equal(animOf(b, null, true), "skate");
  const moved = step(b, 0.1, T + 100, W, H, SIZE, seq(), true);
  assert.ok(Math.abs(moved.x - b.x - SKATE_SPEED * 0.1) < 1e-9);
  assert.equal(step(idleDue(), 0.016, T, W, H, SIZE, seq(0.1, 0.9, SKATE_CHANCE), true).act, undefined);
  // at the target: a pause, the skates off
  const there = step({ ...b, target: b.x + 1 }, 0.1, T + 100, W, H, SIZE, seq(0.5, 0.9), true);
  assert.equal(there.state, "idle");
  assert.equal(there.act, undefined);
});

test("outside winter: no act and the same rand calls", () => {
  const walk = seq(0.1, 0.9);
  const a = step(idleDue(), 0.016, T, W, H, SIZE, walk);
  assert.equal(walk.calls, 2);
  assert.equal(a.act, undefined);
  const pause = seq(0.9, 0.5);
  const p = step(idleDue(), 0.016, T, W, H, SIZE, pause);
  assert.equal(pause.calls, 2);
  assert.equal(p.until, T + 4_000);
  // a leftover act never shows outside winter
  for (const act of ["cocoa", "skate", "snowball"] as const) {
    assert.equal(animOf({ ...idleDue(), act }, null, false), "idle");
    assert.equal(animOf({ ...idleDue(), state: "walk", act }, null, false), "walk");
  }
});

test("a mood or a hand stops cocoa and skates", () => {
  const cocoa: Body = { ...idleDue(), act: "cocoa", until: T + COCOA_MS };
  assert.equal(animOf(cocoa, "shout", true), "shout");
  assert.equal(grab(cocoa).act, undefined);
  assert.equal(animOf({ ...cocoa, act: "snowball" }, null, true), "snowball");
});

test("a gift cue: unwraps for GIFT_MS in winter; sparkler on New Year, under the alerts", () => {
  const base = { now: T, cues: [], cubeInView: false, lastOpened: null, winter: true };
  const gift = [{ kind: "gift" as const, atMs: T - 1000 }];
  assert.equal(mood({ ...base, cues: gift, events: { rift: true, fight: false } }), "gift");
  assert.equal(mood({ ...base, cues: [{ kind: "gift", atMs: T - GIFT_MS }] }), null);
  assert.equal(mood({ ...base, cues: [...gift, { kind: "shout", atMs: T }] }), "shout");
  assert.equal(mood({ ...base, newYear: true, cubeInView: true }), "sparkler");
  assert.equal(mood({ ...base, newYear: true, cues: gift }), "gift");
  assert.equal(mood({ ...base, newYear: true, cues: [{ kind: "shout", atMs: T }] }), "shout");
  // outside winter neither (the normal sheet has no such row)
  assert.equal(mood({ ...base, winter: false, cues: gift }), null);
  assert.equal(mood({ ...base, winter: false, newYear: true }), null);
});

// --- winter: snowballs thrown at it build a snowman -------------------------------------------------------------------

const hits = (n: number, at = T) => { let s = noSnow(); for (let i = 0; i < n; i++) s = hitSnow(s, at); return s; };

test("layers: one per 5 hits, at most 3", () => {
  assert.deepEqual([0, 4, 5, 9, 10, 14, 15, 40].map((n) => layersOf(hits(n))), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.equal(hits(3, T + 7).lastHitMs, T + 7);
});

test("snowStuck while covered or shaking off", () => {
  assert.equal(snowStuck(hits(4)), false);
  assert.equal(snowStuck(hits(5)), true);
  assert.equal(snowStuck(shakeOff(hits(5), T)), true);
  assert.equal(snowStuck(noSnow()), false);
});

test("snowTick: shaken → shake-off, then none and a throw back", () => {
  let r = snowTick(hits(12), T + 1000, true, false, true);
  assert.equal(r.throwBack, false);
  assert.equal(r.snow.shakeUntil, T + 1000 + SHAKE_OFF_MS);
  assert.equal(layersOf(r.snow), 0);
  assert.equal(hitSnow(r.snow, T + 1100).hits, 0); // hits while it shakes the snow off don't count
  assert.equal(snowTick(r.snow, T + 1000 + SHAKE_OFF_MS - 1, false, false, true).throwBack, false);
  r = snowTick(r.snow, T + 1000 + SHAKE_OFF_MS, false, false, true);
  assert.equal(r.throwBack, true);
  assert.deepEqual(r.snow, noSnow());
});

test("snowTick: melts 20 s after the last hit; under 5 hits just resets", () => {
  assert.equal(snowTick(hits(15), T + SNOW_MELT_MS - 1, false, false, true).snow.shakeUntil, 0);
  assert.equal(snowTick(hits(15), T + SNOW_MELT_MS, false, false, true).snow.shakeUntil, T + SNOW_MELT_MS + SHAKE_OFF_MS);
  const few = snowTick(hits(3), T + SNOW_MELT_MS, false, false, true);
  assert.deepEqual(few, { snow: noSnow(), throwBack: false });
  assert.deepEqual(snowTick(hits(3), T, true, false, true), { snow: noSnow(), throwBack: false }); // shaken, nothing on
});

test("snowTick: a mood or the theme's end clears it, no throw back", () => {
  assert.deepEqual(snowTick(hits(15), T, false, true, true), { snow: noSnow(), throwBack: false });
  assert.deepEqual(snowTick(hits(15), T, false, false, false), { snow: noSnow(), throwBack: false });
  assert.deepEqual(snowTick(shakeOff(hits(15), T), T + SHAKE_OFF_MS, false, true, true), { snow: noSnow(), throwBack: false });
});

test("throwSnowball only on the ground", () => {
  const b = throwSnowball(idleDue(), T)!;
  assert.equal(b.act, "snowball");
  assert.equal(b.state, "idle");
  assert.equal(b.until, T + SNOWBALL_MS);
  assert.equal(animOf(b, null, true), "snowball");
  assert.equal(throwSnowball({ ...idleDue(), state: "walk", act: "skate" }, T)!.act, "snowball");
  assert.equal(throwSnowball({ ...idleDue(), state: "air" }, T), null);
  assert.equal(throwSnowball({ ...idleDue(), state: "held" }, T), null);
});

test("incoming: from the nearer edge to it; outgoing: to the edge it faces", () => {
  const left = incoming({ ...idleDue(), x: 100 }, SIZE, W, T), right = incoming({ ...idleDue(), x: 650 }, SIZE, W, T);
  assert.ok(left.from.x < 0 && left.to.x > left.from.x);
  assert.ok(right.from.x >= W - SIZE && right.to.x < right.from.x);
  const out = outgoing({ ...idleDue(), x: 300, dir: 1 }, SIZE, W, T);
  assert.equal(out.to.x, W - SIZE);
  assert.equal(outgoing({ ...idleDue(), x: 300, dir: -1 }, SIZE, W, T).to.x, 0);
});

test("snowballAt: flies, arrives (done), splats, then null", () => {
  const t = { atMs: T, from: { x: 0, y: 50 }, to: { x: SNOWBALL_SPEED, y: 50 } }; // one second of flight
  assert.equal(snowballAt(t, T - 1), null);
  const mid = snowballAt(t, T + 500)!;
  assert.ok(Math.abs(mid.x - SNOWBALL_SPEED / 2) < 1e-6);
  assert.ok(mid.y > 50); // a shallow arc
  assert.ok(mid.frame <= 1 && !mid.done);
  const hit = snowballAt(t, T + 1000)!;
  assert.deepEqual([hit.x, hit.y, hit.frame, hit.done], [SNOWBALL_SPEED, 50, 2, true]);
  assert.equal(snowballAt(t, T + 1000 + 300)!.frame, 5);
  assert.equal(snowballAt(t, T + 1000 + 400), null);
});

test("review: arrival is known even after the splat; skates stop outside winter", () => {
  const t = { atMs: T, from: { x: 0, y: 50 }, to: { x: SNOWBALL_SPEED, y: 50 } };
  assert.equal(flightMs(t), 1000);
  assert.equal(arrived(t, T + 999), false);
  assert.equal(arrived(t, T + 5000), true); // the window was hidden: snowballAt is null, the hit still counts
  const skating: Body = { ...idleDue(), state: "walk", act: "skate", target: 700 };
  const moved = step(skating, 0.1, T + 100, W, H, SIZE, seq(), false);
  assert.ok(Math.abs(moved.x - skating.x - WALK_SPEED * 0.1) < 1e-9);
});

test("cocoa on waking: on the ground only", () => {
  assert.equal(COCOA_CHANCE, 0.15);
  const b = wakeCocoa(idleDue(), T)!;
  assert.deepEqual([b.state, b.act, b.until], ["idle", "cocoa", T + COCOA_MS]);
  assert.equal(wakeCocoa({ ...idleDue(), state: "walk" }, T)!.act, "cocoa");
  assert.equal(wakeCocoa({ ...idleDue(), state: "held" }, T), null);
  assert.equal(wakeCocoa({ ...idleDue(), state: "air" }, T), null);
});

test("the cat: every animation has ANIMS' frames, each a cell the pack's sheet has", () => {
  for (const [anim, a] of Object.entries(ANIMS) as [keyof typeof ANIMS, (typeof ANIMS)[keyof typeof ANIMS]][]) {
    for (let f = 0; f < a.frames; f++) {
      const [col, row] = catCell(anim, f);
      assert.ok(row >= 0 && row < CAT.rowFrames.length, `${anim} ${f}: row ${row}`);
      assert.ok(col >= 0 && col < CAT.rowFrames[row], `${anim} ${f}: column ${col} past row ${row}'s ${CAT.rowFrames[row]} frames`);
    }
  }
  assert.deepEqual(catCell("walk", 0), [0, 8]);
  // The pack's sheet: 462 x 766, 33 x 32 px cells; rows nudged so the cat's feet line up (jump's row sits a pixel higher).
  assert.deepEqual(catPos("walk", 0, 4), [0, -8 * 32 * 4]);
  assert.deepEqual(catPos("walk", 1, 4), [-33 * 4, -8 * 32 * 4]);
  assert.deepEqual(catPos("land", 0, 4), [-2 * 33 * 4, -(13 * 32 - 1) * 4]);
  assert.equal(CAT.dy.length, CAT.rowFrames.length);
  assert.equal(CAT.cols * CAT.w, CAT.width);
  assert.deepEqual(catCell("idle", 4), catCell("idle", 0)); // loops
});
