// Labels and number/time formatting shared by the pages.
import type { Cadence } from "../domain/types.ts";
import type { Tab } from "./state.svelte.ts";

/** Sidebar label and page header tagline. */
export const PAGE: Record<Tab, [string, string]> = {
  home: ["Home", "Your day at a glance."],
  daily: ["Daily", "Tasks that reset every day."],
  weekly: ["Weekly", "Tasks that reset every week."],
  monthly: ["Monthly", "Tasks that reset every month."],
  plan: ["Planner", "Best use of the minutes you have."],
  daevanion: ["Daevanion optimizer", "The best glyphs to open next for the stats you want, with the points you have."],
  gearopt: ["Gear optimizer", "Your gear against best in slot, and what to reroll next."],
  season: ["Season", "Season quests as the game counts them: Season Oath Coins and AP redeemed and still possible."],
  crafting: ["Crafting", "Recipes, what to craft, what to buy and the Kina it costs."],
  enhance: ["Enhancement", "What taking a Unique piece to +15 costs, on average and when unlucky."],
  bosses: ["Field Bosses", "Respawn timers from the world map."],
  map: ["Map", "Hidden cubes, where pets' soul points drop and where to gather."],
  pets: ["Pets", "Your pet collection: what is left to collect, and where."],
  dps: ["DPS Meter", "Live damage, healing and damage taken."],
  fights: ["DPS Log", "Every boss fight: personal bests and runs side by side."],
  dummy: ["Training Dummy", "Runs on a training dummy, against the clock or to a damage goal: only your own damage counts."],
  arena: ["PvP Log", "Arena and battlefield matches, PvP kills, assists and deaths."],
  players: ["Players", "Any character's official profile: combat power, item level, stats."],
  guild: ["Static", "Boss alerts in Discord, the members' gear and their boss fights."],
  wiki: ["Wiki", "Dungeons from online guides: requirements, drops, bosses and the rules they share."],
  trophies: ["Trophies", "Badges for what you have done, counted from what the app keeps."],
  news: ["News", "Official announcements from Steam."],
  settings: ["Settings", "Characters, notifications and data."],
  credits: ["Credits", "The people and projects this app is built on, and how to support it."],
};
export const LABEL: Record<Cadence, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Task / goal priority 1 / 2 / 3 (also the Planner's value). */
export const PRIO = ["Optional", "Recommended", "Must"];
/** A priority badge's look: Must stands out, Optional is dimmed. */
export const PRIO_CLASS = ["border-border text-muted-foreground opacity-70", "border-primary/40 text-primary", "border-gold/60 bg-gold/15 text-gold"];

export const num = (n: number) => n.toLocaleString("en-US");
export const pad = (n: number) => String(n).padStart(2, "0");
/** Local "HH:MM". */
export const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export const mins = (m: number) => (m < 1 ? "<1 min" : `${Math.round(m)} min`);
