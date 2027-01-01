// DPS meter bridge to the Rust engine (src-tauri/src/meter.rs): start, controls, "meter-update" and
// "meter-overlay" events. Outside Tauri (npm run dev in a browser) there is no capture, so a clearly
// labelled demo fight stands in, only to preview the UI.
import type { BossTile } from "../domain/bosses.ts";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { SoulPop } from "../domain/soul-pop.ts";
import { buffKey, type BuffTimer, type Cooldown, type SeenPick } from "../domain/skill-tracker.ts";
import { listen } from "@tauri-apps/api/event";
import type { ArenaMatch, BossTimer, DummyRunLive, Kill, MeterUpdate, MeterView, MeterWho, PlayerRow, RecorderStatus } from "../domain/meter.ts";

let started = false;
let last: MeterUpdate | undefined;
const subs = new Set<(u: MeterUpdate) => void>();
const emit = (u: MeterUpdate) => { last = u; subs.forEach((f) => f(u)); };

/**
 * Starts the engine once (main.ts calls it at app start) and calls `fn` with every update.
 * Returns the unsubscribe function.
 */
export function onMeter(fn: (u: MeterUpdate) => void): () => void {
  subs.add(fn);
  if (last) fn(last);
  if (!started) {
    started = true;
    if (isTauri()) {
      listen<MeterUpdate>("meter-update", (e) => emit(e.payload))
        .then(() => invoke<MeterUpdate>("meter_start"))
        .then((u) => { if (!last) emit(u); }) // an event already in is newer (and carries "fighting", which meter_start's answer lacks)
        .catch((e) => console.error("DPS meter failed to start", e));
    } else startDemo();
  }
  return () => { subs.delete(fn); };
}

const call = (cmd: string, args?: Record<string, unknown>) => (isTauri() ? invoke<void>(cmd, args) : demoCall(cmd, args));
export const meterReset = () => call("meter_reset");
export const meterPause = (paused: boolean) => call("meter_pause", { paused });
export const meterTargetMode = (mode: string) => call("meter_target_mode", { mode });
export const meterReconnect = () => call("meter_reconnect");
/** The DPS page's filter, echoed in every update for the overlay (`keepWho`; the meter keeps it until its engine starts). */
export const meterWho = (who: MeterWho) => call("meter_who", { who });
/** Training Dummy runs (the meter's dummy_run.rs; the browser demo scripts one). */
export const dummyArm = (id: number, goal: "time" | "damage", limitMs: number | null, damage: number | null) => call("dummy_arm", { id, goal, limitMs, damage });
/** The armed run's new goal (the meter ignores it once the run started). */
export const dummySetGoal = (id: number, goal: "time" | "damage", limitMs: number | null, damage: number | null): Promise<boolean> =>
  isTauri() ? invoke<boolean>("dummy_set_goal", { id, goal, limitMs, damage }) : Promise.resolve(demoSetGoal(id, goal, limitMs, damage));
export const dummyStop = () => call("dummy_stop");
export const dummyCancel = () => call("dummy_cancel");
/** What the rows are ranked by: damage, healing or damage taken. */
export const meterView = (view: string) => call("meter_view", { view });
/** The rows whose skill breakdown is open: only they get per-skill details. */
export const meterWatch = (ids: number[]) => call("meter_watch", { ids });
/** Turns the overlay on (it shows during fights, now too with showNow, and hides when idle) or off (desktop only). */
export const meterOverlay = (show: boolean, showNow = true) => (isTauri() ? invoke<void>("meter_overlay", { show, showNow }) : Promise.resolve());
/** Hides the overlay until the fight moves again. */
export const meterOverlayHide = () => (isTauri() ? invoke<void>("meter_overlay_hide") : Promise.resolve());
/** Seconds without damage, healing or damage taken before the fight resets and the overlay hides (0 = never). */
export const meterIdle = (secs: number) => (isTauri() ? invoke<void>("meter_idle", { secs }) : Promise.resolve());
/** The event countdown overlay on or off (desktop only). */
export const netOverlay = (show: boolean) => (isTauri() ? invoke<void>("net_overlay", { show }) : Promise.resolve());
/** The favourite field bosses overlay on or off (desktop only). */
export const bossOverlay = (show: boolean) => (isTauri() ? invoke<void>("boss_overlay", { show }) : Promise.resolve());
/** The overlay's tiles (domain/bosses.ts overlayBosses), sent when they change. */
export const sendBossTiles = (tiles: BossTile[]) => (isTauri() ? invoke<void>("boss_tiles", { tiles }) : Promise.resolve());
/** The overlay window: the tiles kept now (the window may be made after they were sent), then each change. Browser: two labelled demo tiles. */
export async function onBossTiles(fn: (t: BossTile[]) => void): Promise<() => void> {
  if (!isTauri()) {
    fn([{ bossId: 1, name: "Demo boss: alive", up: true, timeMs: Date.now() - 120_000 }, { bossId: 2, name: "Demo boss: due", up: false, timeMs: Date.now() + 4 * 60_000 + 30_000 }]);
    return () => {};
  }
  const now = await invoke<BossTile[] | null>("boss_tiles_state");
  if (now) fn(now);
  return listen<BossTile[]>("boss-tiles", (e) => fn(e.payload));
}
/** The Daevanion guide over the game (Plan › Daevanion optimizer's "Show in game"): the shown board's squares, or null = off and
 *  closed. Browser: kept in localStorage for a `#dvguide` preview in another tab. */
