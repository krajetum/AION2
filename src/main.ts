// Startup: load the save file, apply resets, mount the UI, then a 1 s clock for countdowns, resets and notifications.
import { mount } from "svelte";
import { clock, short, type Fight, type MeterUpdate } from "./domain/meter.ts";
import { addFight, addRecent, fightEnded, newBests, targetEnded, toRecord, yourDps } from "./domain/fights.ts";
import { newTrack, perSecond, sample, sampleTrack, trackSeries } from "./domain/timeline.ts";
import { allDone } from "./domain/tasks.ts";
import { CADENCES } from "./domain/types.ts";
import { charFor, eventsFrom, SUGGEST_MS, type MeterEvent } from "./domain/triggers.ts";
import { autoTick } from "./app/auto.ts";
import { settleChaotic, takeMissions } from "./app/missions.ts";
import { takeSeasonMissions } from "./app/season.ts";
import { takeSkillCasts, takeSkillBuffs } from "./app/skill-tracker.ts";
import { picksOf, trackerKey } from "./domain/skill-tracker.ts";
import { CHAOTIC_MAP, KINA_TASK } from "./domain/missions.ts";
import type { Task } from "./domain/types.ts";
import { RESET_CONFIG as C } from "./config.ts";
import { checkNotifications, type Toast } from "./app/notifications.ts";
import { cueOf, CUE_KEEP_MS } from "./domain/mascot.ts";
import { muteForAnHour } from "./app/settings.ts";
import { applyResets } from "./domain/resets.ts";
import { recordKina } from "./domain/history.ts";
import { BUNDLED_DROPS, takeBundledDrops } from "./domain/map.ts";
import petDropsUrl from "./assets/pet-drops.json?url";
import { toast } from "./infra/notifier.ts";
import { loadData } from "./infra/storage.ts";
import { fightsSaved, loadFights, saveFights } from "./infra/fights.ts";
import { loadRuns, runsSaved, saveRuns } from "./infra/dummy.ts";
import { goalAfter, nextArm, takeRun } from "./domain/dummy.ts";
import { findUpdate, getAutostart, installUpdate, isDesktop, mcpServer, onTrayMute, onTrayQuit, openLinksInBrowser } from "./infra/system.ts";
import { act, celebrate, cue, refreshCodes, refreshDrops, refreshGathers, refreshGuild, refreshNews, refreshSouls, remindCodes, save, saveSoon } from "./ui/actions.ts";
import App from "./ui/App.svelte";
import Overlay from "./ui/Overlay.svelte";
import EventsOverlay from "./ui/EventsOverlay.svelte";
import SoulsOverlay from "./ui/SoulsOverlay.svelte";
import NetOverlay from "./ui/NetOverlay.svelte";
import BossOverlay from "./ui/BossOverlay.svelte";
import DvGuideOverlay from "./ui/DvGuideOverlay.svelte";
import SkillSquare from "./ui/SkillSquare.svelte";
import CubeOverlay from "./ui/CubeOverlay.svelte";
import RadarOverlay from "./ui/RadarOverlay.svelte";
import HudPanel from "./ui/HudPanel.svelte";
import EditFrame from "./ui/parts/EditFrame.svelte";
import { wireHud } from "./ui/hud.ts";
import { takeMeterData } from "./app/arena.ts";
import { bossEvery, flushCubes, flushGathers, flushSouls, gameActive, shareFromMeter, syncBosses, syncCubes } from "./app/crowd.ts";
import { uploadFight } from "./app/guild.ts";
import { crashReports } from "./infra/sentry.ts";
import { soulsPopup } from "./infra/meter.ts";
import { freshGains, popGains, popRows, popShowMs, progressText, soulPopupMs, type SoulPop } from "./domain/soul-pop.ts";
import { overlayBosses, tilesChanged, type BossTile } from "./domain/bosses.ts";
import { bossOverlay, onBossOverlay, sendBossTiles, cubePopup, eventsOverlay, meterCubeCodes, meterIdle, meterItemCodes, meterWho, dummyArm, dummyCancel, radarOverlay, meterOverlay, netOverlay, onEventsOverlay, onNetOverlay, onMeter, onSkillOverlay, sendSkillPicks, skillOverlay, skillOverlayMode, skillSquareSize, onSkillSquareSize, onOpacity, onOverlay, overlayStyle } from "./infra/meter.ts";
import { showStatus } from "./ui/overlays.ts";
import { live, ui } from "./ui/state.svelte.ts";

