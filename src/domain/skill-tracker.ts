// The skill tracker overlay: your skills' cooldowns from the meter's casts (src-tauri/meter/src/cooldowns.rs), the skills
// seen per character and the ones the player picked to show. Pure. The cast times are this machine's clock (the
// capture's), the same one as `Date.now()`: plain arithmetic, no server-time shift.

/** A skill's last cast as the meter sends it (`MeterUpdate.cooldowns`). */
export interface Cooldown { skill: number; name: string; icon?: string | null; castMs: number; cdMs: number }
/** A skill the meter saw a character use: its last cooldown (with the reductions of the time) and cast. */
export interface SeenSkill { name: string; icon?: string; cdMs: number; lastMs: number }
/** One character's skills: seen (by skill id as text) and the picked ones, in the order ticked. */
export interface SkillList { seen: Record<string, SeenSkill>; picked: number[] }

/** A picked skill as the overlay window gets it (the main window sends them, `skill_picks`). */
export interface SeenPick { skill: number; name: string; icon?: string }

/** The picked skills in the order ticked, with their name and icon (picks never seen left out). */
export function picksOf(list: SkillList | undefined): SeenPick[] {
  if (!list) return [];
  return list.picked.flatMap((skill) => {
    const s = list.seen[String(skill)];
    return s ? [{ skill, name: s.name, ...(s.icon ? { icon: s.icon } : {}) }] : [];
  });
}

/** The squares' sides to pick from (logical px), M (44) = the default. */
export const SKILL_SQUARE_SIZES: [number, string][] = [[28, "XXS"], [32, "XS"], [38, "S"], [44, "M"], [52, "L"], [64, "XL"], [80, "XXL"]];

export const MAX_SEEN = 200;
/** How long a skill's icon flashes once it is ready again. */
export const FLASH_MS = 1_000;

export const trackerKey = (name: string) => name.trim().toLowerCase();

/** A class skill's id without its specializations: `12011230` = Vicious Strike (1201) with specs 1, 2, 3 picked (`0`
 *  = none). The game sends the id of the specs equipped, so changing them changes the id (the meter's skill table has
 *  one name per combination). Other ids (theostones, 7-digit codes) are their own skill. */
export const skillBase = (id: number) => (id >= 11_000_000 && id < 20_000_000 ? Math.floor(id / 10_000) : id);

/** The newest cast of the skill, whatever its specializations. */
export function castOf(casts: Cooldown[], skill: number): Cooldown | undefined {
  const base = skillBase(skill);
  let best: Cooldown | undefined;
  for (const c of casts) if (skillBase(c.skill) === base && (!best || c.castMs > best.castMs)) best = c;
  return best;
}

/** The meter's casts into the character's seen list; true when it needs saving (a new skill, another cooldown or name). */
export function takeCasts(lists: Record<string, SkillList>, name: string, casts: Cooldown[]): boolean {
  const key = trackerKey(name);
  if (!key || !casts.length) return false;
  let changed = false;
  for (const c of casts) {
    const list = (lists[key] ??= { seen: {}, picked: [] });
    // The same skill under other specializations: newer is replaced (a pick follows it), older ignores this cast.
    const other = Object.keys(list.seen).find((id) => +id !== c.skill && skillBase(+id) === skillBase(c.skill));
    if (other !== undefined) {
      if (list.seen[other].lastMs >= c.castMs) continue;
      delete list.seen[other];
      list.picked = list.picked.map((id) => (id === +other ? c.skill : id));
      changed = true;
    }
    const was = list.seen[String(c.skill)];
    if (was && was.lastMs >= c.castMs) continue;
    // A recast with the same cooldown is kept in memory (the newest-first trim) but needs no save.
    if (!was || was.cdMs !== c.cdMs || was.name !== c.name) changed = true;
    list.seen[String(c.skill)] = { name: c.name, ...(c.icon ? { icon: c.icon } : {}), cdMs: c.cdMs, lastMs: c.castMs };
  }
  if (changed) trim(lists[key]);
  return changed;
}

export function togglePick(list: SkillList, skill: number) {
  const at = list.picked.indexOf(skill);
  if (at >= 0) list.picked.splice(at, 1);
  else list.picked.push(skill);
}

/** Milliseconds until the skill is ready; 0 when ready or never cast. */
export const timeLeft = (c: Cooldown | undefined, nowMs: number) => (c ? Math.max(0, c.castMs + c.cdMs - nowMs) : 0);

/** True for `FLASH_MS` after the skill became ready. */
export function justReady(c: Cooldown | undefined, nowMs: number) {
  if (!c) return false;
  const since = nowMs - (c.castMs + c.cdMs);
  return since >= 0 && since < FLASH_MS;
}

/** The time left on an icon: "1:45" from a minute, whole seconds under, rounded up; "" when ready. */
export function cdText(ms: number) {
  if (ms <= 0) return "";
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : String(s);
}

/** The newest `MAX_SEEN` skills; picks only of skills seen. */
function trim(list: SkillList) {
  const ids = Object.keys(list.seen);
  if (ids.length > MAX_SEEN) {
    ids.sort((a, b) => list.seen[b].lastMs - list.seen[a].lastMs).slice(MAX_SEEN).forEach((id) => delete list.seen[id]);
  }
  list.picked = list.picked.filter((id) => String(id) in list.seen);
}

/** Saves from before `skillBase`: one skill seen under several specializations is kept once, the newest, picked once. */
function mergeSpecs(list: SkillList) {
  const newest = new Map<number, string>();
  for (const id of Object.keys(list.seen)) {
    const base = skillBase(+id), was = newest.get(base);
    if (was === undefined || list.seen[id].lastMs > list.seen[was].lastMs) newest.set(base, id);
  }
  for (const id of Object.keys(list.seen)) if (newest.get(skillBase(+id)) !== id) delete list.seen[id];
  const picked: number[] = [];
  for (const id of list.picked) {
    const now = newest.get(skillBase(id));
    const to = now === undefined ? id : +now;
    if (!picked.includes(to)) picked.push(to);
  }
  list.picked = picked;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function cleanSkillTracker(v: unknown): Record<string, SkillList> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, SkillList> = {};
  for (const [key, raw] of Object.entries(v as Record<string, any>)) {
    if (!raw || typeof raw !== "object" || !raw.seen || typeof raw.seen !== "object") continue;
    const seen: Record<string, SeenSkill> = {};
    for (const [id, s] of Object.entries(raw.seen as Record<string, any>)) {
      if (!/^\d+$/.test(id) || !s || typeof s.name !== "string" || !isNum(s.cdMs) || !isNum(s.lastMs)) continue;
      seen[id] = { name: s.name, ...(typeof s.icon === "string" ? { icon: s.icon } : {}), cdMs: s.cdMs, lastMs: s.lastMs };
    }
    const list: SkillList = { seen, picked: Array.isArray(raw.picked) ? raw.picked.filter((n: unknown) => Number.isInteger(n)) : [] };
    mergeSpecs(list);
    trim(list);
    out[key] = list;
  }
  return out;
}