const GUIDE_DEMO = "aion2-dvguide-demo";
export function dvGuide(guide: import("../domain/daevanion.ts").DvGuide | null): Promise<void> {
  if (isTauri()) return invoke<void>("dv_guide", { guide });
  try { if (guide) localStorage.setItem(GUIDE_DEMO, JSON.stringify(guide)); else localStorage.removeItem(GUIDE_DEMO); } catch { /* no preview */ }
  return Promise.resolve();
}
/** The guide window: the squares kept now (it may be made after they were sent), then each change. */
export async function onDvGuide(fn: (g: import("../domain/daevanion.ts").DvGuide | null) => void): Promise<() => void> {
  if (!isTauri()) {
    const read = () => { try { const t = localStorage.getItem(GUIDE_DEMO); fn(t ? JSON.parse(t) : null); } catch { fn(null); } };
    read();
    const on = (e: StorageEvent) => { if (e.key === GUIDE_DEMO) read(); };
    addEventListener("storage", on);
    return () => removeEventListener("storage", on);
  }
  const now = await invoke<import("../domain/daevanion.ts").DvGuide | null>("dv_guide_state");
  if (now) fn(now);
  return listen<import("../domain/daevanion.ts").DvGuide>("dv-guide", (e) => fn(e.payload));
}
/** The switch turned from another window (the HUD panel): the main window saves it. */
export const onBossOverlay = (fn: (on: boolean) => void) => (isTauri() ? listen<boolean>("boss-overlay", (e) => fn(e.payload)) : Promise.resolve(() => {}));
/** The skill cooldowns overlay on or off (desktop only). */
export const skillOverlay = (show: boolean) => (isTauri() ? invoke<void>("skill_overlay", { show }) : Promise.resolve());
/** The skills the overlay shows (the picks of the character played, in order). */
export const sendSkillPicks = (picks: SeenPick[]) => (isTauri() ? invoke<void>("skill_picks", { picks }) : Promise.resolve());
/** The overlay window: the picks kept now (the window may be made after they were sent), then each change. Browser: the demo's. */
export async function onSkillPicks(fn: (p: SeenPick[]) => void): Promise<() => void> {
  if (!isTauri()) {
    fn([...DEMO_COOLDOWNS.map(({ skill, name }) => ({ skill, name })), ...DEMO_BUFF_NAMES.map((name) => ({ skill: buffKey(name), name }))]);
    return () => {};
  }
  const now = await invoke<SeenPick[] | null>("skill_picks_state");
  if (now) fn(now);
  return listen<SeenPick[]>("skill-picks", (e) => fn(e.payload));
}
/** Skill squares: one out of its group (a right-click), all out, their side in logical px (Settings › Overlays). */
export const unlinkSkillSquare = (label: string) => (isTauri() ? invoke<void>("skill_square_unlink", { label }) : Promise.resolve());
export const unlinkAllSkillSquares = () => (isTauri() ? invoke<void>("skill_square_unlink_all") : Promise.resolve());
/** The squares only in combat (the DPS meter's activity) or always. */
export const skillOverlayMode = (combat: boolean) => (isTauri() ? invoke<void>("skill_overlay_mode", { combat }) : Promise.resolve());
export const skillSquareSize = (size: number) => (isTauri() ? invoke<void>("skill_square_size", { size }) : Promise.resolve());
/** A square resized by its corner: the new side every square took (logical px), for the setting. */
export const onSkillSquareSize = (fn: (size: number) => void) => (isTauri() ? listen<number>("skill-square-size", (e) => fn(e.payload)) : Promise.resolve(() => {}));
/** The squares linked to another: now, then each change. */
export async function onSkillLinks(fn: (labels: string[]) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  fn(await invoke<string[]>("skill_square_links"));
  return listen<string[]>("skill-links", (e) => fn(e.payload));
}
/** The skill overlay was turned on or off (also from the overlay itself). */
export const onSkillOverlay = (fn: (on: boolean) => void) => (isTauri() ? listen<boolean>("skill-overlay", (e) => fn(e.payload)) : Promise.resolve(() => {}));
/** The soul points popup: the switch, and a combo to show until `untilMs` (domain/soul-pop.ts). */
/** `rows` = pets the popup lists (domain/soul-pop.ts `popRows`): the window grows to fit them (0 = its usual size). */
export const soulsPopup = (on: boolean, pop?: SoulPop, untilMs?: number, scale?: number, rows?: number) =>
  (isTauri() ? invoke<void>("souls_popup", { on, pop, untilMs, scale, rows }) : Promise.resolve());