const app = document.getElementById("app")!;

/** A notification, and the mascot's cue: it shouts with the alerts (domain/mascot.ts). */
const alert: Toast = (s, title, body, sound) => {
  const kind = cueOf(sound);
  const now = Date.now();
  if (kind) ui.mascotCues = [...ui.mascotCues.filter((c) => now - c.atMs < CUE_KEEP_MS), { kind, atMs: now }];
  toast(s, title, body, sound);
};

/** A Training Dummy run that just ended (done or stopped) is saved once as the run the page armed; with auto-start on,
 *  the next one is armed in the same group. Time up / goal reached = the "dummy" channel's alert. */
function takeDummyRun(u: MeterUpdate) {
  const run = u.dummyRun, plan = ui.dummyPlan;
  if (!run || !plan || run.id !== plan.id) return; // ids are the app's own clock: exact match is fine
  const p = u.profile;
  const next = takeRun(ui.dummyRuns, run, { name: plan.name, group: plan.group, goal: plan.goal, char: p?.name ?? "", job: p?.job ?? "",
    gearScore: p?.gearScore ?? null, combatPower: p?.combatPower ?? null, mapId: u.position?.mapId ?? null });
  if (!next) return;
  ui.dummyRuns = next;
  saveRuns(next).catch((e) => console.warn("Training Dummy runs not saved", e));
  if (run.state === "done") alert(ui.data.settings, plan.goal.kind === "damage" ? "Damage goal reached" : "Time's up",
    `${plan.name}: ${short(run.damage / Math.max(1, run.elapsedMs / 1000))}/s`, ["dummy", "event"]);
  const arm = nextArm({ auto: ui.dummyAuto, group: ui.dummyGroup ?? plan.group, now: Date.now(), runs: next });
  const goal = goalAfter(plan); // a goal picked just as this run started goes to the next one
  ui.dummyPlan = arm && { ...arm, goal };
  if (!arm) dummyCancel().catch(() => {}); // the meter stops sending the finished run
  else dummyArm(arm.id, goal.kind, goal.kind === "time" ? goal.limitMs : null, goal.kind === "damage" ? goal.damage : null).catch(() => {});
}

/** Before the app closes (Quit, an update): what still waits, and a fight being written. */
const lastSave = async () => { await save(); await fightsSaved(); await runsSaved(); };

let picksFor: string | null = null; // the character whose skill picks the overlay got last

