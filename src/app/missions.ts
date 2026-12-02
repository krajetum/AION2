// The game ticks tasks (domain/missions.ts): the duties redeemed today on the daily "Duty Quests" task, the command scrolls bought
// on the weekly command tasks, the Kina cap on "Pet/Kina Farm"; what each redeem gave into the character's week. Each tick is
// normal undoable progress; marks per character keep a resend, a restart or an undo from counting it again.
import { RESET_CONFIG } from "../config.ts";
import { boardCount, dutyStep, KINA_CAP, KINA_TASK, DUTY_TASK, nextRefresh, purchaseSteps, takeRedeems, type MeterMissions, type MissionMark } from "../domain/missions.ts";
import { isDone } from "../domain/tasks.ts";
import { lastBoundary } from "../domain/time.ts";
import type { AppData, Task } from "../domain/types.ts";
import { progressOf, setCount, setDone, trackProgress } from "./progress.ts";

export interface MissionsTaken { ticked: Task[]; changed: boolean; capReached: boolean }

const sameName = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The meter's missions for the character played (`name`, its tasks under `charId`). */
export function takeMissions(data: AppData, m: MeterMissions | null | undefined, charId: string | undefined, name: string | undefined, now: number): MissionsTaken {
  const out: MissionsTaken = { ticked: [], changed: false, capReached: false };
  if (!m || !charId || !name?.trim()) return out;
  const mark: MissionMark = (data.missionMarks[name] ??= { refreshMs: 0, redeemed: 0, redeemMs: 0, buyMs: 0 });
  const task = (id: string) => data.tasks.find((t) => t.id === id);
  // Adds n to a goal (clamped to its target), as one undo step; true if it moved.
  const add = (id: string, goal: number, n: number, at: number) => {
    const t = task(id);
    if (!t?.goals?.[goal] || n <= 0) return false;
    const before = progressOf(data, charId, id).counts?.[goal] ?? 0;
    if (before >= t.goals[goal].target) return false;
    trackProgress(data, charId, id, at, () => setCount(data, charId, id, goal, before + n));
    if (!out.ticked.includes(t)) out.ticked.push(t);
    return true;
  };

  // Duties: the game's count above the one already applied in this cycle.
  const b = boardCount(m.board, name, now);
  if (b) {
    const n = dutyStep(mark, b);
    if (n > 0) add(DUTY_TASK, 0, n, now);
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

  // Today's mob Kina; at the cap the task ticks once per cycle.
  const k = m.kina;
  if (k && sameName(k.owner, name)) {
    const refreshMs = nextRefresh(m.board, k.atMs);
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