/** The popup window: the last combo now (the window is made on the first), then each new one. */
export async function onSoulsPop(fn: (p: SoulPop) => void) {
  if (!isTauri()) return;
  const last = await invoke<SoulPop | null>("souls_popup_state");
  if (last) fn(last);
  await listen<SoulPop>("souls-pop", (e) => fn(e.payload));
}
export const eventsOverlay = (show: boolean) => (isTauri() ? invoke<void>("events_overlay", { show }) : Promise.resolve());
/** Overlays: hide while another window than the game is in front, and background opacity (20..100 %). */
export const overlayStyle = (followGame: boolean, opacity: number) =>
  (isTauri() ? invoke<void>("overlay_style", { followGame, opacity }) : Promise.resolve());
/** The overlays' opacity now and on every change (for an overlay window). */
export async function onOpacity(fn: (opacity: number) => void) {
  if (!isTauri()) return fn(90);
  fn(await invoke<number>("overlay_opacity"));
  await listen<number>("overlay-opacity", (e) => fn(e.payload));
}
/** Sets this overlay window's height to its content (desktop only), up to 85 % of the screen; the width
 *  stays as the player left it. Above that the window scrolls. */
let lastHeight = 0;
export async function fitOverlayHeight(px: number) {
  if (!isTauri()) return;
  const h = Math.ceil(Math.min(px, screen.availHeight * 0.85));
  if (Math.abs(h - lastHeight) < 2) return;
  lastHeight = h;
  const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setSize(new LogicalSize(window.innerWidth, h)).catch((e) => console.warn("Overlay resize failed", e));
}
/** The radar on or off (desktop only): cubes around you, north up, to lay over the game's minimap. */
export const radarOverlay = (show: boolean) => (isTauri() ? invoke<void>("radar_overlay", { show }) : Promise.resolve());
/** Sets this overlay window's size (desktop only): the cube popup grows for its "cube opened" picture. */
export async function sizeOverlay(w: number, h: number) {
  if (!isTauri()) return;
  const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setSize(new LogicalSize(Math.round(w), Math.round(h))).catch((e) => console.warn("Overlay resize failed", e));
}
/** The "hidden cube nearby" popup on or off (desktop only): it shows while a known cube is in view. */
export const cubePopup = (show: boolean, scale = 1) => (isTauri() ? invoke<void>("cube_popup", { show, scale }) : Promise.resolve());
/** Hands the engine the cube codes learned in earlier sessions. */
export const meterCubeCodes = (codes: number[]) => (isTauri() ? invoke<void>("meter_cube_codes", { codes }) : Promise.resolve());
/** The Crafting items' game codes: the meter sends their inventory pieces with the wallet. */
export const meterItemCodes = (items: Record<string, { code?: number }>) =>
  (isTauri() ? invoke<void>("meter_item_codes", { codes: Object.values(items).flatMap((it) => (it.code != null ? [it.code] : [])) }) : Promise.resolve());
/** The event overlay was turned on or off (also from the overlay itself). */
export const onNetOverlay = (fn: (on: boolean) => void) => (isTauri() ? listen<boolean>("net-overlay", (e) => fn(e.payload)) : Promise.resolve(() => {}));
export const onEventsOverlay = (fn: (on: boolean) => void) => (isTauri() ? listen<boolean>("events-overlay", (e) => fn(e.payload)) : Promise.resolve(() => {}));
/** The overlay was opened or closed (also from the overlay itself). */
export const onOverlay = (fn: (open: boolean) => void) => (isTauri() ? listen<boolean>("meter-overlay", (e) => fn(e.payload)) : Promise.resolve(() => {}));

/** The crash log (desktop only): where it is and its last part, empty when nothing crashed. */
export const crashLog = () => (isTauri() ? invoke<{ path: string | null; text: string }>("crash_log") : Promise.resolve(null));
/** Packet recorder (desktop only; null in the browser): every frame the meter reads, to a file in Downloads. */
const rec = (cmd: string, args?: Record<string, unknown>) => (isTauri() ? invoke<RecorderStatus>(cmd, args) : Promise.resolve(null));
export interface RecordKinds { combat: boolean; items: boolean; other: boolean }
export const recorderStart = (kinds: RecordKinds, items: Record<number, string>) => rec("recorder_start", { kinds, items });
export const recorderMark = (label: string) => rec("recorder_mark", { label });
export const recorderStop = () => rec("recorder_stop");
export const recorderStatus = () => rec("recorder_status");

