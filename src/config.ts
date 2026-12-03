// =====================================================================
//  EU SERVER TIMES — THE ONLY PLACE TO EDIT THEM
//  Every value below is TO VERIFY in game (from guides, not official).
//  Times are wall-clock times in the given time zone (DST handled).
// =====================================================================

export interface ResetConfig {
  timeZone: string;
  daily: { hour: number; minute: number };
  /** weekday: 0 = Sunday, 1 = Monday, ... 6 = Saturday */
  weekly: { weekday: number; hour: number; minute: number };
  /** day > days in the month → last day of the month */
  monthly: { day: number; hour: number; minute: number };
  /** minute of each hour when the Cloud Merchant restocks */
  cloudMerchantMinute: number;
}

export const RESET_CONFIG: ResetConfig = {
  timeZone: "UTC",
  daily: { hour: 7, minute: 0 },              // TO VERIFY (guides: 07:00 UTC)
  weekly: { weekday: 3, hour: 7, minute: 0 }, // TO VERIFY (guides: Wednesday 07:00 UTC)
  monthly: { day: 1, hour: 7, minute: 0 },    // TO VERIFY
  cloudMerchantMinute: 0,                     // TO VERIFY
};

/** Recurring event: starts at `minute` of every `everyHours`-th hour, counted from `firstHour` (RESET_CONFIG.timeZone).
 *  duration = minutes the Planner reserves for it. */
export interface GameEvent { id: string; name: string; everyHours: number; minute: number; firstHour: number; duration: number; /** wall clock of this event, if not RESET_CONFIG.timeZone */ timeZone?: string }

export const EVENTS: GameEvent[] = [
  { id: "shugo", name: "Shugo Festival", everyHours: 1, minute: 0, firstHour: 0, duration: 10 },        // TO VERIFY (time + duration)
  { id: "invasion", name: "Dimensional Invasion", everyHours: 1, minute: 30, firstHour: 0, duration: 10 }, // TO VERIFY (time + duration)
  // 02:00, 05:00 … Paris time, DST included: guides 2:00 CEST in Oct, a player saw 11:00 CET on 2026-11-09 (a fixed UTC grid is off by 1 h in winter)
  // duration: open 10 minutes (mein-mmo.de, "You only have 10 minutes to find and traverse one of the portals"; playnews.gg: "a few minutes")
  { id: "rift", name: "Spacetime Rift", everyHours: 3, minute: 0, firstHour: 2, duration: 10, timeZone: "Europe/Paris" }, // TO VERIFY (duration)
];

/** Guild > Raid plan: the week's grid is in this zone (one grid for the whole guild), and these hours can't be marked free.
 *  day: 0 = Monday … 6 = Sunday; from/to: whole hours, `to` excluded. Source: the player (guild leader), 2026-11-15. */
export const RAID_PLAN = {
  timeZone: "Europe/Paris",
  blocked: [
    { day: 2, from: 9, to: 15, label: "Maintenance" }, // TO VERIFY (Wednesday 9-15, "usually")
    { day: 3, from: 21, to: 22, label: "Siege" },      // TO VERIFY (Thursday 21-22)
    { day: 5, from: 21, to: 22, label: "Siege" },      // TO VERIFY (Saturday 21-22)
  ],
};

/** The app's Patreon page: the top bar's Patreon button and the Credits page. */
export const PATREON_URL = "https://www.patreon.com/krajetum/join";
/** The crowd Worker (server/): shared boss timers and cube spots.
 *  `VITE_CROWD_URL=http://localhost:8787 npm run dev` points the browser preview at `wrangler dev`. */
export const CROWD_URL = "https://aion2-companion.krajetum.workers.dev";

/** Sentry crash reports (infra/sentry.ts), sent only when the player turns them on in Settings.
 *  Empty = off for everyone. `VITE_SENTRY_DSN` overrides it. A DSN can only send events, so it is safe here. */
export const SENTRY_DSN = "https://0afd49e981b62ffdc003ce13d30dc2be@o4512380557328384.ingest.de.sentry.io/4512380746661968";

/** Current season: its name (= `src/assets/season-missions.json` `season`), first day and end (00:00 in RESET_CONFIG.timeZone).
 *  Both from season guides (allthings.how, wikily.gg, read 2026-12-02); the start sets the season's weeks (Season page totals). */
export const SEASON = { name: "Season 1", start: "2026-09-30", end: "2026-12-16" }; // allthings.how + wikily.gg (2026-12-02): 30 Sep (early access) to 16 Dec; TO VERIFY in game
