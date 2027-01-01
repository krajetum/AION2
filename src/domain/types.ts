import type { ArenaLog } from "./arena.ts";
import type { MapData } from "./map.ts";
import type { CraftData } from "./crafting.ts";
import type { PetCollection } from "./pets.ts";
import type { GenusRead } from "./genus.ts";
import type { GatherData } from "./gathering.ts";
import type { Wallet } from "./wallet.ts";
import type { BossTimer } from "./meter.ts";
import type { Trigger } from "./triggers.ts";

export type Cadence = "daily" | "weekly" | "monthly";
export const CADENCES: Cadence[] = ["daily", "weekly", "monthly"];

/** Numeric goal: "Abyss 2000 mob" → {target:2000}; levels 5..50 → {target:50, step:5}. */
/** `priority`: 3 Must · 2 Recommended · 1 Optional (shown only where set; the Planner uses the task's). */
export interface Goal { label?: string; target: number; step?: number; priority?: number }

export interface Task {
  id: string;
  cadence: Cadence;
  category: string;
  name: string;
  note?: string;
  enabled: boolean;
  order: number;
  goals?: Goal[];
  minutes?: number;  // Planner estimate for the whole task, learned while a session runs
  priority?: number; // 3 Must · 2 Recommended · 1 Optional: a badge where set, and the Planner's value (unset = 2)
  triggers?: Trigger[]; // what the meter sees that ticks it (src/domain/triggers.ts)
}

export interface Character { id: string; name: string }

/** A field boss's respawn alert: minutes before (1–3 leads); repeat = every respawn the map reports, else once. */
export interface BossAlert { leads: number[]; repeat: boolean }

/** counts[i] matches the Task's goals[i]. */
export interface Progress { done: boolean; counts?: number[] }

/** Per-notification settings: on = send it, volume = 0..100 share of the master volume, muted = silent toast. */
export interface Channel { on: boolean; volume: number; muted: boolean; leads?: number[] } // leads: event alerts, minutes before start

export interface Settings {
  warnHours: Record<Cadence, number>;
  quietStart: string; // "HH:MM"
  quietEnd: string;   // "HH:MM"
  mutedUntil: number; // epoch ms
  channels: Record<string, Channel>; // cloud | <event id> | reset | news | check (see CHANNELS in notify.ts)
  sound: boolean;  // master switch: play public/sounds/*.wav with each toast
  volume: number;  // master volume 0..100
  soundTheme: import("./alerts.ts").SoundPreset; // public/sounds/<theme>/ first, missing files fall back to the default ones; "custom" = per channel
  channelThemes: Record<string, import("./alerts.ts").SoundTheme>; // with "custom": channel id → its theme (none = default)
  birthdayVolume: number; // Hopex's birthday song, 5..100: never silent, ignores the master volume and mutes
  planMinutes: number;   // Planner: session length
  planNextHours: number; // Planner: hours until the next session (tasks resetting before it are urgent)
  dpsOverlay: boolean;     // DPS overlay on: shows during fights, hides when idle
  dpsIdleSeconds: number;  // DPS meter: seconds without activity before the fight resets (0 = never)
  overlayFollowGame: boolean; // overlays hide while another window than the game is in front (alt-tab)
  overlayOpacity: number;     // overlays' background opacity, 20..100 %
  eventsOverlay: boolean;     // small always-on-top window with the event countdowns
  cubePopup: boolean;         // small always-on-top popup while a hidden cube is in view
  cubePopupSize: number;      // its scale, 1 = 260 × 96 px
  bossOverlay: boolean;       // the favourite field bosses overlay (Settings › Overlays)
  bossOverlayLead: number;    // minutes before a favourite's respawn it shows there: 5, 10 or 15 (BOSS_LEADS)
  netOverlay: boolean;        // small always-on-top window with the ping and packet loss
  skillOverlay: boolean;      // the picked skills' cooldowns, one small always-on-top square each (src/domain/skill-tracker.ts, src-tauri/src/skill_squares.rs)
  skillSquareSize: number;    // a square's side, logical px (SKILL_SQUARE_SIZES)
  meterWho: "all" | "party" | "me"; // the DPS page's filter (the meter applies it; the overlay follows)
  skillOverlayMode: "combat" | "always"; // squares only in combat (a fight the meter shows or a cast of yours, within the DPS idle seconds) or always; default combat
  soulPopupSize: number;      // the popup's size, 1 = M (SOUL_POPUP_SIZES)
  soulPopupSeconds: number;   // how long the popup stays after the last gain (SOUL_POPUP_SECONDS)
  soulPopup: boolean;         // a few seconds over the game when a kill gives soul points to a pet still needed, or a shard drops (combo)
  radar: boolean;             // always-on-top radar of the cubes around you, to lay over the game's minimap
  radarRange: number;         // its radius, metres
  radarMap: boolean;          // the map under it (else only the dots)
  sumKina: boolean;           // the sidebar's Wallet shows Kina and bound Kina as one total
  followPlaying: boolean;     // the sidebar shows the character the game says you play (a tick under Character), off by default
  radarRound: boolean;        // round (else square)
  overlayPresets: import("./hud.ts").OverlayPreset[]; // "Edit overlays": six layouts (places, switches, popup sizes), named by the player
  overlayPreset: number;      // the preset last saved or loaded, 0..5
  crashReports: boolean;      // send errors and crashes to Sentry (opt-in)
  autoUpdate: boolean;        // install a newer release by itself when the app opens (else the banner offers it)
  betaUpdates: boolean;       // also take pre-release (beta) builds: the beta manifest (src-tauri/src/updates.rs), off by default
  mcpServer: boolean;         // local MCP server for Claude (src-tauri/src/mcp.rs): the DPS Log on 127.0.0.1:47821
  mascot: boolean;            // the mascot of the class you play, walking along the bottom of the window
  mascotGender: "m" | "f";   // its gender
  crowdShare: boolean;       // send the boss timers, cube openings and gathering spots the meter sees to the crowd Worker
  winterTheme: boolean;      // the winter theme and Advent calendar, 1 December to 6 January (src/domain/holiday.ts)
  snow: boolean;             // its falling snow and New Year fireworks
  halloween: boolean;        // the Halloween theme, 25 October to 1 November (colours only)
  classAccent: boolean;      // the accent colour follows the class you play (domain/meter.ts CLASS_COLORS)
  appTheme: AppTheme;        // the app's look, picked in Settings › Display › Themes ("puurfect" = the cat theme)
  celebrate: boolean;        // confetti and the mascot's cheer when a list is finished or a personal best falls
}

