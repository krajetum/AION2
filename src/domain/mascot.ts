// The mascot: a little pixel character of your class (public/mascots/, drawn by scripts/mascots.py) walking along the
// bottom of the companion's window. What it does: its mood from what the app knows (alerts, cubes, the rift), and the
// physics of walking, being dragged, thrown and shaken. Pure: the Svelte part (ui/parts/Mascot.svelte) draws it.
import { faction } from "./servers.ts";
import { EVENTS, type GameEvent } from "../config.ts";
import { nextEvent } from "./time.ts";

/** One frame of a sheet, px. */
export const FRAME = 48;
/** Each animation's row in the sheet, frame count and speed (frames per second). Must match scripts/mascots.py ORDER. */
export const ANIMS = {
  idle: { row: 0, frames: 4, fps: 4 },
  walk: { row: 1, frames: 6, fps: 8 },
  shout: { row: 2, frames: 4, fps: 9 },
  happy: { row: 3, frames: 6, fps: 10 },
  celebrate: { row: 4, frames: 6, fps: 8 },
  sad: { row: 5, frames: 4, fps: 3 },
  held: { row: 6, frames: 4, fps: 6 },
  thrown: { row: 7, frames: 4, fps: 12 },
  dizzy: { row: 8, frames: 4, fps: 6 },
  land: { row: 9, frames: 3, fps: 8 },
  rift: { row: 10, frames: 4, fps: 10 },
  fight: { row: 11, frames: 6, fps: 8 },
  // The winter sheet's own rows (`-winter.png`, scripts/mascots.py --winter), after the normal ones.
  cocoa: { row: 12, frames: 6, fps: 4 },
  skate: { row: 13, frames: 6, fps: 8 },
  gift: { row: 14, frames: 6, fps: 6 },
  sparkler: { row: 15, frames: 4, fps: 10 },
  snowball: { row: 16, frames: 6, fps: 10 },
} as const;
/** Animations played once (they hold their last frame): the states end before they would loop. */
export const ONCE = ["land", "snowball"] as const;
export const WINTER_ANIMS = ["cocoa", "skate", "gift", "sparkler", "snowball"] as const;
/** The event companions (public/mascots/<name>.png, one row, drawn by scripts/mascot-extras.py): the foe it fights in the
 *  Dimensional Invasion (same speed as `fight`: hit as it strikes), the lantern critter of the Shugo Festival. */
export const EXTRAS = {
  foe: { frames: 6, fps: 8 }, festival: { frames: 6, fps: 8 },
  // Winter: the snowman by it while it sleeps; a snowball in flight (0-1) and its splat (2-5); the snow layers over it
  // (0 legs, 1 + body, 2 + head, 3 blinking, 4-6 bursting off).
  snowman: { frames: 4, fps: 2 }, "snowball-fx": { frames: 6, fps: 12 }, snowcover: { frames: 7, fps: 8 },
} as const;
export type Anim = keyof typeof ANIMS;
export const SHEET_COLS = Math.max(...Object.values(ANIMS).map((a) => a.frames));
/** Rows of the normal sheet; the winter sheet adds WINTER_ANIMS. */
export const SHEET_ROWS = 12;
export const sheetRows = (winter: boolean) => (winter ? SHEET_ROWS + WINTER_ANIMS.length : SHEET_ROWS);
/** The sheet drawn: its winter version while the winter theme is on (`holiday.ts` `winterOn`). */
export const winterSheet = (sheet: string, winter: boolean) => (winter ? `${sheet}-winter` : sheet);

/** The frame of an animation at a time since it started: loops, except `land` which stops on its last frame. */
export function frameAt(anim: Anim, ms: number): number {
  const a = ANIMS[anim], i = Math.floor(Math.max(0, ms) / 1000 * a.fps);
  return anim === "land" ? Math.min(i, a.frames - 1) : i % a.frames;
}

export const CLASSES = ["Assassin", "Gladiator", "Templar", "Ranger", "Sorcerer", "Spiritmaster", "Cleric", "Chanter"];
export type Gender = "m" | "f";