async function main() {
  const data = await loadData();
  ui.charId = data.characters[0].id;
  if (isDesktop()) ui.autostart = await getAutostart().catch(() => false);
  if (isDesktop()) openLinksInBrowser();
  // The pet drops shared with the app (src/assets/pet-drops.json), once per bundle: a separate file, fetched only then.
  if (data.map.bundledDrops !== BUNDLED_DROPS)
    await fetch(petDropsUrl).then((r) => r.json()).then((f) => takeBundledDrops(data.map, f)).catch((e) => console.warn("Bundled pet drops not loaded", e));
  applyResets(data, Date.now(), C);
  checkNotifications(data, Date.now(), alert);
  ui.data = data;
  ui.fights = await loadFights().catch((e) => { console.warn("DPS Log not loaded", e); return []; });
  ui.dummyRuns = await loadRuns().catch((e) => { console.warn("Training Dummy runs not loaded", e); return []; });
  await save();
  if (isDesktop()) await onTrayQuit(lastSave);
  app.textContent = "";
  mount(App, { target: app });

  await meterWho(data.settings.meterWho).catch(() => {}); // kept by the app until the engine starts (the browser demo too)
  if (isDesktop()) {
    await onOverlay((on) => { ui.overlay = on; });
    await meterIdle(data.settings.dpsIdleSeconds).catch(() => {});
    await overlayStyle(data.settings.overlayFollowGame, data.settings.overlayOpacity).catch(() => {});
    // Overlay on: it shows at the first fight (hidden until then).
    if (data.settings.dpsOverlay) await meterOverlay(true, false).catch(() => {});
    // The event overlay saves its switch here, also when closed from its own X.
    await onEventsOverlay((on) => { if (ui.data.settings.eventsOverlay !== on) act(() => { ui.data.settings.eventsOverlay = on; }); });
    if (data.settings.eventsOverlay) await eventsOverlay(true).catch(() => {});
    await onNetOverlay((on) => { if (ui.data.settings.netOverlay !== on) act(() => { ui.data.settings.netOverlay = on; }); });
    if (data.settings.netOverlay) await netOverlay(true).catch(() => {});
    await onBossOverlay((on) => { if (ui.data.settings.bossOverlay !== on) act(() => { ui.data.settings.bossOverlay = on; }); });
    if (data.settings.bossOverlay) await bossOverlay(true).catch(() => {});
    await onSkillOverlay((on) => { if (ui.data.settings.skillOverlay !== on) act(() => { ui.data.settings.skillOverlay = on; }); });
    await skillSquareSize(data.settings.skillSquareSize).catch(() => {});
    await skillOverlayMode(data.settings.skillOverlayMode === "combat").catch(() => {});
    await onSkillSquareSize((size) => { if (ui.data.settings.skillSquareSize !== size) act(() => { ui.data.settings.skillSquareSize = size; }); });
    if (data.settings.skillOverlay) await skillOverlay(true).catch(() => {});
    await meterCubeCodes(data.map.cubeCodes).catch(() => {});
    await meterItemCodes(data.crafting.items).catch(() => {});
    if (data.settings.cubePopup) await cubePopup(true, data.settings.cubePopupSize).catch(() => {});
    if (data.settings.soulPopup) await soulsPopup(true, undefined, undefined, data.settings.soulPopupSize).catch(() => {});
    if (data.settings.radar) await radarOverlay(true).catch(() => {});
    await wireHud();
  }
  // The capture runs from app start: boss timers, Odyle energy, who you play and the arena log need it.
  // Only the latest update is taken: each carries the meter's whole state (kills, gains, loots, position...), and
  // a page slower than the meter's 5 updates a second (the Map with its ~1,400 spots) otherwise fell behind for
  // good: the map still moved minutes after the game was closed (2026-10-28).
  let pending: MeterUpdate | null = null;
  let last: MeterUpdate | undefined; // the previous update: a fight that ended (Fight Log), events for auto-tracked tasks
  let cum: number[] = []; // the running boss fight's samples (domain/timeline.ts)
  let track = newTrack(); // the same for every row and the boss HP: the fight chart
  // The soul points popup's combo, and the gains already shown (none from before the app started).
  let soulPop: SoulPop | null = null, soulsSeen = Date.now();
  onMeter((u) => {
    const first = !pending;
    pending = u;
    if (!first) return;
    setTimeout(() => {
      const latest = pending!;
      pending = null;
      ui.meter = latest;
      const lastFight: Fight | undefined = last?.fight;
      if (targetEnded(lastFight, latest.fight)) ui.recentFights = addRecent(ui.recentFights, { endMs: Date.now(), fight: lastFight });
      if (fightEnded(lastFight, latest.fight)) {
        const rec = toRecord(lastFight, latest.profile, latest.position?.mapId ?? null, Date.now());
        if (cum.length > 1) rec.timeline = perSecond(cum);
        if (track.hp.length > 1) Object.assign(rec, trackSeries(track, lastFight.rows));
        // A personal best on a boss fought before: said out loud (the demo fight never counts).
        const beat = latest.demo ? [] : newBests(ui.fights, rec);
        if (beat.length) celebrate(`Personal best on ${rec.boss}: ${beat.map((b) => (b === "dps" ? `${short(yourDps(rec))}/s` : `killed in ${clock(rec.battleTimeMs)}`)).join(" · ")}`);
        ui.fights = addFight(ui.fights, rec);
        saveFights(ui.fights).catch((e) => console.warn("DPS Log not saved", e));
        if (!latest.demo) uploadFight(ui.data, rec, latest.profile?.serverId);
      }
      takeDummyRun(latest);
      // Your damage second by second, for the fight's timeline: a new one for each target.
      if (targetEnded(lastFight, latest.fight)) { cum = []; track = newTrack(); }
      cum = sample(cum, latest.fight);
      live.track = { ...sampleTrack(track, latest.fight) };
      autoTrack(eventsFrom(last, latest, Date.now()), latest);
      gameMissions(latest);
      // The skill tracker: every skill the character played cast (app/skill-tracker.ts), saved only when one is new or its cooldown changed.
      if (!latest.demo) {
        const casts = takeSkillCasts(ui.data, latest.profile?.name, latest.cooldowns);
        const buffs = takeSkillBuffs(ui.data, latest.profile?.name, latest.buffTimers);
        if (casts || buffs) saveSoon();
      }
      // Another character in game: the overlay shows its picks (also sent by the Settings picker on each tick).
      if (!latest.demo && (latest.profile?.name ?? "") !== picksFor) {
        picksFor = latest.profile?.name ?? "";
        sendSkillPicks(picksOf(ui.data.skillTracker[trackerKey(picksFor)])).catch(() => {});
      }
      chaoticClock(latest);
      // Entering the game or another character: the shared redeem codes still to use, and who gets the rewards.
      if (!latest.demo) remindCodes(latest.profile?.name);
      // The mascot lives your PvP with you: a cheer for a kill of yours, a sulk when you die (nothing from the first update).
      if (last && ui.data.settings.celebrate) {
        const seen = Math.max(0, ...(last.kills ?? []).map((k) => k.atMs));
        for (const k of latest.kills ?? []) if (k.atMs > seen && k.kind !== "assist") cue(k.kind === "kill" ? "cheer" : "sulk");
      }
      // Soul points for a pet still needed, or a shard: the popup over the game (picked before takeMeterData adds them
      // to the collection, shown after it with the pet's new progress).
      const me = latest.profile?.name ?? "";
      const fresh = latest.demo ? null : freshGains(ui.data.pets[me], latest.soulGains ?? latest.souls ?? [], soulsSeen);
      if (fresh) soulsSeen = fresh.lastMs;
      last = latest;
      const shared = shareFromMeter(ui.data, latest); // before takeMeterData: it compares with the saved data
      if (takeMeterData(ui.data, latest) || shared) saveSoon();
      const got = Date.now(), next = fresh && popGains(soulPop, fresh, ui.data.map, got);
      if (next) {
        // Each listed pet's progress after its points (a chest gives several at once), and a longer popup for many.
        const pets = next.pets?.map((l) => ({ ...l, progress: progressText(ui.data.pets[me], l.kind) ?? l.progress }));
        const withPets = { ...next, pets, progress: progressText(ui.data.pets[me], fresh!.points.at(-1)?.kind) ?? next.progress };
        const showMs = popShowMs(soulPopupMs(ui.data.settings.soulPopupSeconds), withPets);
        soulPop = { ...withPets, showMs };
        if (ui.data.settings.soulPopup) soulsPopup(true, soulPop, got + showMs, undefined, popRows(soulPop).length).catch(() => {});
      }
    });
  });
  if (isDesktop()) await onTrayMute(() => act(() => muteForAnHour(ui.data, Date.now())));

  crashReports(data.settings.crashReports).catch((e) => console.warn("Crash reports not started", e));
  mcpServer(data.settings.mcpServer).catch((e) => console.warn("MCP server not started", e));
  if (isDesktop()) checkUpdate(true);
  refreshNews();
  refreshCodes();
  refreshDrops();
  crowdBosses();
  crowdCubes();
  refreshGathers();
  refreshSouls();
  refreshGuild(false);
  let ticks = 0;
  setInterval(async () => {
    ui.now = Date.now();
    sendTiles(ui.now);
    if (++ticks % 1800 === 0) { refreshNews(); refreshCodes(); refreshDrops(); } // every 30 min
    if (ticks % 21600 === 0 && isDesktop()) checkUpdate(); // every 6 h: the app can stay in the tray for days
    // Other players' boss timers every 2 min and cube spots every hour, only while you play.
    if (ticks % bossEvery === 0 && gameActive(ui.now)) { crowdBosses(); refreshGuild(true); }
    // Out of game the guild every 15 min: an officer's call-up reminder reaches you with the app in the tray.
    else if (ticks % 900 === 0 && ui.data.guild) refreshGuild(false);
    if (ticks % 3600 === 0 && gameActive(ui.now)) crowdCubes();
    if (ticks % 600 === 0) flushCubes(ui.data);
    // Gathering spots: yours sent every 5 min, the others' read every 10 min while you play (and when the Map's layer opens).
    if (ticks % 300 === 0) flushGathers(ui.data).then((moved) => { if (moved) save(); });
    if (ticks % 600 === 0 && gameActive(ui.now)) refreshGathers();
    if (ticks % 300 === 150) flushSouls(ui.data).then((moved) => { if (moved) save(); });
    if (ticks % 600 === 300 && gameActive(ui.now)) refreshSouls();
    if (ticks % 15) return; // every 15 s: resets and notifications
    const now = Date.now();
    const reset = applyResets(ui.data, now, C).length > 0;
    // Each character's Kina as last seen today (the Wallet's sparkline, domain/history.ts).
    let kina = false;
    for (const [name, w] of Object.entries(ui.data.wallets)) kina = recordKina(ui.data.history, name, w.values, now) || kina;
    if (checkNotifications(ui.data, now, alert, ui.guild?.callups) || reset || kina) await save();
  }, 1000);
}

