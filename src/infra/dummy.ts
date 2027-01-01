// The Training Dummy runs' file (dummy-runs.json next to fights.json, compact JSON), saved like data.json
// (src-tauri/src/savefile.rs: a temp file renamed into place, a .bak kept). Not in the save file, the export or the Worker.
// Outside Tauri it falls back to localStorage, like fights.ts.
import { isTauri } from "@tauri-apps/api/core";
import { packRuns, unpackRuns, type DummyRun } from "../domain/dummy.ts";
import { loadFile, saveFile } from "./storage.ts";

const FILE = "dummy-runs.json";
const LS_KEY = "aion2-companion-dummy-runs";

export async function loadRuns(): Promise<DummyRun[]> {
  const text = isTauri() ? await loadFile(FILE) : localStorage.getItem(LS_KEY);
  return text ? unpackRuns(JSON.parse(text)) : [];
}

let writing: Promise<void> = Promise.resolve();
/** Done once the last `saveRuns` is, whether it worked or not (Quit, an update). */
export const runsSaved = () => writing.catch(() => {});
/** One write at a time, in order. */
export const saveRuns = (runs: DummyRun[]) => (writing = writing.catch(() => {}).then(() => write(runs)));

async function write(runs: DummyRun[]) {
  const text = JSON.stringify(packRuns(runs));
  if (!isTauri()) return localStorage.setItem(LS_KEY, text);
  await saveFile(FILE, text);
}
