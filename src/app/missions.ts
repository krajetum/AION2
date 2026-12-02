// The game ticks tasks (domain/missions.ts): the duties redeemed today on the daily "Duty Quests" task, the command scrolls bought
// on the weekly command tasks, the Kina cap on "Pet/Kina Farm"; what each redeem gave into the character's week. Each tick is
// normal undoable progress; marks per character keep a resend, a restart or an undo from counting it again.
import { RESET_CONFIG } from "../config.ts";
import { boardCount, dutyCountAfter, dutyStep, KINA_CAP, KINA_TASK, DUTY_TASK, attemptTask, CHAOTIC, chaoticLeft, keptAttempts, keysUsed, purchaseSteps, runSteps, SHUGO_KEYS, SHUGO_TASK, shopStep, shopTargets, takeRedeems, type MeterMissions, type MissionMark } from "../domain/missions.ts";
import { isDone } from "../domain/tasks.ts";
import { lastBoundary, nextBoundary } from "../domain/time.ts";
import type { AppData, Task } from "../domain/types.ts";
import { progressOf, setCount, setDone, trackProgress } from "./progress.ts";

export interface MissionsTaken { ticked: Task[]; changed: boolean; capReached: boolean }

const sameName = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The meter's missions for the character played (`name`, its tasks under `charId`). */
export function takeMissions(data: AppData, m: MeterMissions | null | undefined, charId: string | undefined, name: string | undefined, now: number): MissionsTaken {
  const out: MissionsTaken = { ticked: [], changed: false, capReached: false };
  if (!m || !charId || !name?.trim()) return out;
  const mark: MissionMark = (data.missionMarks[name] ??= { refreshMs: 0, redeemed: 0, redeemMs: 0, buyMs: 0 });
  const task = (key: string) => {
    const [cat, nm] = key.includes("|") ? key.split("|") : [null, key]; // "Category|Name" when two tasks share the name
    return data.tasks.find((t) => t.id === key) ?? data.tasks.find((t) => t.cadence === "weekly" && t.name === nm && (cat === null || t.category === cat));
  };
  // Adds n to a goal (clamped to its target), as one undo step; true if it moved.
  const add = (key: string, goal: number, n: number, at: number, to?: (before: number) => number) => {
    const t = task(key);
    if (!t?.goals?.[goal] || n <= 0) return false;
    const id = t.id, before = progressOf(data, charId, id).counts?.[goal] ?? 0;
    const after = to ? to(before) : before + n;
    if (before >= t.goals[goal].target || after <= before) return false;
    trackProgress(data, charId, id, at, () => setCount(data, charId, id, goal, after));
    if (!out.ticked.includes(t)) out.ticked.push(t);
    return true;
  };

  // Duties: when the game's count goes up in this cycle, the task takes it (never below the player's own ticks).
  const b = boardCount(m.board, name, now);
  if (b) {
    const n = dutyStep(mark, b);
    if (n > 0) add(DUTY_TASK, 0, n, now, (own) => dutyCountAfter(own, b.redeemed));
    if (n > 0 || Math.abs(mark.refreshMs - b.refreshMs) >= 60_000) {
      mark.refreshMs = b.refreshMs;
      mark.redeemed = b.redeemed;
      out.changed = true;
    }
  }

  // What each redeem gave, per week (the weekly reset's).
  const r = takeRedeems(data.dutyRewards[name] ?? [], m.redeems, name, mark.redeemMs, (t) => lastBoundary("weekly", t, RESET_CONFIG));
  if (r.lastMs > mark.redeemMs) {
    data.dutyRewards[name] = r.weeks;
    mark.redeemMs = r.lastMs;
    out.changed = true;
  }

  // Command scrolls bought.
  for (const s of purchaseSteps(m.purchases, name, mark.buyMs)) {
    add(s.task, s.goal, s.n, s.atMs);
    mark.buyMs = Math.max(mark.buyMs, s.atMs);
    out.changed = true;
  }

  // Shop goods bought this week: the game's total, above the one already applied (max with the player's own count).
  const weekStart = lastBoundary("weekly", now, RESET_CONFIG);
  for (const s of shopTargets(m.shop ?? [], name, weekStart, now)) {
    if (!shopStep(mark, s.key, s.total, weekStart)) continue;
    const t = task(s.task);
    if (s.spill && t?.goals) {
      let left = s.total; // Must first, then Extra
      t.goals.forEach((g, i) => { const n = Math.min(left, g.target); left -= n; add(s.task, i, 1, s.atMs, (own) => Math.max(own, n)); });
    } else add(s.task, s.goal, 1, s.atMs, (own) => Math.max(own, s.total));
    if (!mark.shop || mark.shop.weekMs < weekStart) mark.shop = { weekMs: weekStart, totals: {} };
    mark.shop.totals[s.key] = s.total;
    out.changed = true;
  }

  // Instanced runs that ended: +1 on their task's first goal, each once.
  for (const r of runSteps(m.runs ?? [], name, mark.runMs ?? 0, weekStart)) {
    add(r.task, 0, 1, r.atMs);
    mark.runMs = Math.max(mark.runMs ?? 0, r.atMs);
    out.changed = true;
  }

  // Attempts left (kept per name for the task rows); Shugo keys used = their drop, counted on the Shugo Keys task.
  for (const a of m.attempts ?? []) {
    if (!sameName(a.owner, name) || !attemptTask(a.content)) continue;
    const before = mark.attempts?.[a.content], after = keptAttempts(before, a);
    if (a.content === SHUGO_KEYS) {
      let days = 0; // daily resets between the two readings (the refills the game sent while the companion was off)
      if (before) for (let t = nextBoundary("daily", before.atMs, RESET_CONFIG); t <= a.atMs && days < 8; t = nextBoundary("daily", t, RESET_CONFIG)) days++;
      const used = keysUsed(before, after, days);
      if (used > 0) add(SHUGO_TASK, 0, used, a.atMs);
    }
    if (JSON.stringify(before) !== JSON.stringify(after)) { (mark.attempts ??= {})[a.content] = after; out.changed = true; }
  }

  // Today's mob Kina; at the cap the task ticks once per cycle.
  const k = m.kina;
  if (k && sameName(k.owner, name)) {
    // The cycle it belongs to: the daily reset after the game's time of the count (config.ts, 07:00 UTC as the board said).
    const refreshMs = nextBoundary("daily", k.gameMs || k.atMs, RESET_CONFIG);
    const sameCycle = !!mark.kina && Math.abs(mark.kina.refreshMs - refreshMs) < 60_000; // game times: never exactly
    if (mark.kina?.amount !== k.amount || !sameCycle) {
      const capped = sameCycle && mark.kina!.capped;
      mark.kina = { amount: k.amount, refreshMs, ...(capped && { capped }) };
      out.changed = true;
    }
    const t = task(KINA_TASK);
    if (k.amount >= KINA_CAP && !mark.kina!.capped && refreshMs > now) {
      mark.kina!.capped = true;
      out.capReached = true;
      if (t && !isDone(t, data.progress[charId]?.[t.id])) {
        trackProgress(data, charId, t.id, now, () => setDone(data, charId, t.id, true));
        out.ticked.push(t);
      }
    }
  }
  if (out.ticked.length) out.changed = true;
  return out;
}

/** Leaving Chaotic Outer Reshanta (another map, the game closed): the time left as counted is kept, from now. False: none kept. */
export function settleChaotic(data: AppData, name: string, insideSince: number, now: number): boolean {
  const key = Object.keys(data.missionMarks).find((k) => sameName(k, name));
  const kept = key ? data.missionMarks[key].attempts?.[CHAOTIC] : undefined;
  const left = chaoticLeft(kept, insideSince, now);
  if (left === null) return false;
  data.missionMarks[key!].attempts![CHAOTIC] = { ...kept, msLeft: left, atMs: now };
  return true;
}