/** The sheet for a class (as the meter names it), gender and server: white wings for Elyos, black for Asmodians.
 *  null for a class without a mascot (none drawn yet). An unknown faction gets white wings. */
export function sheetFor(job: string, gender: Gender, serverId: number): string | null {
  const cls = CLASSES.find((c) => c.toLowerCase() === job.trim().toLowerCase());
  if (!cls) return null;
  return `${cls.toLowerCase()}-${gender}-${faction(serverId) === "Asmodian" ? "asmo" : "elyos"}`;
}

/** The Puurfect theme's cat: "Little Black Cat - Pixel Art Asset Pack" by Aichan_owo (itch.io), its sheet used as it is
 *  (its licence allows no edits, so no wings and no baked effects): 462 x 766 px, cells 33 wide and 32 high (measured on the
 *  file, 2026-12-03), one row per animation of the pack, frames from the left; `rowFrames` = each row's frame count, the
 *  pack's list (Stand to Sit … Jump out the box); `dy` = px to show a row lower, so the standing cat's feet sit on one line
 *  (the art drifts up to 2 px from row to row). Shown at 4x in a square box: the cells' last column is always empty. */
export const CAT_SHEET = "little-black-cat";
export const CAT = { src: CAT_SHEET, w: 33, h: 32, cols: 14, width: 462, height: 766,
  rowFrames: [4, 4, 4, 5, 5, 5, 5, 4, 8, 4, 3, 7, 3, 7, 13, 6, 8, 3, 5, 3, 2, 4, 2, 5],
  dy: [-1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, -1, -1, -1, -1, -1, -1, -1] } as const;
const SIT = 1, SLEEP = 4, STAND = 6, EAT = 7, WALK = 8, STEALTH = 11, JUMP = 13, ATTACK = 14, LOOP_ATTACK = 15;
const cells = (row: number, cols: number[]): [number, number][] => cols.map((c) => [c, row]);
/** Each mascot animation → the pack's cells, as many as ANIMS' frames. thrown = the curled cat turned by the app.
 *  The winter rows have none (the cat gets no winter look): idle's. */
const CAT_FRAMES: Partial<Record<Anim, [number, number][]>> = {
  idle: cells(STAND, [0, 1, 2, 3]), walk: cells(WALK, [0, 1, 3, 4, 5, 7]), shout: cells(ATTACK, [1, 2, 2, 1]),
  happy: cells(EAT, [0, 1, 2, 3, 2, 1]), celebrate: cells(LOOP_ATTACK, [0, 1, 2, 3, 4, 5]), sad: cells(SLEEP, [0, 1, 2, 3]),
  held: cells(JUMP, [5, 6, 5, 6]), thrown: cells(SLEEP, [0, 0, 0, 0]), dizzy: cells(SIT, [0, 1, 2, 3]), land: cells(JUMP, [2, 1, 0]),
  rift: cells(STEALTH, [0, 2, 4, 6]), fight: cells(ATTACK, [1, 2, 3, 5, 7, 10]),
};
export const catCell = (anim: Anim, frame: number): [number, number] => { const f = CAT_FRAMES[anim] ?? CAT_FRAMES.idle!; return f[frame % f.length]; };
/** The background-position (px) of a frame on the sheet drawn `scale` times its size. */
export const catPos = (anim: Anim, frame: number, scale: number): [number, number] => {
  const [col, row] = catCell(anim, frame);
  return [0 - col * CAT.w * scale, (CAT.dy[row] - row * CAT.h) * scale];
};

// --- mood: what the app tells it ---------------------------------------------------------------------------------

/** How long it shouts after an alert, and cheers or sulks after a cube is opened. */
export const SHOUT_MS = 4_000;
export const CUBE_MS = 5_000;
/** The events: it fights the Dimensional Invasion and the festival critter visits for this long from the event's start
 *  (the player's choice, 2026-11-21); it clings on through the Spacetime Rift while it is open (config `duration`). */