// ---------- demo (browser preview only) ----------
let demo = { start: Date.now(), paused: false, who: "all" as MeterWho, view: "damage" as MeterView, mode: "bossTargets", dmg: [0, 0, 0, 0, 0] };
const DEMO_PARTY = [
  { name: "You", job: "Gladiator", rate: 21_000 },
  { name: "Partymate A", job: "Sorcerer", rate: 26_000 },
  { name: "Partymate B", job: "Ranger", rate: 17_000 },
  { name: "Partymate C", job: "Cleric", rate: 6_000 },
  { name: "", job: "Ranger", rate: 9_000 }, // a stranger whose name the game has not sent yet
];
const DEMO_SPLIT = [0.42, 0.28, 0.2, 0.1];
const DEMO_SEEN = Date.now();
const DEMO_BOSSES: BossTimer[] = [
  { mapId: 1, bossId: 101006, name: "Demo boss: Bodyguard Teegant", up: false, timeMs: DEMO_SEEN + 7 * 60_000, seenMs: DEMO_SEEN },
  { mapId: 1, bossId: 101001, name: "Demo boss: Neikel of the East", up: false, timeMs: DEMO_SEEN + 52 * 60_000, seenMs: DEMO_SEEN },
  { mapId: 1, bossId: 101003, name: "Demo boss: Kernon of the West", up: true, timeMs: DEMO_SEEN - 20 * 60_000, seenMs: DEMO_SEEN },
  { mapId: 1110, bossId: 111001, name: "Demo boss: on the Asmodian map", up: true, timeMs: DEMO_SEEN - 5 * 60_000, seenMs: DEMO_SEEN, pos: [-120_000, -150_000, 0] }, // a spot for the Map button
  { mapId: 2, bossId: 2003, name: "Boss 2003", up: false, timeMs: DEMO_SEEN + 7 * 60_000, seenMs: DEMO_SEEN }, // a boss the game data doesn't name
];
const demoPlayer = (id: number, name: string, side: "you" | "ally" | "opponent", job: string, dealt: number, taken: number, deaths: number, gs: number | null) =>
  ({ id, name, side, job, serverId: 1304, dealt, taken, hits: Math.round(dealt / 4000), deaths, level: gs && 45, gearScore: gs, combatPower: gs && gs * 25 });
// Map 9001 (not a dungeon id: those are hidden); opponents named like armory-demo.ts's characters, so their profiles
// are looked up (Demora reads, Demo 1-7 fail at the profile).
const DEMO_MATCH: ArenaMatch = {
  mapId: 9001, startMs: DEMO_SEEN - 15 * 60_000, endMs: DEMO_SEEN - 11 * 60_000, players: [
    demoPlayer(1, "Main", "you", "Gladiator", 410_000, 260_000, 1, 2040),
    demoPlayer(2, "Partymate A", "ally", "Cleric", 120_000, 180_000, 0, 1980),
    demoPlayer(3, "Demora", "opponent", "Sorcerer", 300_000, 300_000, 1, null),
    demoPlayer(4, "Demo 2", "opponent", "Templar", 140_000, 230_000, 2, null),
  ],
};
const DEMO_JOBS = ["Gladiator", "Templar", "Ranger", "Assassin", "Sorcerer", "Spiritmaster", "Cleric", "Chanter"];
// A 10v10 battlefield (map 62) an hour earlier: you, 9 allies, 10 opponents.
const DEMO_BATTLEFIELD: ArenaMatch = {
  mapId: 62, startMs: DEMO_SEEN - 75 * 60_000, endMs: DEMO_SEEN - 62 * 60_000, players: Array.from({ length: 20 }, (_, i) =>
    i === 0 ? demoPlayer(1, "Main", "you", "Gladiator", 690_000, 410_000, 2, 2040)
      : demoPlayer(100 + i, i < 10 ? `Ally ${i}` : i < 17 ? `Demo ${i - 9}` : `Foe ${i}`, i < 10 ? "ally" : "opponent", DEMO_JOBS[i % 8],
        90_000 + i * 13_000, 120_000 + i * 7_000, i % 3, i < 10 ? 1900 + i * 10 : null)),
};
// 56 PvP kills over the last day and a half (28 kills, 14 assists, 14 deaths), some by the matches' opponents: two pages of kills.
const DEMO_KILL_NAMES = ["Demora", "Demo 1", "Demo 2", "Demo 3", "Demo 4", "Demo 5", "Demo 6", "Demo 7", "Demo Broken", "Wanderer"];
const DEMO_KILLS: Kill[] = Array.from({ length: 56 }, (_, i) => ({
  atMs: DEMO_SEEN - (20 + i * 31) * 60_000, kind: (["kill", "kill", "assist", "death"] as const)[i % 4], mapId: i % 5 === 0 ? null : i % 2 ? 1110 : 20,
  other: { ...demoPlayer(200 + (i % 10), DEMO_KILL_NAMES[i % 10], "opponent", DEMO_JOBS[i % 8], 20_000 + i * 900, 40_000 + i * 1_100, 0, null) },
}));

