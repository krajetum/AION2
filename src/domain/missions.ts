// Duties, commands and the daily mob-Kina counter, as the meter reads them (src-tauri/meter/src/missions.rs: the player's
// recordings of 2026-12-02). Pure: the targets for the tasks, the rewards per week; app/missions.ts applies them.
import { CURRENCIES } from "./wallet.ts";

export interface MeterBoard { owner: string | null; accepted: number; redeemed: number; refreshMs: number; atMs: number }
export interface MeterRedeem { owner: string | null; kind: "duty" | "command" | "unknown"; instance: number; atMs: number; gains: { code: number; amount: number }[] }
export interface MeterPurchase { owner: string | null; merchant: number; goods: number; count: number; atMs: number }
export interface MeterKina { owner: string | null; amount: number; gameMs: number; atMs: number }
/** Season mission counters (`missions.rs`): id (9 digits, `24 T C 1NN 00`, or 220000100 = this week's trophies), value, steps redeemed, game time. */
export interface MeterSeason { owner: string | null; atMs: number; counters: { id: number; value: number; steps: number; ms: number }[] }
/** A shop's goods bought this week as the meter saw it (`missions.rs` `ShopCount`): shop 0 = Wind Breeze, else the merchant;
 *  `bought` = the game's total (+ a merchant's purchases since its list, `buys` = [time, count]), `listMs` = when the list (or
 *  Wind Breeze's total) was read, `resetMs` = the week's end the game sent (Wind Breeze only, else 0). */
export interface MeterShop { owner: string | null; shop: number; goods: number; bought: number; buys: [number, number][]; listMs: number; resetMs: number; atMs: number }
/** A content's attempts left (`missions.rs` `Attempts`, `0c 61`): base, bonus, or the time left (Chaotic). */
export interface MeterAttempts { owner: string | null; content: number; base: number | null; bonus: number | null; msLeft: number | null; atMs: number }
/** An instanced run that ended (`missions.rs` `RunDone`): its event and the name its start gave. */
export interface MeterRun { owner: string | null; event: number; name: string; atMs: number }
export interface MeterMissions { board: MeterBoard | null; redeems: MeterRedeem[]; purchases: MeterPurchase[]; kina: MeterKina | null; season?: MeterSeason | null; shop?: MeterShop[]; runs?: MeterRun[]; attempts?: MeterAttempts[] }

/** A character's week of redeems: how many of each and what they gave (item code → amount). */
export interface DutyWeek { weekMs: number; duties: number; commands: number; gains: Record<string, number> }
/** What was already taken for a character: the board's cycle and count applied, the last redeem and purchase, today's Kina. */
export interface MissionMark {
  refreshMs: number; redeemed: number; redeemMs: number; buyMs: number; kina?: { amount: number; refreshMs: number; capped?: boolean };
  /** The shops' totals already applied this week (`weekMs` = its start), by `${shop}:${goods}`. */
  shop?: { weekMs: number; totals: Record<string, number> };
  /** The last finished run taken (`MeterRun.atMs`). */
  runMs?: number;
  /** Attempts left per content as the game last said them (`0c 61`), shown on the task rows out of game too. */
  attempts?: Record<string, KeptAttempts>;
}
export interface KeptAttempts { base?: number; bonus?: number; msLeft?: number; atMs: number }

/** The tasks the game ticks (seed.ts): the daily ones by seed id (never moved), the weekly command ones by their seed name
 *  (older saves have them under other ids: tasks added later took ids in the middle of the list). A deleted one is left alone. */
export const DUTY_TASK = "daily-1", KINA_TASK = "daily-2";
export const ABYSS_COMMANDS = "Abyss Command Stones (Abyss Command Merchant)", COMMANDS = "Command Algard Quest Scroll (Command Merchant)";
export const KEEP_WEEKS = 5;
export const KINA_CAP = 1_000_000;
const DAY = 86_400_000;

/**
 * Command scrolls by the merchant's goods id (`03 8c`, recordings of 12:31 and 12:54): the Abyss Command Merchant's four
 * rarities (the order of their scroll codes 5323[3-6]…, to confirm in game) and the Command Merchant's one kind.
 */
export const COMMAND_GOODS: Record<number, { task: string; goal: number }> = {
  0x0e4e69bd: { task: ABYSS_COMMANDS, goal: 0 }, // Grey
  0x0e4e69be: { task: ABYSS_COMMANDS, goal: 1 }, // Green
  0x0e4e69bf: { task: ABYSS_COMMANDS, goal: 2 }, // Blue
  0x0e4e69c0: { task: ABYSS_COMMANDS, goal: 3 }, // Gold
  0x0de399fd: { task: COMMANDS, goal: 0 },
};