export const FIGHT_MS = 3 * 60_000;
export const FESTIVAL_MS = 3 * 60_000;
/** Cues older than this are dropped (the longest a cue lasts). */
export const CUE_KEEP_MS = 60_000;
/** With nothing going on and the companion's window untouched this long, it dozes off where it stands. */
export const SLEEP_MS = 5 * 60_000;
/** Winter: it unwraps a present this long after today's Advent door is opened. */
export const GIFT_MS = 4_000;
/** Asleep: free to wander (no mood), on the ground, and no input in the window for SLEEP_MS. */
export const asleep = (b: Body, m: Anim | null, now: number, lastInput: number): boolean =>
  !m && (b.state === "idle" || b.state === "walk") && now - lastInput >= SLEEP_MS;

/** shout: an alert's sound (`cueOf`). cheer / sulk: the app's own moments (a list finished, a personal best,
 *  a PvP kill of yours / your death in PvP), for CUBE_MS. gift: today's Advent door opened (winter), for GIFT_MS. */
export type Cue = { kind: "shout" | "cheer" | "sulk" | "gift"; atMs: number };
/** The cue an alert's sound gives (its channel first): event and field-boss alerts → shout. */
export function cueOf(sound: string[]): Cue["kind"] | null {
  return sound.includes("event") || sound.includes("boss") ? "shout" : null;
}

/** The last start of an event at or before `now`. */
export function lastStart(ev: GameEvent, now: number, zone: string): number {
  const t = nextEvent(ev, now - ev.everyHours * 3_600_000, zone); // the one start in (now - period, now]
  return t <= now ? t : nextEvent(ev, now - 2 * ev.everyHours * 3_600_000, zone); // a DST change in between
}
/** What the events ask of the mascot now, from their times (not their alerts, which are off by default):
 *  the rift open, the invasion's first FIGHT_MS, the festival's first FESTIVAL_MS. */
export function eventsNow(now: number, zone: string, events: GameEvent[] = EVENTS) {
  const within = (id: string, ms: (ev: GameEvent) => number) => {
    const ev = events.find((e) => e.id === id);
    return !!ev && now - lastStart(ev, now, zone) < ms(ev);
  };
  return { rift: within("rift", (ev) => ev.duration * 60_000), fight: within("invasion", () => FIGHT_MS), festival: within("shugo", () => FESTIVAL_MS) };
}

export interface MoodInput {
  now: number;
  cues: Cue[];
  cubeInView: boolean;
  lastOpened: { byYou: boolean; atMs: number } | null;
  /** `eventsNow`; none = no event. */
  events?: { rift: boolean; fight: boolean };
  /** The winter theme is on (`winterOn`): the gift and the sparkler only then. */
  winter?: boolean;
  /** The New Year fireworks (`holiday.ts` `newYearShow`): it holds a sparkler. */
  newYear?: boolean;
}
/** What it is doing because of the game, most important first; null = free to wander. */
export function mood(m: MoodInput): Anim | null {
  const since = (k: Cue["kind"]) => Math.min(...m.cues.filter((c) => c.kind === k).map((c) => m.now - c.atMs).filter((d) => d >= 0), Infinity);
  if (since("shout") < SHOUT_MS) return "shout";
  if (since("cheer") < CUBE_MS) return "celebrate";
  if (since("sulk") < CUBE_MS) return "sad";
  if (m.lastOpened && m.now - m.lastOpened.atMs >= 0 && m.now - m.lastOpened.atMs < CUBE_MS) return m.lastOpened.byYou ? "celebrate" : "sad";
  if (m.winter && since("gift") < GIFT_MS) return "gift";
  if (m.winter && m.newYear) return "sparkler";
  if (m.events?.rift) return "rift";
  if (m.events?.fight) return "fight";
  if (m.cubeInView) return "happy";
  return null;
}

// --- body: walking, dragged, thrown, shaken ----------------------------------------------------------------------

