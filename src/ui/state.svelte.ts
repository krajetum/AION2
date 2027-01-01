// UI state. `ui.data` is a deep $state proxy of the save file: app/ use cases mutate it and the page updates.
import { newTrack, type Track } from "../domain/timeline.ts";
import { SvelteSet } from "svelte/reactivity";
import type { DummyRun, Goal } from "../domain/dummy.ts";
import type { FightRecord, RecentFight } from "../domain/fights.ts";
import type { GuildView } from "../domain/guild.ts";
import type { MeterUpdate } from "../domain/meter.ts";
import type { MeterEvent, Trigger } from "../domain/triggers.ts";
import type { Cue } from "../domain/mascot.ts";
import { CADENCES, type AppData, type Cadence } from "../domain/types.ts";
import { textOf } from "./save-text.svelte.ts";

export type Tab = "home" | Cadence | "plan" | "daevanion" | "gearopt" | "season" | "crafting" | "enhance" | "bosses" | "map" | "pets" | "dps" | "fights" | "dummy" | "arena" | "players" | "guild" | "wiki" | "trophies" | "news" | "settings" | "credits";
export const TABS: Tab[] = ["home", ...CADENCES, "plan", "daevanion", "gearopt", "season", "crafting", "enhance", "bosses", "map", "pets", "dps", "fights", "dummy", "arena", "players", "guild", "wiki", "trophies", "news", "settings", "credits"];
/** Sidebar groups, between Home (top), Wiki (after them) and News / Settings (footer). */
export const GROUPS: [string, Tab[]][] = [["Tasks", [...CADENCES, "season"]], ["Plan", ["plan", "daevanion", "gearopt"]], ["Gear", ["crafting", "enhance"]],
  ["World", ["bosses", "map", "pets"]], ["Combat", ["dps", "fights", "dummy", "arena"]], ["Social", ["players", "guild"]]];
/** The four wiki pages before they became one (old #hashes). */
const OLD_WIKI = ["expeditions", "transcendence", "sanctuary", "mechanics"];
export const tabFromHash = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.includes(h) ? h : OLD_WIKI.includes(h) ? "wiki" : "home";
};

/** The Fight Log as plain objects: fights are added and removed, never changed, and a proxy over their ~2 million
 *  numbers cost hundreds of MB and 1.5 s at each save. */
class Log { fights = $state.raw<FightRecord[]>([]); dummyRuns = $state.raw<DummyRun[]>([]); }
const log = new Log();

export const ui = $state({
  data: undefined as unknown as AppData, // set by main.ts before mounting
  charId: "",
  tab: tabFromHash(), // the page lives in the URL hash so a reload keeps it
  editing: false,
  autostart: false,
  newsError: "",
  now: Date.now(), // 1 s clock (main.ts) for countdowns and live times
  overlay: false, // DPS overlay window open (main.ts follows the "meter-overlay" event)
  meter: undefined as MeterUpdate | undefined, // last meter update (the capture runs from app start, main.ts)
  recent: [] as MeterEvent[], // what the meter saw in the last minutes (main.ts): offered as tasks' triggers
  suggest: null as { taskId: string; triggers: Trigger[] } | null, // after a manual tick: tick it by itself next time?
  chaotic: null as { name: string; since: number } | null, // in Chaotic Outer Reshanta since (main.ts): its time left counts down (memory only)
  recentFights: [] as RecentFight[], // the DPS page's last targets, newest first (memory only: src/domain/fights.ts addRecent)
  // The Fight Log, newest first (its own file: src/infra/fights.ts): replace the list, a change inside it is not seen.
  get fights() { return log.fights; },
  set fights(list: FightRecord[]) { log.fights = list; },
  // Training Dummy runs (their own file: src/infra/dummy.ts), plain objects like the Fight Log: replace the list.
  get dummyRuns() { return log.dummyRuns; },
  set dummyRuns(list: DummyRun[]) { log.dummyRuns = list; },
  // The run the page armed (or auto-start re-armed): what the meter's run with this id is saved as (memory only).
  dummyPlan: null as { id: number; name: string; group: string; goal: Goal } | null,
  // The group the next runs join ("New group" / a group's "Continue"); null = the newest (memory only).
  dummyGroup: null as string | null,
  // Auto-start: a run starts with your first hit on a dummy, and the next is armed when one ends (this PC, localStorage).
  dummyAuto: (() => { try { return localStorage.getItem("aion2-dummy-auto") !== "0"; } catch { return true; } })(),
  mapPin: null as { spot: import("../domain/bosses.ts").BossSpot; name: string } | null, // Field bosses' "Map": a skull on the Map page until another page opens
  lookup: null as { name: string; serverId: number } | null, // a player card's "Full profile": the Players page searches it
  mascotCues: [] as Cue[], // what the mascot reacts to (main.ts alerts, actions.ts `cue`), latest last
  party: 0, // when the last celebration started (actions.ts `celebrate`): parts/Confetti.svelte fires on each change
  gathersAt: 0, // when the others' gathering spots were last read (actions.ts refreshGathers), 0 = not this session
  codes: [] as import("../domain/codes.ts").RedeemCode[], // the shared redeem codes as the Worker last answered (actions.ts refreshCodes), not saved
  codesError: "",
  drops: [] as import("../domain/drops.ts").TwitchDrop[], // the shared Twitch Drops campaigns as the Worker last answered (actions.ts refreshDrops), not saved
  dropsError: "",
  guild: null as GuildView | null, // the guild as the Worker last answered (main.ts syncs it while playing), not saved
  updating: "", // the update in progress or its error, shown in the update banner
  update: undefined as { version: string; install: () => Promise<void> } | undefined, // a newer release (main.ts checkUpdate), offered by a banner
});

/** Tasks finished from the Planner page: kept on screen (ticked) so the tick is visible and can be undone. */
export const doneHere = new SvelteSet<string>();
/** Expanded news gids, kept when leaving the News page. */
export const openNews = new SvelteSet<string>();

/** The save file's JSON. The map's and gathering's lists (80% of it) are parts of their own: most change only at a download. */
export const dataText = textOf(() => ui.data, ["map", "gathering"]);

/** The running boss fight second by second (main.ts samples it each meter update) for the DPS page's chart.
 *  Raw state, replaced (not mutated) on each update: no deep proxy over a few thousand numbers 5 times a second. */
class Live { track = $state.raw<Track>(newTrack()); }
export const live = new Live();