/**
 * Shop goods → the Buy task and goal their weekly total goes to (recordings of 2026-12-02 15:49-18:42). Wind Breeze = shop 0
 * (1210 = Odyle's Server goal, 13 → 14 of 16; 1209 = its Character goal, 1 of 4), the Abyss shop = merchant 990001, the Nightmare
 * shop = 990003, Morph crafts = shop 1 by recipe. A task named "Category|Name" is looked up by both (two weekly tasks are named
 * "Odyle Energy"). `spill`: the total fills the task's goals in order (Potential Stone: Must 2, then Extra).
 */
export const SHOP_GOODS: Record<string, { task: string; goal: number; spill?: true }> = {
  "0:1210": { task: "Odyle Energy (Wind Breeze Shop)", goal: 0 },
  "0:1209": { task: "Odyle Energy (Wind Breeze Shop)", goal: 1 },
  "0:1172": { task: "Soul Crystal (Wind Breeze Shop)", goal: 0 },
  [`990001:${0x1ddce259}`]: { task: "Potential Stone (Abyss Shop)", goal: 0, spill: true },
  [`990001:${0x1ddce245}`]: { task: "Lesser Abyssal Manastone (Abyss Shop)", goal: 0 },
  [`990001:${0x1ddce244}`]: { task: "Lesser Abyssal Soulstone (Abyss Shop)", goal: 0 },
  [`990003:${0x1dec248f}`]: { task: "Soul Codex (Nightmare Shop)", goal: 0 },
  "1:32070001": { task: "Morph|Odyle Energy", goal: 0 }, // Morph Odyle per server (16 a week)
  "1:32070002": { task: "Morph|Odyle Energy", goal: 1 }, // per character (4)
};

/** This week's total of each known goods the character bought: Wind Breeze's while its week hasn't ended; a merchant's whole
 *  count when its list was read this week, else only its purchases made this week (a list from last week says nothing now). */
export function shopTargets(counts: MeterShop[], name: string, weekStart: number, now: number): { key: string; task: string; goal: number; spill: boolean; total: number; atMs: number }[] {
  const out: { key: string; task: string; goal: number; spill: boolean; total: number; atMs: number }[] = [];
  for (const c of counts) {
    const key = `${c.shop}:${c.goods}`, to = SHOP_GOODS[key];
    if (!to || !sameName(c.owner, name)) continue;
    const total = c.shop === 0 ? (c.resetMs > now ? c.bought : null)
      : c.listMs >= weekStart ? c.bought : (c.buys ?? []).reduce((n, [at, k]) => (at >= weekStart ? n + k : n), 0);
    if (total != null && total > 0) out.push({ key, task: to.task, goal: to.goal, spill: !!to.spill, total, atMs: c.atMs });
  }
  return out;
}

/** A total is applied when it is above the one already applied this week (so an undo, or a count lowered by hand, stays). */
export function shopStep(mark: MissionMark | undefined, key: string, total: number, weekStart: number): boolean {
  const last = mark?.shop && mark.shop.weekMs >= weekStart ? mark.shop.totals[key] ?? 0 : 0;
  return total > last;
}

/** The game's content ids of the attempt counters (`0c 61`, recordings of 2026-12-02 and the player's screenshots) → the weekly
 *  task that shows them; Chaotic Outer Reshanta sends its time left. */
export const ATTEMPT_TASKS: Record<number, string> = {
  1: "Shugo Keys", 4: "Nightmare Tickets", 13: "Chaotic Outer Reshanta", 101: "Daily Dungeon", 80_000_001: "Ascension Trial",
};
export const SHUGO_KEYS = 1;
export const SHUGO_TASK = "Shugo Keys";
export const attemptTask = (content: number): string | null => ATTEMPT_TASKS[content] ?? null;

/** Shugo keys: +3 a day, at most 21 held without special items (the player, 2026-12-02). */
export const SHUGO_DAILY = 3, SHUGO_MAX = 21;

/** Keys used between two readings: the drop of base + bonus, the daily refills of the `days` resets between them added to the
 *  base first (each +3, up to 21: the game sends nothing for those while the companion is off). No reading before: none. */