/** Season mission counters as Randronirk's login table of 2026-12-02 16:00 had them (a few cards, weekly ones this week). */
function demoSeason() {
  const now = Date.now();
  const c: [number, number, number][] = [
    [240111000, 3329, 2], [240111100, 180, 2], [240111200, 10000, 3], [240111300, 500, 5], [240111400, 30, 2], [240111500, 1_000_000, 4],
    [240210900, 24, 0], [240211000, 6, 1], [240211100, 65, 0], [241111400, 89, 2], [241111600, 158, 2], [241210800, 1, 0],
    [242112700, 3, 3], [242112800, 3, 3], [243110800, 11, 11], [243210700, 2, 0], [243210800, 1200, 1],
    [244111400, 8, 8], [244111800, 250, 5], [244210800, 1, 0], [244211000, 1, 0], [244211400, 1, 0], [244211700, 3, 0], [244211900, 2, 0],
    [220_000_100, 610, 0],
  ];
  return { owner: "Demo Alt", atMs: now, counters: c.map(([id, value, steps]) => ({ id, value, steps, ms: now - 60_000 })) };
}

/** Three labelled demo skills cast again 3 s after each is ready (browser preview: the skill tracker). */
const DEMO_COOLDOWNS = [
  { skill: 11910000, name: "Demo skill A", cdMs: 8_000 },
  { skill: 11920000, name: "Demo skill B", cdMs: 21_750 },
  { skill: 11930000, name: "Demo skill C", cdMs: 75_000 },
];
function demoCooldowns(now: number): Cooldown[] {
  return DEMO_COOLDOWNS.map((d) => {
    const period = d.cdMs + 3_000;
    return { ...d, icon: null, castMs: demo.start + Math.floor((now - demo.start) / period) * period };
  });
}

const DEMO_BUFF_NAMES = ["Demo buff A", "Demo buff B"];
/** Two labelled demo buffs (browser preview: the buff squares): A on for 10 s of every 16 s, B with 2 stacks for 5 s
 *  of every 8 s (on, off and stacks: every look of a buff square). */
function demoBuffs(now: number): BuffTimer[] {
  const t = now - demo.start, out: BuffTimer[] = [];
  const a = t % 16_000;
  if (a < 10_000) out.push({ abnormal: 1, name: "Demo buff A", icon: null, endMs: now + 10_000 - a, lengthMs: 10_000, stacks: 1, kind: "class" });
  const b = t % 8_000;
  if (b < 5_000) out.push({ abnormal: 2, name: "Demo buff B", icon: null, endMs: now + 5_000 - b, lengthMs: 5_000, stacks: 2, kind: "scroll" });
  return out;
}

/** Demo hit quality: fixed shares of `direct` per player (and skill), so the columns show something. */
function demoQ(direct: number, i: number) {
  const f = (p: number) => Math.round(direct * p);
  return { direct, back: f([0.08, 0.3, 0, 0.12, 0.2][i % 5]), front: f([0.92, 0.7, 1, 0.88, 0.8][i % 5]), perfect: f([0.25, 0.18, 0.31, 0.1, 0.22][i % 5]),
    double: f([0.31, 0.12, 0.2, 0.05, 0.15][i % 5]), multi: f([0.32, 0.4, 0.28, 0, 0.35][i % 5]), multiHits: f([0.6, 0.9, 0.5, 0, 0.7][i % 5]) };
}