// The favourite bosses overlay's tiles, worked out on the main window's clock and sent only when they change
// (the window counts down by itself): favourites alive or due within the lead from Settings.
let tilesSent: BossTile[] | null = null;
function sendTiles(now: number) {
  const s = ui.data.settings;
  const tiles = s.bossOverlay ? overlayBosses(ui.data.bosses, ui.data.bossFavorites, ui.data.bossNames, now, s.bossOverlayLead) : [];
  if (tilesSent && !tilesChanged(tilesSent, tiles)) return;
  tilesSent = tiles;
  sendBossTiles(tiles).catch(() => {});
}

// Auto-tracked tasks: the events tick the played character's tasks; they stay a few minutes as trigger suggestions.
const entered = new Map<string, number>(); // task id → the map entry that last ticked it
function autoTrack(evs: MeterEvent[], u: MeterUpdate) {
  if (!evs.length) return;
  const now = Date.now();
  ui.recent = [...ui.recent, ...evs].filter((e) => now - e.atMs <= SUGGEST_MS);
  const char = charFor(ui.data.characters, u.profile?.name);
  if (char) tickedByGame(char, () => evs.flatMap((ev) => autoTick(ui.data, char.id, ev, entered)));
}

// The duties redeemed, command scrolls bought, the Kina cap (app/missions.ts) and the season counters, on the character played.
function gameMissions(u: MeterUpdate) {
  if (u.demo || !u.missions) return;
  const char = charFor(ui.data.characters, u.profile?.name);
  // Season mission counters (app/season.ts): kept per character name, saved when the game changed one.
  if (char && takeSeasonMissions(ui.data, u.missions.season, char.name, Date.now())) saveSoon();
  let cap = false;
  const ticked = char ? tickedByGame(char, () => {
    const got = takeMissions(ui.data, u.missions, char.id, char.name, Date.now()); // saved under the app's name (any case)
    cap = got.capReached;
    if (got.changed && !got.ticked.length) saveSoon();
    return got.ticked;
  }) : [];
  const s = ui.data.settings;
  // Said once: the "Ticked by the game" toast names the Kina task when it ticked it.
  if (cap && !ticked.some((t) => t.id === KINA_TASK) && s.channels.auto?.on && !(s.mutedUntil > Date.now()))
    toast(s, "Kina cap reached", `${u.profile?.name}: 1,000,000 Kina from mobs today`, ["auto", "check"]);
  return ticked;
}