export function keysUsed(before: KeptAttempts | undefined, after: KeptAttempts, days = 0): number {
  if (before?.base === undefined || after.base === undefined) return 0;
  const base = days > 0 ? Math.max(before.base, Math.min(SHUGO_MAX, before.base + SHUGO_DAILY * days)) : before.base;
  return Math.max(0, base + (before.bonus ?? 0) - after.base - (after.bonus ?? 0));
}

/** The game's numbers as kept: a field it left out is 0 (it leaves out the zeros); a time left once seen and now left out = 0. */
export function keptAttempts(before: KeptAttempts | undefined, a: MeterAttempts): KeptAttempts {
  const msLeft = a.msLeft ?? (before?.msLeft !== undefined ? 0 : undefined);
  const counts = a.base !== null || a.bonus !== null || a.msLeft === null;
  return { ...(counts && { base: a.base ?? 0, bonus: a.bonus ?? 0 }), ...(msLeft !== undefined && { msLeft }), atMs: a.atMs };
}

/** Chaotic Outer Reshanta: its attempt counter (the time left, sent on entering) and its map. */
export const CHAOTIC = 13, CHAOTIC_MAP = 23;

/** Chaotic's time left now: the game's last number, minus the time spent inside since then (`insideSince` = when the companion
 *  saw you enter, null = not inside: it stays). Null when the game never said it. */
export function chaoticLeft(kept: KeptAttempts | undefined, insideSince: number | null, now: number): number | null {
  if (kept?.msLeft === undefined) return null;
  const from = insideSince === null ? now : Math.max(insideSince, kept.atMs);
  return Math.max(0, kept.msLeft - Math.max(0, now - from));
}

/** The weekly task an instanced run counts on, by its event name (recordings of 2026-12-02); sub-events, a Shugo Festival run
 *  (its keys are the task, F3) and anything else: none. */
export function runTask(name: string): string | null {
  if (/_Sub_|_Prepare_/.test(name)) return null;
  if (name.startsWith("BossChallenge_")) return "Nightmare Tickets";
  if (name.startsWith("Dungeon_Awaken_")) return "Ascension Trial";
  if (name.startsWith("DungeonWave_") || name.startsWith("Dungeon_Daily_")) return "Daily Dungeon";
  return null;
}

/** The character's runs that ended after `sinceMs` and this week, with their task. */
export function runSteps(runs: MeterRun[], name: string, sinceMs: number, weekStart: number): { task: string; atMs: number }[] {
  return runs.filter((r) => r.atMs > sinceMs && r.atMs >= weekStart && sameName(r.owner, name))
    .flatMap((r) => { const task = runTask(r.name); return task ? [{ task, atMs: r.atMs }] : []; });
}

const sameName = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The board's cycle, if it is the current one: it ends at `refreshMs`, which must be ahead of now by at most a day (+1 h slack). */
export function boardCount(b: MeterBoard | null | undefined, name: string, now: number): { refreshMs: number; redeemed: number } | null {
  if (!b || !sameName(b.owner, name)) return null;
  return b.refreshMs > now && b.refreshMs - now <= DAY + 3_600_000 ? { refreshMs: b.refreshMs, redeemed: b.redeemed } : null;
}

/** Whether the game's count went up since the one already applied in this cycle (> 0) (a cycle is matched
 *  within a minute: the game's times are not compared exactly). */
export function dutyStep(mark: MissionMark | undefined, b: { refreshMs: number; redeemed: number }): number {
  const same = !!mark && Math.abs(mark.refreshMs - b.refreshMs) < 60_000;
  return Math.max(0, b.redeemed - (same ? mark!.redeemed : 0));
}

/** The duty task's new count when the game's went up: its number, never below what the player ticked himself. */
export const dutyCountAfter = (own: number, redeemed: number) => Math.max(own, redeemed);

/** The character's redeems after `sinceMs` added to their weeks (`weekOf` = the week's start), the last KEEP_WEEKS kept. */
export function takeRedeems(weeks: DutyWeek[], redeems: MeterRedeem[], name: string, sinceMs: number, weekOf: (t: number) => number): { weeks: DutyWeek[]; lastMs: number } {
  let out = weeks.map((w) => ({ ...w, gains: { ...w.gains } }));
  let lastMs = sinceMs;
  for (const r of redeems) {
    if (r.atMs <= sinceMs || !sameName(r.owner, name) || r.kind === "unknown") continue;
    lastMs = Math.max(lastMs, r.atMs);
    const start = weekOf(r.atMs);
    let w = out.find((x) => x.weekMs === start);
    if (!w) out.push((w = { weekMs: start, duties: 0, commands: 0, gains: {} }));
    if (r.kind === "duty") w.duties++; else w.commands++;
    for (const g of r.gains) w.gains[g.code] = (w.gains[g.code] ?? 0) + g.amount;
  }
  out = out.sort((a, b) => b.weekMs - a.weekMs).slice(0, KEEP_WEEKS);
  return { weeks: out, lastMs };
}

