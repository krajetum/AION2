// Initial data taken from the Google Sheet. Editable later from the app.
import type { Cadence, Goal, Task } from "./types.ts";

type Row = [category: string, name: string, goals?: Goal[], extra?: Partial<Task>];

const levels: Goal[] = [{ label: "Level", target: 50, step: 5 }];
const vp = (v: number, p: number): Goal[] => [{ label: "Wins", target: v }, { label: "Entries", target: p }];
// The Abyss Command Merchant's four rarities, 5 of each a week (the player, 2026-12-02).
const COMMAND_RARITIES: Goal[] = ["Grey", "Green", "Blue", "Gold"].map((label) => ({ label, target: 5 }));

const DAILY_DUNGEON_NOTE = "Entries shared: Daeva Bio-Research Base, Odylium Repository, Crobakhi's Secret Depository (Bound Kina by clear points, since 2026-11-25)";

const SEED: Record<Cadence, Row[]> = {
  daily: [
    ["Buy", "Cloud Merchant (Theostones)", undefined, { note: "Restocks every hour · not for early game" }],
    ["Content", "Duty Quests (Energy/Tickets)", [{ target: 5 }]],
    ["Content", "Pet/Kina Farm", undefined, { note: "Daily cap 1M Bound Kina (field mobs give Bound Kina since 2026-11-18)" }],
  ],
  weekly: [
    ["Content", "Daily Dungeon", undefined, { note: DAILY_DUNGEON_NOTE }],
    ["Content", "Ascension Trial"],
    ["Content", "Shugo Keys"],
    ["Content", "Odyle Energy"],
    ["Content", "Boss Invasion"],
    ["Content", "Nightmare Tickets", undefined, { note: "1x under 1 min" }],
    ["Content", "Arena of Solitude", vp(30, 10)],
    ["Content", "Arena of Cooperation", vp(30, 10)],
    ["Content", "Abyss Siege + Corridors"],
    ["Content", "Sanctuary", undefined, { note: "Abyssal Forge: Ludra · Easy/Normal 2,800, Hard 3,000 item level · Easy 2 h, else 1 h" }],
    ["Content", "Chaotic Outer Reshanta", undefined, { note: "3 h a week, more with Outer Entry Stones · from level 45" }],
    ["Content", "Corroded Decontamination Facility", [{ target: 7 }], { note: "Event Sanctuary until 16 Dec maintenance · 2,100 item level · coins removed every Wednesday" }],
    ["Season Quests", "Battlefield", [{ target: 3 }]],
    ["Season Quests", "Ascension Trial", [{ target: 3 }]],
    ["Season Quests", "Arena", vp(5, 10)],
    ["Season Quests", "Abyss mob", [{ target: 2000 }]],
    ["Season Quests", "Abyss kill/assist", [{ target: 20 }]],
    ["Season Quests", "Abyss Siege", [{ label: "Entries", target: 2 }, { label: "Wins", target: 1 }]],
    ["Season Quests", "Abyss Time"],
    ["Season Quests", "Abyss Boss", [{ target: 5 }]],
    ["Season Quests", "Abyss Bosses", [{ label: "Kaira", target: 10 }, { label: "Argo", target: 3 }, { label: "Nahma", target: 1 }]],
    ["Season Quests", "Abyss Odyle Gathering", [{ target: 30 }]],
    ["Season Quests", "Transcendence Dungeon", [{ label: "Cleared", target: 10 }, { label: "No deaths", target: 3 }, { label: "Under 7 min", target: 1 }]],
    ["Season Quests", "Transcendence Extract Arcana", [{ target: 10 }]],
    ["Season Quests", "Nightmare Bosses", [{ target: 10 }]],
    ["Season Quests", "Nightmare Boss under 1 min", [{ target: 1 }]],
    ["Season Quests", "Elyos Kill Verteron", levels],
    ["Season Quests", "Elyos Kill Altgard", levels],
    ["Buy", "Odyle Energy (Wind Breeze Shop)", [{ target: 20 }]],
    ["Buy", "Soul Crystal (Wind Breeze Shop)", [{ target: 1000 }]],
    ["Buy", "Abyss Command Stones (Abyss Command Merchant)", COMMAND_RARITIES, { note: "Ticked when bought with the companion running" }],
    ["Buy", "Command Algard Quest Scroll (Command Merchant)", [{ target: 12 }], { note: "Ticked when bought with the companion running" }],
    ["Buy", "Soul Codex (Nightmare Shop)", [{ target: 5 }]],
    ["Buy", "Soul Codex Reset (Nightmare Shop)", [{ target: 3 }]],
    ["Buy", "Potential Stone (Abyss Shop)", [{ target: 2 }]],
    ["Buy", "Lesser Abyssal Manastone (Abyss Shop)", [{ target: 50 }]],
    ["Buy", "Lesser Abyssal Soulstone (Abyss Shop)", [{ target: 50 }]],
    ["Morph", "Odyle Energy"],
    ["Morph", "Merit Chests (Abyss Proof)"],
    ["Morph", "Silver Medals"],
  ],
  monthly: [
    ["Buy (Shugo Shop)", "Radiant Odyle", [{ target: 3 }]],
    ["Buy (Shugo Shop)", "Soul Crystal", [{ target: 30 }]],
  ],
};