/** The browser demo's Training Dummy run: the first hit 1 s after arming, then 90K damage a second, cut like the meter's. */
let demoRun: { id: number; armedAt: number; limitMs: number | null; damage: number | null; end: number | null; stopped: boolean } | null = null;
function demoDummy(now: number): DummyRunLive | undefined {
  const r = demoRun;
  if (!r) return undefined;
  const start = r.armedAt + 1_000, RATE = 90_000;
  const base = { id: r.id, startMs: start, hits: 0, crit: 0, q: demoQ(0, 0), skills: [], perSecond: [], target: "Training Scarecrow (demo)", buffs: [] };
  if (now < start) return { ...base, state: "armed", elapsedMs: 0, damage: 0 };
  let elapsed = (r.end ?? now) - start, state: DummyRunLive["state"] = r.end != null ? (r.stopped ? "stopped" : "done") : "running";
  if (r.end == null && r.limitMs != null && elapsed >= r.limitMs) { elapsed = r.limitMs; r.end = start + elapsed; state = "done"; }
  if (r.end == null && r.damage != null && elapsed / 1000 * RATE >= r.damage) { elapsed = Math.ceil(r.damage / RATE * 1000); r.end = start + elapsed; state = "done"; }
  const damage = Math.round(elapsed / 1000 * RATE), hits = Math.round(elapsed / 400), q = demoQ(hits, 0);
  const perSecond = Array.from({ length: Math.ceil(elapsed / 1000) }, (_, i) => Math.round(RATE * (0.8 + 0.4 * Math.abs(Math.sin(i / 4)))));
  const skills = DEMO_SPLIT.map((share, k) => ({ name: `Demo skill ${k + 1}`, damage: Math.round(damage * share), hits: Math.round(hits * share), casts: k === 3 ? 0 : Math.round(hits * share / 2),
    critRate: 0.3 - k * 0.05, share, dot: k === 3, icon: null, ...(k === 3 ? {} : { q: demoQ(Math.round(hits * share), k) }) }));
  // Each demo skill's seconds (their shares move a little over time), adding up to perSecond as the meter's do.
  const parts = perSecond.map((v, i) => {
    const w = DEMO_SPLIT.map((x, j) => x * (1 + 0.5 * Math.sin(i / 3 + j))), sum = w.reduce((p, y) => p + y, 0);
    const p = w.slice(0, -1).map((x) => Math.round(v * x / sum));
    return [...p, v - p.reduce((a, x) => a + x, 0)]; // the last takes the rounding: each second adds up
  });
  const skillSeries = DEMO_SPLIT.map((_, k) => ({ name: `Demo skill ${k + 1}`, values: parts.map((p) => p[k]) }));
  // A labelled demo shard: one used per direct hit, most hits flagged.
  const shards = q.direct ? [{ name: "Demo Power Shard", used: q.direct }] : [];
  return { ...base, state, elapsedMs: elapsed, damage, hits, crit: Math.round(q.direct * 0.42), q, skills, perSecond, skillSeries, shards, shardHits: Math.round(q.direct * 0.8) };
}

