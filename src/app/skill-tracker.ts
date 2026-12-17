// The skill tracker (domain/skill-tracker.ts) into the save file: the skills the meter saw each character cast, and the picks.
import { takeBuffs, takeCasts, togglePick, trackerKey, type BuffTimer, type Cooldown } from "../domain/skill-tracker.ts";
import type { AppData } from "../domain/types.ts";

/** The meter's casts on the character played (by name); true when the save changed. */
export function takeSkillCasts(data: AppData, profileName: string | undefined, casts: Cooldown[] | undefined): boolean {
  if (!profileName || !casts?.length) return false;
  return takeCasts(data.skillTracker, profileName, casts);
}

/** The meter's timed buffs on the character played (by name); true when the save changed. */
export function takeSkillBuffs(data: AppData, profileName: string | undefined, timers: BuffTimer[] | undefined): boolean {
  if (!profileName || !timers?.length) return false;
  return takeBuffs(data.skillTracker, profileName, timers);
}

export function setSkillPick(data: AppData, name: string, skill: number) {
  const list = (data.skillTracker[trackerKey(name)] ??= { seen: {}, picked: [] });
  togglePick(list, skill);
}