/** A theme the player picks (not by date): "puurfect" = the cat theme. */
export type AppTheme = "default" | "puurfect";

/** One undo step: the progress of each touched task before the change (null = it had none). */
export interface UndoEntry { charId: string; label: string; at: number; before: Record<string, Progress | null> }

/** Running Planner session. lastMark = last progress tick, used to time the next one. */
export interface ActivePlan { charId: string; start: number; minutes: number; lastMark: number }

/** Item from the official AION 2 Steam news feed. date = epoch seconds. */
export interface NewsItem { gid: string; title: string; url: string; date: number; contents: string; read?: boolean }


export interface AppData {
  version: number; // seed.ts SEED_VERSION
  tasks: Task[];
  characters: Character[];
  progress: Record<string, Record<string, Progress>>; // charId → taskId → Progress
  lastReset: Record<Cadence, number>; // epoch ms of the last applied reset
  warned: Record<Cadence, number>;    // boundary already warned about
  lastCloudHour: number;              // hour (epoch ms) of the last Cloud Merchant reminder
  warnedEvent: Record<string, number>; // event id → start already warned about
  news: NewsItem[];                   // last fetched news, newest first
  lastNewsGid: string;                // newest gid already toasted
  bosses: BossTimer[];                // field bosses from the maps last opened in game (src/domain/bosses.ts)
  bossAlerts: Record<string, BossAlert>; // world-map boss id → its respawn alert
  bis: import("./bis.ts").BisTable;      // the player's own best-in-slot lists (class → slot → lines), over the bundled ones
  skillTracker: Record<string, import("./skill-tracker.ts").SkillList>; // skill tracker: skills seen and picked, by character name lowercased
  keptLines: import("./keep.ts").KeptLines; // Players › Upgrades: lines the player keeps, per character and slot (src/domain/keep.ts)
  bossDefaulted: number[];               // bosses already armed once by default (BOSS_CHANNELS `armed`): not again after the player turns one off
  bossNames: Record<string, string>;     // world-map boss id → the player's name for a boss the game data doesn't name
  daevanionPresets: import("./daevanion.ts").DaevanionPreset[]; // Plan › Daevanion optimizer: the player's named setups, per class (src/domain/daevanion.ts)
  bossFavorites: string[];               // starred boss ids, in the player's order (Field bosses › Favourites, src/domain/bosses.ts)
  bossSpots: import("./bosses.ts").BossSpots; // boss id → its last position seen in game (the Map button)
  arena: ArenaLog;                    // arena matchup log (src/domain/arena.ts)
  map: MapData;                       // points on the player's own map image (src/domain/map.ts); the image stays out
  pets: Record<string, PetCollection>; // character name → its pet collection as last read (src/domain/pets.ts)
  genus: Record<string, GenusRead>; // character name → its Genus Insight lines as last read (src/domain/genus.ts)
  gathering: GatherData; // your gathering spots and the ones other players shared (src/domain/gathering.ts)
  dutyRewards: Record<string, import("./missions.ts").DutyWeek[]>; // character name → what redeemed duties and commands gave, by week (domain/missions.ts)
  seasonMissions: Record<string, import("./season.ts").SeasonKept>; // character name → the game's season mission counters (domain/season.ts)
  missionMarks: Record<string, import("./missions.ts").MissionMark>; // character name → what the game's missions already ticked
  wallets: Record<string, Wallet>;     // character name → its currencies and Odyle energy as last seen (src/domain/wallet.ts)
  crafting: CraftData;                 // recipes, targets, pieces owned per character, market prices (src/domain/crafting.ts)
  plan?: ActivePlan;
  undo: UndoEntry[]; // newest last, max 30 (src/undo.ts)
  install: string;          // random id of this install for the crowd Worker (one report per install counts)
  serverId: number | null; // game server of the last character the meter saw (crowd boss timers are per server)
  advent: import("./holiday.ts").Advent; // the Advent calendar's doors opened this season
  codes: import("./codes.ts").CodeMarks; // shared redeem codes you redeemed or marked expired (Home > Codes)
  drops: import("./codes.ts").CodeMarks; // shared Twitch Drops campaigns you claimed (`redeemed`) or marked wrong (`expired`), by `dropKey`
  history: import("./history.ts").History; // finished daily cycles per character, Kina per day (src/domain/history.ts)
  guild: import("./guild.ts").GuildLink | null; // the guild this install joined on the crowd Worker (src/domain/guild.ts), with its codes
  settings: Settings;
}
