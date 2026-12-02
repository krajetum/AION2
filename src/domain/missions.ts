// Duties, commands and the daily mob-Kina counter, as the meter reads them (src-tauri/meter/src/missions.rs: the player's
// recordings of 2026-12-02). Pure: the targets for the tasks, the rewards per week; app/missions.ts applies them.
import { CURRENCIES } from "./wallet.ts";

export interface MeterBoard { owner: string | null; accepted: number; redeemed: number; refreshMs: number; atMs: number }
export interface MeterRedeem { owner: string | null; kind: "duty" | "command" | "unknown"; instance: number; atMs: number; gains: { code: number; amount: number }[] }
export interface MeterPurchase { owner: string | null; merchant: number; goods: number; count: number; atMs: number }
export interface MeterKina { owner: string | null; amount: number; gameMs: number; atMs: number }
export interface MeterMissions { board: MeterBoard | null; redeems: MeterRedeem[]; purchases: MeterPurchase[]; kina: MeterKina | null }

/** A character's week of redeems: how many of each and what they gave (item code → amount). */
export interface DutyWeek { weekMs: number; duties: number; commands: number; gains: Record<string, number> }
/** What was already taken for a character: the board's cycle and count applied, the last redeem and purchase, today's Kina. */
export interface MissionMark { refreshMs: number; redeemed: number; redeemMs: number; buyMs: number; kina?: { amount: number; refreshMs: number; capped?: boolean } }

/** Seed ids of the tasks the game ticks (seed.ts): a renamed task keeps them; a deleted one is left alone. */
export const DUTY_TASK = "daily-1", KINA_TASK = "daily-2", ABYSS_COMMANDS = "weekly-30", COMMANDS = "weekly-31";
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

const sameName = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The board's cycle, if it is the current one: it ends at `refreshMs`, which must be ahead of now by at most a day (+1 h slack). */
export function boardCount(b: MeterBoard | null | undefined, name: string, now: number): { refreshMs: number; redeemed: number } | null {
  if (!b || !sameName(b.owner, name)) return null;
  return b.refreshMs > now && b.refreshMs - now <= DAY + 3_600_000 ? { refreshMs: b.refreshMs, redeemed: b.redeemed } : null;
}

/** How many duties to add to the task: the game's count above the one already applied in this cycle (a cycle is matched
 *  within a minute: the game's times are not compared exactly). */
export function dutyStep(mark: MissionMark | undefined, b: { refreshMs: number; redeemed: number }): number {
  const same = !!mark && Math.abs(mark.refreshMs - b.refreshMs) < 60_000;
  return Math.max(0, b.redeemed - (same ? mark!.redeemed : 0));
}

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

/** The refresh the game's Kina count belongs to: the board's next one, else the next 07:00 UTC (the board's, 2026-12-02). */
export function nextRefresh(board: MeterBoard | null | undefined, now: number): number {
  if (board && board.refreshMs > now && board.refreshMs - now <= DAY + 3_600_000) return board.refreshMs;
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7);
  return at > now ? at : at + DAY;
}

/** An item's name for the rewards list: the currencies by name, else its code. */
export function itemName(code: number | string): string {
  return CURRENCIES.find((c) => c.code === Number(code))?.name ?? `Item #${code}`;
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
    out[name] = { refreshMs: m.refreshMs, redeemed: m.redeemed, redeemMs: m.redeemMs, buyMs: m.buyMs,
      ...(m.kina && ok(m.kina.amount) && ok(m.kina.refreshMs) && { kina: { amount: m.kina.amount, refreshMs: m.kina.refreshMs, ...(m.kina.capped === true && { capped: true }) } }) };
  }
  return out;
}