/** Where it is: x = its left edge, y = height above the floor (px, up), velocities px/s. */
export interface Body {
  x: number; y: number; vx: number; vy: number;
  dir: 1 | -1; // facing right / left
  state: "idle" | "walk" | "held" | "air" | "land" | "dizzy";
  until: number; // ms timestamp the idle, land or dizzy state ends
  target: number; // where a walk goes
  dizzy: boolean; // shaken while held: dizzy once it lands
  /** Winter only: what it is doing on the ground (a mug of cocoa in a pause, skates on a walk, throwing a snowball).
   *  Every change of state clears it; `until` ends a cocoa or a throw. */
  act?: "cocoa" | "skate" | "snowball";
}
export const GRAVITY = 1800; // px/s²
export const WALK_SPEED = 32; // px/s
/** Winter: a pause is a cup of cocoa this often (pauses come every ~10 s: about once a minute; 5% was once every
 *  3-4 minutes and the player never saw it, 2026-12-01), for this long; and always when it wakes up (`wakeCocoa`). */
export const COCOA_CHANCE = 0.15, COCOA_MS = 8_000;
/** Winter: a walk is on skates this often, at this speed (px/s). */
export const SKATE_CHANCE = 0.25, SKATE_SPEED = 80;
const MAX_THROW = 1600; // px/s
const BOUNCE = 0.55;

export const newBody = (x: number, now: number): Body =>
  ({ x, y: 260, vx: 0, vy: 0, dir: 1, state: "air", until: now, target: x, dizzy: false }); // drops in from above

/** One step of `dt` seconds in a stage `width` × `height` px for a mascot `size` px wide. `rand` ∈ [0, 1).
 *  `winter`: a pause may be a cocoa, a walk may be on skates (one more `rand()` each; none outside winter). */
export function step(b: Body, dt: number, now: number, width: number, height: number, size: number, rand: () => number, winter = false): Body {
  const maxX = Math.max(0, width - size), maxY = Math.max(0, height - size);
  const n = { ...b };
  const cocoa = () => { if (winter && rand() < COCOA_CHANCE) { n.act = "cocoa"; n.until = now + COCOA_MS; } };
  if (n.state === "held") return n;
  if (n.state === "air") {
    n.act = undefined;
    n.vy -= GRAVITY * dt;
    n.x += n.vx * dt; n.y += n.vy * dt;
    if (n.x < 0) { n.x = 0; n.vx = -n.vx * BOUNCE; }
    if (n.x > maxX) { n.x = maxX; n.vx = -n.vx * BOUNCE; }
    if (n.y > maxY) { n.y = maxY; n.vy = -Math.abs(n.vy) * BOUNCE; }
    if (n.y <= 0) {
      n.y = 0; n.vx = 0; n.vy = 0;
      n.state = "land"; n.until = now + 400;
      if (Math.abs(b.vx) > 1) n.dir = b.vx > 0 ? 1 : -1;
    }
    return n;
  }
  n.x = Math.min(maxX, Math.max(0, n.x));
  if (n.state === "land" && now >= n.until) {
    n.act = undefined;
    if (n.dizzy) { n.state = "dizzy"; n.until = now + 2_500; n.dizzy = false; }
    else { n.state = "idle"; n.until = now + 1_000 + rand() * 2_000; }
  } else if (n.state === "dizzy" && now >= n.until) {
    n.state = "idle"; n.until = now + 1_500; n.act = undefined;
  } else if (n.state === "idle" && now >= n.until) {
    n.act = undefined;
    if (rand() < 0.65) {
      n.state = "walk"; n.target = rand() * maxX; n.dir = n.target >= n.x ? 1 : -1;
      if (winter && rand() < SKATE_CHANCE) n.act = "skate";
    } else { n.until = now + 2_000 + rand() * 4_000; cocoa(); }
  } else if (n.state === "walk") {
    const d = n.target - n.x, move = (winter && n.act === "skate" ? SKATE_SPEED : WALK_SPEED) * dt;
    if (Math.abs(d) <= move) { n.x = n.target; n.state = "idle"; n.until = now + 2_000 + rand() * 5_000; n.act = undefined; cocoa(); }
    else { n.dir = d > 0 ? 1 : -1; n.x += n.dir * move; }
  }
  return n;
}

/** Winter: woken up (you came back to the window), it has a cup of cocoa first. Only on the ground. */
export const wakeCocoa = (b: Body, now: number): Body | null =>
  (b.state === "idle" || b.state === "walk" ? { ...b, state: "idle", act: "cocoa", until: now + COCOA_MS } : null);

