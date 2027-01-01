// The Fight Log's file (plugin-store → fights.json next to data.json, compact JSON): kept apart from the save file,
// which is also the export format and would grow by hundreds of KB. Outside Tauri it falls back to localStorage, like storage.ts.
// Saved like data.json (src-tauri/src/savefile.rs through storage.ts: a temp file renamed into place, a .bak kept).
import { isTauri } from "@tauri-apps/api/core";
import { FIGHTS_FORMAT, savedText, unpackFight, type FightRecord } from "../domain/fights.ts";
import { loadFile, saveFile } from "./storage.ts";

const LS_KEY = "aion2-companion-fights";

export async function loadFights(): Promise<FightRecord[]> {
  let raw: unknown, format: unknown;
  if (isTauri()) {
    const text = await loadFile("fights.json");
    const v = text ? JSON.parse(text) : null;
    [raw, format] = [v?.fights, v?.format];
  } else {
    const s = localStorage.getItem(LS_KEY);
    const v = s && JSON.parse(s);
    [raw, format] = Array.isArray(v) ? [v, undefined] : [v?.fights, v?.format];
  }
  if (!Array.isArray(raw)) return [];
  const fights: FightRecord[] = format === FIGHTS_FORMAT ? raw.map(unpackFight) : raw;
  // ~0.1 s now, before the page shows, instead of after the first boss. A bad record must not look like an empty log.
  try { fights.forEach(savedText); } catch (e) { console.warn("DPS Log: a fight can't be saved", e); }
  return fights;
}

let writing: Promise<void> = Promise.resolve();
/** Done once the last `saveFights` is, whether it worked or not (Quit, an update). */
export const fightsSaved = () => writing.catch(() => {});
export const saveFights = (fights: FightRecord[]) => (writing = write(fights));

async function write(fights: FightRecord[]) {
  const text = `{"fights":[${fights.map(savedText).join(",")}],"format":${FIGHTS_FORMAT}}`;
  if (!isTauri()) return localStorage.setItem(LS_KEY, text);
  await saveFile("fights.json", text);
}
