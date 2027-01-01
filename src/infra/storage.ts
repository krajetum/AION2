// Persistence (data.json in the app data folder, `{ "data": AppData }` as plugin-store wrote it) + JSON backup.
// Saved by src-tauri/src/savefile.rs: a temp file renamed into place, the last good one kept as data.json.bak, and an
// unreadable file never taken as "no save" (plugin-store's way lost a player's settings and static, 2026-11-30).
// Outside Tauri (plain browser on `npm run dev`) it falls back to localStorage,
// so the UI can be previewed and tested in a normal browser.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { defaultData, normalize } from "../domain/save-file.ts";
import type { AppData } from "../domain/types.ts";

const LS_KEY = "aion2-companion-data";

/** The app's own files (src-tauri/src/savefile.rs FILES). */
export type AppFile = "data.json" | "fights.json" | "dummy-runs.json";
/** An app file's text, its backup if it was broken, null on a first run. */
export const loadFile = (name: AppFile) => invoke<string | null>("file_load", { name });
/** Sent as bytes: as an argument the text would be turned into JSON once more. */
export const saveFile = (name: AppFile, text: string) =>
  invoke<void>("file_save", new TextEncoder().encode(text), { headers: { name } });

export async function loadData(): Promise<AppData> {
  let raw: unknown;
  if (isTauri()) {
    const text = await loadFile("data.json");
    raw = text ? JSON.parse(text)?.data : undefined;
  } else {
    const s = localStorage.getItem(LS_KEY);
    raw = s && JSON.parse(s);
  }
  return raw ? normalize(raw) : defaultData();
}

/** `json`: the save file's JSON (ui/state.svelte.ts `dataText`). */
export async function saveData(json: string) {
  if (!isTauri()) return localStorage.setItem(LS_KEY, json);
  await saveFile("data.json", `{"data":${json}}`);
}

/** Saves `text` as a file (the webview's download: the Downloads folder). */
export function downloadText(name: string, text: string, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Saves `value` as a JSON file in Downloads. */
export const downloadJson = (name: string, value: unknown) => downloadText(name, JSON.stringify(value, null, 2), "application/json");

export const exportJson = (data: AppData) => downloadJson(`aion2-companion-backup-${new Date().toISOString().slice(0, 10)}.json`, data);

export async function importJson(file: File): Promise<AppData> {
  return normalize(JSON.parse(await file.text()));
}