export function seedTasks(): Task[] {
  const out: Task[] = [];
  for (const [cadence, rows] of Object.entries(SEED) as [Cadence, Row[]][]) {
    rows.forEach(([category, name, goals, extra], i) => {
      out.push({ id: `${cadence}-${i}`, cadence, category, name, enabled: true, order: i, goals, ...extra });
    });
  }
  return out;
}

/** Save-file version the seed matches: older saves get `patchTasks`. */
export const SEED_VERSION = 5;

/** Notes the patch of 2026-11-18 changed: the old seed text → the new one (a note the player edited stays). */
const NOTES_V3: Record<string, string> = {
  "Daily cap 1M Kina": "Pet/Kina Farm",
  "Abyssal Forge: Ludra · Normal 2,800 / Hard 3,000 item level · 1 h": "Sanctuary",
};

/** The seed's changes since a save's version, so saves made before them get them too (once: a task the
 *  player deleted stays deleted). 2: the Sanctuary came out (2026-11-04) and Chaotic Outer Reshanta was added.
 *  3: Ludra Easy and Bound Kina from field mobs (2026-11-18), two notes.
 *  4: the event Sanctuary Corroded Decontamination Facility and the shared daily dungeon entries (2026-11-25).
 *  5: the command tasks' goals, ticked when bought (2026-12-02). */
export function patchTasks(tasks: Task[], version: number): Task[] {
  if (version >= 5) return tasks;
  if (version >= 4) return commandGoals(tasks);
  const seed = (name: string) => seedTasks().find((t) => t.name === name)!;
  let out = tasks;
  if (version < 2) {
    out = out.map((t) => t.cadence === "weekly" && t.name === "Sanctuary" && t.note === "Not in the game yet"
      ? { ...t, enabled: true, note: seed("Sanctuary").note } : t);
    if (!out.some((t) => t.name === "Chaotic Outer Reshanta")) {
      const weekly = out.filter((t) => t.cadence === "weekly");
      const after = weekly.find((t) => t.name === "Sanctuary")?.order ?? Math.max(-1, ...weekly.map((t) => t.order));
      out = [...out, { ...seed("Chaotic Outer Reshanta"), id: "weekly-outer-reshanta", order: after + 0.5 }];
    }
  }
  if (version < 3) out = out.map((t) => t.note && NOTES_V3[t.note] === t.name ? { ...t, note: seed(t.name).note } : t);
  out = out.map((t) => t.cadence === "weekly" && t.name === "Daily Dungeon" && !t.note ? { ...t, note: DAILY_DUNGEON_NOTE } : t);
  if (!out.some((t) => t.name === "Corroded Decontamination Facility")) {
    const weekly = out.filter((t) => t.cadence === "weekly");
    const after = (weekly.find((t) => t.name === "Chaotic Outer Reshanta") ?? weekly.find((t) => t.name === "Sanctuary"))?.order
      ?? Math.max(-1, ...weekly.map((t) => t.order));
    out = [...out, { ...seed("Corroded Decontamination Facility"), id: "weekly-corroded-event", order: after + 0.25 }];
  }
  return commandGoals(out);
}

/** v5: the two command tasks get their goals and note where the player gave them none (by name: older saves have
 *  them under other ids, tasks added since took ids in the middle of the weekly list). */
function commandGoals(tasks: Task[]): Task[] {
  const seeded = seedTasks().filter((x) => x.cadence === "weekly" && x.name.includes("Command") && x.goals);
  return tasks.map((t) => {
    const s = t.cadence === "weekly" && !t.goals?.length ? seeded.find((x) => x.name === t.name) : undefined;
    return s ? { ...t, goals: s.goals, note: t.note ?? s.note } : t;
  });
}

/** Id of the seeded Cloud Merchant task (used for the hourly reminder). */
export const CLOUD_MERCHANT_ID = "daily-0";