/** Chaotic Outer Reshanta's time left counts down while the character is in it with the game running (the player's wish,
 *  2026-12-02): leaving the map or the game closing keeps what is left; the game's next number (on entering) starts it again. */
function chaoticClock(u: MeterUpdate) {
  const char = u.demo ? undefined : charFor(ui.data.characters, u.profile?.name);
  const inside = !!char && u.status === "connected" && u.position?.mapId === CHAOTIC_MAP;
  const now = Date.now(), c = ui.chaotic;
  if (c && (!inside || c.name !== char!.name)) {
    if (settleChaotic(ui.data, c.name, c.since, now)) saveSoon();
    ui.chaotic = null;
  }
  if (inside && !ui.chaotic) ui.chaotic = { name: char!.name, since: now };
}

/** Runs ticks the game made for a character and says them: a toast, the status line with Ctrl+Z, the party for a finished list. */
function tickedByGame(char: { id: string; name: string }, run: () => Task[]): Task[] {
  const now = Date.now();
  const wasAll = CADENCES.filter((c) => allDone(ui.data, char.id, c));
  const ticked = run();
  if (!ticked.length) return ticked;
  save();
  const s = ui.data.settings, mine = char.id === ui.charId, names = [...new Set(ticked.map((t) => t.name))].join(" · ");
  if (s.channels.auto?.on && !(s.mutedUntil > now)) toast(s, mine ? "Ticked by the game" : `Ticked by the game: ${char.name}`, names, ["auto", "check"]);
  const ticks = `Ticked by the game: ${names}${mine ? " (Ctrl+Z to undo)" : ` (${char.name})`}`;
  // The tick that finished a list: the same line, with the party.
  const finished = CADENCES.filter((c) => !wasAll.includes(c) && allDone(ui.data, char.id, c));
  if (finished.length) celebrate(`${ticks}. Every ${finished.join(" and ")} task is done.`);
  else showStatus(ticks);
  return ticked;
}