/** Command scrolls the character bought after `sinceMs`: each known goods' task goal and how many. */
export function purchaseSteps(purchases: MeterPurchase[], name: string, sinceMs: number): { task: string; goal: number; n: number; atMs: number }[] {
  return purchases.filter((p) => p.atMs > sinceMs && sameName(p.owner, name) && COMMAND_GOODS[p.goods] && p.count > 0)
    .map((p) => ({ ...COMMAND_GOODS[p.goods], n: p.count, atMs: p.atMs }));
}

/** Today's mob Kina as kept: 0 once the board's refresh it was counted toward has passed. */
export function kinaToday(mark: MissionMark | undefined, now: number): number {
  return mark?.kina && mark.kina.refreshMs > now ? mark.kina.amount : 0;
}

/** Rewards seen in the duty and command lists, named by aion2.gaming.tools (its item pages use the game's codes; 2026-12-02:
 *  930100023's page read, the others by their search titles). Codes not found stay numbers (503700036, 210140097). */
export const ITEM_NAMES: Record<number, string> = {
  930100023: "Enhance Stone",
  503700033: "Unknown Fissure Challenge Ticket (Bound)",
  610650014: "Fine Asvata Log",
  531900005: "Fera Soul Crystal (Bound)",
  630900003: "Key: Hidden Cube (Engraved)",
};

/** An item's name for the rewards list: the currencies by name, then ITEM_NAMES, else its code. */
export function itemName(code: number | string): string {
  return CURRENCIES.find((c) => c.code === Number(code))?.name ?? ITEM_NAMES[Number(code)] ?? `Item #${code}`;
}

const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function cleanDutyRewards(raw: any): Record<string, DutyWeek[]> {
  const out: Record<string, DutyWeek[]> = {};
  if (raw && typeof raw === "object") for (const [name, list] of Object.entries<any>(raw)) {
    if (!name.trim() || !Array.isArray(list)) continue;
    const weeks = list.filter((w) => w && ok(w.weekMs) && ok(w.duties) && ok(w.commands) && w.gains && typeof w.gains === "object")
      .map((w): DutyWeek => ({ weekMs: w.weekMs, duties: w.duties, commands: w.commands,
        gains: Object.fromEntries(Object.entries(w.gains).filter(([k, v]) => /^\d+$/.test(k) && ok(v))) as Record<string, number> }))
      .sort((a, b) => b.weekMs - a.weekMs).slice(0, KEEP_WEEKS);
    if (weeks.length) out[name] = weeks;
  }
  return out;
}

export function cleanMissionMarks(raw: any): Record<string, MissionMark> {
  const out: Record<string, MissionMark> = {};
  if (raw && typeof raw === "object") for (const [name, m] of Object.entries<any>(raw)) {
    if (!name.trim() || !m || ![m.refreshMs, m.redeemed, m.redeemMs, m.buyMs].every(ok)) continue;
    const shop = m.shop && ok(m.shop.weekMs) && m.shop.totals && typeof m.shop.totals === "object"
      ? { weekMs: m.shop.weekMs, totals: Object.fromEntries(Object.entries<any>(m.shop.totals).filter(([, v]) => ok(v))) } : undefined;
    out[name] = { refreshMs: m.refreshMs, redeemed: m.redeemed, redeemMs: m.redeemMs, buyMs: m.buyMs, ...(shop && { shop }), ...(ok(m.runMs) && { runMs: m.runMs }), ...(m.attempts && typeof m.attempts === "object" && { attempts: Object.fromEntries(Object.entries<any>(m.attempts).filter(([, a]) => a && ok(a.atMs)).map(([k, a]) => [k, { ...(ok(a.base) && { base: a.base }), ...(ok(a.bonus) && { bonus: a.bonus }), ...(ok(a.msLeft) && { msLeft: a.msLeft }), atMs: a.atMs }])) }),
      ...(m.kina && ok(m.kina.amount) && ok(m.kina.refreshMs) && { kina: { amount: m.kina.amount, refreshMs: m.kina.refreshMs, ...(m.kina.capped === true && { capped: true }) } }) };
  }
  return out;
}