function demoUpdate(): MeterUpdate {
  const t = Date.now() - demo.start;
  if (!demo.paused) demo.dmg = DEMO_PARTY.map((p, i) => Math.round(p.rate * t / 1000 * (0.9 + 0.2 * Math.abs(Math.sin(t / 3000 + i)))));
  const shown = DEMO_PARTY.map((p, i) => ({ p, i })); // every row: the filter is the UI's (domain/meter.ts keepWho), as with the real meter
  const total = shown.reduce((a, { i }) => a + demo.dmg[i], 0) || 1;
  const rows: PlayerRow[] = shown.map(({ p, i }) => ({
    id: i === 4 ? 16546 : i + 1, name: p.name, job: p.job, damage: demo.dmg[i], dps: demo.dmg[i] / Math.max(1, t / 1000),
    share: demo.dmg[i] / total * 100, hps: i === 3 ? 5_200 : 0, heal: i === 3 ? 5.2 * t : 0, combatPower: i < 4 ? [265_800, 231_400, 198_000, 176_500][i] : 0, gearScore: 0, // the game sends CP for you and your party only
    isYou: i === 0, inParty: i < 4, isOthers: false, damageTaken: Math.round([3, 0.5, 0.8, 0.6, 1][i] * t), hitsTaken: Math.round(t / 2000),
    q: demoQ(Math.round(t / 350), i),
    deaths: i === 2 && t > 40_000 ? 1 : 0, deathTimes: i === 2 && t > 40_000 ? [38_500] : [], reviveTimes: i === 2 && t > 40_000 ? [47_200] : [], hits: Math.round(t / 350), critRate: [0.42, 0.31, 0.55, 0.12, 0.38][i], activeMs: Math.round(t * [0.92, 0.81, 0.74, 0.55, 0.88][i]),
    buffs: [
      { id: 22101071, name: "Critical Hit Scroll", upMs: t, own: true, kind: "scroll" as const, icon: null },
      { id: 21601011, name: "Curry Meat Stirfry", upMs: t, own: true, kind: "food" as const },
      { id: 141100071, name: "Gale", upMs: Math.round(t * 0.78), own: i === 1, kind: "buff" as const },
      { id: 19005131, name: "Light of Protection", upMs: Math.round(t * [0.9, 0.85, 0.7, 0.93, 0.6][i]), own: i === 3, kind: "buff" as const },
    ].slice(0, i === 4 ? 3 : 4),
    healSkills: i === 3 ? [{ name: "Demo heal", damage: Math.round(3.6 * t), hits: Math.round(t / 1500), critRate: 0, share: 0.7, dot: false, icon: null },
      { name: "Demo regen", damage: Math.round(1.6 * t), hits: Math.round(t / 1000), critRate: 0, share: 0.3, dot: true, icon: null }] : [],
    skills: DEMO_SPLIT.map((share, k) => ({
      name: `Demo skill ${k + 1}`, damage: Math.round(demo.dmg[i] * share), hits: Math.round(t / 900 / (k + 1)), casts: k === 3 ? 0 : Math.round(t / 2700 / (k + 1)),
      critRate: 0.3 - k * 0.05, share, dot: k === 3, icon: null, ...(k === 3 ? {} : { q: demoQ(Math.round(t / 900 / (k + 1)), i + k) }),
    })),
  })).sort((a, b) => b.damage - a.damage);
  return {
    status: "connected", message: "Demo fight (browser preview, not real data)", port: null, device: null, pingMs: 42,
    paused: demo.paused, partyOnly: demo.who === "party", who: demo.who, view: demo.view, demo: true, cooldowns: demoCooldowns(Date.now()), buffTimers: demoBuffs(Date.now()),
    bosses: DEMO_BOSSES, odyle: { basic: 30, charged: 840, owner: "Demo Alt" }, fighting: !demo.paused,
    // The amounts after the shop of 2026-10-27 12:47.
    wallet: { owner: "Demo Alt", values: { "930100031": 5_061_092, "930100001": 0, "930100003": 225_824, "930100017": 35_085, "930100011": 235, "930100019": 10_620 }, atMs: DEMO_SEEN - 5 * 60_000,
      apGains: [{ amount: 1_200, mapId: 20, atMs: DEMO_SEEN - 50 * 60_000 }, { amount: 35, mapId: 20, atMs: DEMO_SEEN - 40 * 60_000 }, { amount: 800, mapId: 1110, atMs: DEMO_SEEN - 30 * 60_000 }] },
    profile: { name: "Demo Alt", serverId: 1304, job: "Gladiator", level: 45, gearScore: 2040, combatPower: 51_000 },
    // The battlefield first, then the arena match: the log keeps both.
    arena: t < 3000 ? DEMO_BATTLEFIELD : DEMO_MATCH,
    kills: DEMO_KILLS,
    dummyRun: demoDummy(Date.now()),
    // Near Safe Haven, walking slowly; as if read 2 s ago.
    position: { x: -82550 + 40 * Math.sin(t / 20_000) * 100, y: -130802 - (t / 1000) * 30, z: 34431, mapId: 1110, atMs: Date.now() - 2000 },
    // A demo cube 40 m north-east of the demo position: in view for 15 s, then opened (by you, then by
    // someone else, in turns), every 20 s.
    cubes: demoCubes(t),
    missions: { board: null, redeems: [], purchases: [], kina: null, season: demoSeason() },
    // Part of the collection read on 2026-10-26 12:05 (Unstable Spider 1117, Armadon 1046), and two kills since.
    pets: { atMs: DEMO_SEEN - 10 * 60_000, pets: [
      { id: 1117, level: 2, points: 55 }, { id: 1046, level: 2, points: 39 }, { id: 1005, level: 3, points: 0 },
      { id: 1097, level: 1, points: 21 }, { id: 1016, level: 2, points: 12 }, { id: 1039, level: 1, points: 19 },
    ] },
    souls: [
      { entity: 40080, x: -81500, y: -131000, z: 34400, mapId: 1110, kind: 1097, points: 1, atMs: DEMO_SEEN - 4 * 60_000, mobCode: 2100752, mob: "Highland Karnif" },
      { entity: 40081, x: -84000, y: -132500, z: 34400, mapId: 1110, kind: 1005, points: 1, atMs: DEMO_SEEN - 2 * 60_000, mobCode: 2100700, mob: "Demo Maxed Mob" },
    ],
    // Loots of the friend's recording of 2026-10-25 19:16 (610531002 = Agrint), near the demo position.
    loots: [
      { entity: 18041, item: 610531002, x: -82000, y: -131500, z: 34400, mapId: 1110, atMs: DEMO_SEEN - 5 * 60_000, mobCode: 2400214, mob: "Mutated Forest Guardian" },
      { entity: 18041, item: 534660178, x: -82000, y: -131500, z: 34400, mapId: 1110, atMs: DEMO_SEEN - 5 * 60_000, mobCode: 2400214, mob: "Mutated Forest Guardian" },
      { entity: 32522, item: 534660199, x: -83500, y: -129000, z: 34400, mapId: 1110, atMs: DEMO_SEEN - 3 * 60_000, mobCode: 2400221, mob: "Mutated Elim" },
    ],
    fight: { target: { name: "Demo Boss", isBoss: true, maxHp: 40_000_000, currentHp: -1, damageDealt: total }, targetMode: demo.mode, battleTimeMs: t, rows },
  };
}