async function crowdBosses() {
  if (await syncBosses(ui.data)) await save();
}

async function crowdCubes() {
  const { changed, codes } = await syncCubes(ui.data);
  if (codes && isDesktop()) await meterCubeCodes(ui.data.map.cubeCodes).catch(() => {});
  if (changed) await save();
}

// Update from GitHub Releases. When the app opens (`atStart`) and `settings.autoUpdate` is on (the default), a newer
// release installs by itself (`settings.betaUpdates`: pre-releases too); later checks (every 6 h, the app may be in use) only offer it in the banner (App.svelte).
// The Windows installer closes and relaunches the app itself. A failed install leaves the banner to try again.
async function checkUpdate(atStart = false) {
  try {
    const update = await findUpdate(ui.data.settings.betaUpdates);
    if (!update || update.version === ui.update?.version) return;
    ui.update = { version: update.version, install: () => installUpdate(update, lastSave) };
    if (atStart && ui.data.settings.autoUpdate) {
      ui.updating = `Updating to ${update.version}…`;
      await installUpdate(update, lastSave).catch((e) => { ui.updating = `Update failed: ${e}`; });
    }
  } catch (e) { console.warn("Update check failed", e); }
}

// The overlay windows load this page too (index.html#overlay = DPS, #events = event countdowns): they show
// only that, without the save file, resets or notifications, which stay with the main window.
function overlay(page: typeof Overlay) {
  document.documentElement.classList.add("overlay");
  document.body.classList.add("overlay");
  app.textContent = "";
  mount(page, { target: app });
  // "Edit overlays": a frame to drag and resize this window by (ui/parts/EditFrame.svelte). Not the Daevanion guide: its own
  // border moves and resizes it, and the frame's fill would hide its squares.
  if (location.hash !== "#dvguide") {
    const frame = document.createElement("div");
    document.body.append(frame);
    mount(EditFrame, { target: frame, props: { label: location.hash.slice(1) } });
  }
  // Background opacity from Settings (the window itself is transparent).
  onOpacity((o) => document.documentElement.style.setProperty("--ov-alpha", `${o}%`));
  followTheme();
}

// The app theme (Puurfect) in a window without the save file (overlays, the HUD panel): the main window mirrors
// settings.appTheme into localStorage (App.svelte), followed live through the `storage` event; colours only.
function followTheme() {
  const html = document.documentElement;
  const apply = () => {
    let t: string | null = null;
    try { t = localStorage.getItem("aion2-theme"); } catch { /* default look */ }
    if (t === "puurfect") html.dataset.theme = t; else delete html.dataset.theme;
  };
  apply();
  addEventListener("storage", (e) => { if (e.key === "aion2-theme") apply(); });
}

// One skill square of the cooldowns overlay (index.html#skill-<base>): no edit frame (too small; it marks itself).
function skillSquare() {
  document.documentElement.classList.add("overlay");
  document.body.classList.add("overlay");
  app.textContent = "";
  mount(SkillSquare, { target: app, props: { label: location.hash.slice(1) } });
  onOpacity((o) => document.documentElement.style.setProperty("--ov-alpha", `${o}%`));
  followTheme();
}

// The "Edit overlays" panel: its own card on a transparent window.
function hudPanel() {
  for (const el of [document.documentElement, document.body]) el.style.background = "transparent";
  app.textContent = "";
  followTheme();
  mount(HudPanel, { target: app });
}

const page = { "#overlay": Overlay, "#events": EventsOverlay, "#cube": CubeOverlay, "#radar": RadarOverlay, "#net": NetOverlay, "#souls": SoulsOverlay, "#bossfav": BossOverlay, "#dvguide": DvGuideOverlay }[location.hash];
(location.hash === "#hud" ? Promise.resolve(hudPanel()) : /^#skill-\d+$/.test(location.hash) ? Promise.resolve(skillSquare()) : page ? Promise.resolve(overlay(page)) : main()).catch((e) => { app.textContent = "Startup error: " + e; console.error(e); });