/** Picked up by the pointer. */
export const grab = (b: Body): Body => ({ ...b, state: "held", vx: 0, vy: 0, dizzy: false, act: undefined });

/** Let go with the pointer's velocity (px/s, y up) after `shakes` direction changes: thrown, or dropped. */
export function release(b: Body, vx: number, vy: number, shakes: number, now: number): Body {
  const cap = (v: number) => Math.max(-MAX_THROW, Math.min(MAX_THROW, v));
  return { ...b, state: "air", vx: cap(vx), vy: cap(vy), dizzy: shakes >= SHAKES_DIZZY, until: now };
}

/** A pointer sample while held: time (ms) and x (px). */
export interface Sample { t: number; x: number; y: number }
export const SHAKES_DIZZY = 4;
/** Quick back-and-forth moves in the last second: horizontal direction changes, each after at least 12 px. */
export function countShakes(samples: Sample[], now: number): number {
  const s = samples.filter((p) => now - p.t <= 1_000);
  let count = 0, dir = 0, from = s[0]?.x ?? 0;
  for (const p of s) {
    const d = p.x - from;
    if (Math.abs(d) < 12) continue;
    const nd = Math.sign(d);
    if (dir && nd !== dir) count++;
    dir = nd; from = p.x;
  }
  return count;
}

/** The pointer's velocity over its last 100 ms (px/s; y up, the screen's y goes down). */
export function throwVelocity(samples: Sample[]): { vx: number; vy: number } {
  const last = samples.at(-1);
  if (!last) return { vx: 0, vy: 0 };
  const first = samples.find((p) => last.t - p.t <= 100) ?? last;
  const dt = (last.t - first.t) / 1000;
  return dt > 0 ? { vx: (last.x - first.x) / dt, vy: -(last.y - first.y) / dt } : { vx: 0, vy: 0 };
}

/** The animation for the body and the mood: being handled wins, then the game's mood, then (winter only) what it is
 *  doing, then walking about. Outside winter a winter row never comes out (the normal sheet has none). */
export function animOf(b: Body, m: Anim | null, winter = false): Anim {
  if (b.state === "held") return "held";
  if (b.state === "air") return "thrown";
  if (b.state === "land") return "land";
  if (b.state === "dizzy") return "dizzy";
  if (m) return m;
  if (winter && b.act === "skate" && b.state === "walk") return "skate";
  if (winter && (b.act === "cocoa" || b.act === "snowball") && b.state === "idle") return b.act;
  return b.state === "walk" ? "walk" : "idle";
}

// --- winter: snowballs thrown at it (a click in winter) build a snowman ------------------------------------------------

/** Every SNOW_PER_LAYER hits a layer of snow from the feet up: legs, body, head (a snowman). Covered, it stays put; it
 *  shakes the snow off SNOW_MELT_MS after the last hit, or at once when you shake it, then throws one back (the player's
 *  wish, 2026-12-01). The shake-off lasts SHAKE_OFF_MS. */
export const SNOW_PER_LAYER = 5, SNOW_LAYERS = 3, SNOW_MELT_MS = 20_000, SHAKE_OFF_MS = 900;
/** shakeUntil: when the shake-off ends (0 = not shaking it off). */
export interface Snow { hits: number; lastHitMs: number; shakeUntil: number }
export const noSnow = (): Snow => ({ hits: 0, lastHitMs: 0, shakeUntil: 0 });
export const layersOf = (s: Snow) => Math.min(SNOW_LAYERS, Math.floor(s.hits / SNOW_PER_LAYER));
/** A snowball landed on it (ignored while it shakes the snow off). */
export const hitSnow = (s: Snow, now: number): Snow => (s.shakeUntil ? s : { ...s, hits: s.hits + 1, lastHitMs: now });
/** It starts shaking the snow off (with no layer on, the count just resets). */
export const shakeOff = (s: Snow, now: number): Snow =>
  (layersOf(s) ? { hits: 0, lastHitMs: s.lastHitMs, shakeUntil: now + SHAKE_OFF_MS } : noSnow());
/** Covered or shaking it off: no walking, skates or cocoa. */
export const snowStuck = (s: Snow) => layersOf(s) > 0 || s.shakeUntil > 0;

