// The skill tracker's page side: the seen skills of the character played, and in the browser preview the demo's,
// kept in memory only (never saved, as the season page's demo).
import { takeBuffs, takeCasts, type SkillList } from "../domain/skill-tracker.ts";
import type { MeterUpdate } from "../domain/meter.ts";

const demoLists: Record<string, SkillList> = {};

/** The browser demo's skills and buffs as seen by "Demo Alt", from its labelled demo cooldowns and buffs. */
export function demoSeen(u: MeterUpdate | undefined): SkillList | undefined {
  if (!u?.demo || !u.profile?.name) return undefined;
  takeCasts(demoLists, u.profile.name, u.cooldowns ?? []);
  takeBuffs(demoLists, u.profile.name, u.buffTimers ?? []);
  return demoLists[u.profile.name.trim().toLowerCase()];
}