function demoCubes(t: number) {
  const round = Math.floor(t / 20_000), entity = round + 1;
  const at = { x: -79700, y: -133600 - (t / 1000) * 30, z: 33600 }; // ~8 m below the demo position
  return t % 20_000 < 15_000
    ? { live: [{ entity, code: 1301199, ...at, seenMs: demo.start + round * 20_000 }], opened: [], codes: [1301199] }
    : { live: [], opened: [{ code: 1301199, ...at, byYou: round % 2 === 0, atMs: demo.start + round * 20_000 + 15_000 }], codes: [1301199] };
}

function startDemo() {
  emit(demoUpdate());
  setInterval(() => emit(demoUpdate()), 500);
}

/** The demo's `dummy_set_goal`: armed only (before its first hit, 1 s after arming), as the meter. */
function demoSetGoal(id: number, goal: "time" | "damage", limitMs: number | null, damage: number | null): boolean {
  if (!demoRun || demoRun.id !== id || Date.now() >= demoRun.armedAt + 1_000) return false;
  demoRun.limitMs = goal === "damage" ? null : limitMs;
  demoRun.damage = goal === "damage" ? damage : null;
  return true;
}

async function demoCall(cmd: string, args?: Record<string, unknown>) {
  if (cmd === "meter_reset") demo = { ...demo, start: Date.now(), dmg: [0, 0, 0, 0, 0] };
  if (cmd === "meter_who") { const w = String(args?.who); demo.who = w === "party" || w === "me" ? w : "all"; }
  if (cmd === "meter_view") demo.view = args?.view as MeterView;
  if (cmd === "dummy_arm") demoRun = { id: Number(args?.id), armedAt: Date.now(), limitMs: args?.goal === "damage" ? null : (args?.limitMs as number | null) ?? null,
    damage: args?.goal === "damage" ? Number(args?.damage) : null, end: null, stopped: false };
  if (cmd === "dummy_stop" && demoRun) { if (Date.now() < demoRun.armedAt + 1_000) demoRun = null; else if (demoRun.end == null) { demoRun.end = Date.now(); demoRun.stopped = true; } }
  if (cmd === "dummy_cancel") demoRun = null;
  if (cmd === "meter_pause") demo.paused = !!args?.paused;
  if (cmd === "meter_target_mode") demo.mode = String(args?.mode);
  emit(demoUpdate());
}

// "Edit overlays" (src-tauri/src/meter.rs `hud_edit`): every overlay that is on shows with a frame to drag and
// resize, and the panel window (index.html#hud) talks to the main window, which keeps the presets, by events.
import type { HudLabel, Place } from "../domain/hud.ts";
export const hudEdit = (on: boolean) => (isTauri() ? invoke<void>("hud_edit", { on }) : Promise.resolve());
export const hudCancel = () => (isTauri() ? invoke<void>("hud_cancel") : Promise.resolve());
/** Where each overlay is now (physical pixels). */
export const overlayPlaces = () => (isTauri() ? invoke<[string, Place][]>("overlay_places") : Promise.resolve([] as [string, Place][]));
/** Moves (and sizes) the overlays, open or not. */
export const setOverlayPlaces = (places: [string, Place][]) => (isTauri() ? invoke<void>("overlay_set_places", { places }) : Promise.resolve());
/** Editing or not, now and on every change (for an overlay window). */
export async function onHudEdit(fn: (on: boolean) => void) {
  if (!isTauri()) return;
  fn(await invoke<boolean>("hud_edit_state"));
  await listen<boolean>("hud-edit", (e) => fn(e.payload));
}
/** The tray's "Edit overlays". */
export const onHudOpen = (fn: () => void) => (isTauri() ? listen("hud-open", () => fn()) : Promise.resolve(() => {}));

export type HudCmd =
  | { cmd: "hello" }
  | { cmd: "toggle"; label: HudLabel; on: boolean }
  | { cmd: "save"; slot: number }
  | { cmd: "load"; slot: number }
  | { cmd: "rename"; slot: number; name: string }
  | { cmd: "done" }
  | { cmd: "cancel" };
export interface HudState {
  presets: { name: string; savedMs: number | null }[];
  active: number;
  on: Record<string, boolean>;
}
async function hudEmit(name: string, payload: unknown) {
  if (!isTauri()) return;
  const { emit } = await import("@tauri-apps/api/event");
  await emit(name, payload);
}
export const sendHudCmd = (c: HudCmd) => hudEmit("hud-cmd", c);
export const sendHudState = (s: HudState) => hudEmit("hud-state", s);
export const onHudCmd = (fn: (c: HudCmd) => void) => (isTauri() ? listen<HudCmd>("hud-cmd", (e) => fn(e.payload)) : Promise.resolve(() => {}));
export const onHudState = (fn: (s: HudState) => void) => (isTauri() ? listen<HudState>("hud-state", (e) => fn(e.payload)) : Promise.resolve(() => {}));