/** Each frame: a mood (it has something to do) or the winter's end takes the snow off at once; shaken by the player, or
 *  SNOW_MELT_MS without a hit, it shakes it off; at the shake-off's end it throws a snowball back (`throwBack`). */
export function snowTick(s: Snow, now: number, shaken: boolean, mood: boolean, winter: boolean): { snow: Snow; throwBack: boolean } {
  if (!winter || mood) return { snow: s.hits || s.shakeUntil ? noSnow() : s, throwBack: false };
  if (s.shakeUntil) return now >= s.shakeUntil ? { snow: noSnow(), throwBack: true } : { snow: s, throwBack: false };
  if (s.hits && (shaken || now - s.lastHitMs >= SNOW_MELT_MS)) return { snow: shakeOff(s, now), throwBack: false };
  return { snow: s, throwBack: false };
}

/** Its own throw (the `snowball` row): the ball leaves its hand at SNOWBALL_RELEASE_MS (frame 4); flights at SNOWBALL_SPEED px/s. */
export const SNOWBALL_MS = 600, SNOWBALL_RELEASE_MS = 400, SNOWBALL_SPEED = 520;
/** It throws a snowball (standing still for the row), only from the ground. */
export const throwSnowball = (b: Body, now: number): Body | null =>
  (b.state === "idle" || b.state === "walk" ? { ...b, state: "idle", act: "snowball", until: now + SNOWBALL_MS } : null);

/** A snowball's flight: `snowball-fx.png`'s frame box (left, bottom px) from → to. The splat is drawn on the frame's right
 *  side: a ball flying left is mirrored. */
export interface Throw { atMs: number; from: { x: number; y: number }; to: { x: number; y: number } }
const SPLAT_MS = 4 / EXTRAS["snowball-fx"].fps * 1000;
/** How long the ball flies before it lands. */
export const flightMs = (t: Throw) => Math.hypot(t.to.x - t.from.x, t.to.y - t.from.y) / SNOWBALL_SPEED * 1000;
/** It has landed (whether or not its splat is still drawn: a hidden window skips frames, the hit still counts). */
export const arrived = (t: Throw, now: number) => now - t.atMs >= flightMs(t);
/** Where the ball is: in flight on a shallow arc (frames 0-1), then its splat at `to` (frames 2-5, `done`), then null. */
export function snowballAt(t: Throw, now: number): { x: number; y: number; frame: number; done: boolean } | null {
  const ms = now - t.atMs, dist = Math.hypot(t.to.x - t.from.x, t.to.y - t.from.y), fly = flightMs(t);
  if (ms < 0) return null;
  const fps = EXTRAS["snowball-fx"].fps;
  if (ms < fly) {
    const p = ms / fly, arc = 4 * Math.min(30, dist * 0.1) * p * (1 - p);
    return { x: t.from.x + (t.to.x - t.from.x) * p, y: t.from.y + (t.to.y - t.from.y) * p + arc, frame: Math.floor(ms / 1000 * fps) % 2, done: false };
  }
  if (ms - fly >= SPLAT_MS) return null;
  return { x: t.to.x, y: t.to.y, frame: 2 + Math.min(3, Math.floor((ms - fly) / 1000 * fps)), done: true };
}
/** A snowball the player throws at it (a click in winter): from the nearer window edge to its chest. */
export function incoming(b: Body, size: number, width: number, now: number): Throw {
  const fromLeft = b.x + size / 2 < width / 2, y = b.y + size * 0.15;
  return fromLeft ? { atMs: now, from: { x: -size, y: y + size * 0.4 }, to: { x: b.x - size * 0.45, y } }
    : { atMs: now, from: { x: width, y: y + size * 0.4 }, to: { x: b.x + size * 0.45, y } };
}
/** Its throw back: from its hand to the window edge it faces. */
export function outgoing(b: Body, size: number, width: number, now: number): Throw {
  const y = b.y + size * 0.3;
  return { atMs: now, from: { x: b.x + b.dir * size * 0.4, y }, to: { x: b.dir > 0 ? Math.max(0, width - size) : 0, y } };
}
