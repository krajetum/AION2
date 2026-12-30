// Plan › Daevanion optimizer: the player's named presets (domain/daevanion.ts) into the save file.
import type { DaevanionPreset } from "../domain/daevanion.ts";
import type { AppData } from "../domain/types.ts";

const same = (p: DaevanionPreset, className: string, name: string) =>
  p.className.toLowerCase() === className.toLowerCase() && p.name.toLowerCase() === name.trim().toLowerCase();

/** Saves a preset; one with the same name and class (any case) is replaced in place. An empty name saves nothing. */
export function savePreset(data: AppData, p: DaevanionPreset): void {
  const name = p.name.trim();
  if (!name) return;
  const preset = { ...p, name };
  const i = data.daevanionPresets.findIndex((x) => same(x, p.className, name));
  if (i >= 0) data.daevanionPresets[i] = preset;
  else data.daevanionPresets.push(preset);
}

export function deletePreset(data: AppData, className: string, name: string): void {
  data.daevanionPresets = data.daevanionPresets.filter((x) => !same(x, className, name));
}

/** False when `to` is empty, taken by another preset of the class, or `from` doesn't exist. */
export function renamePreset(data: AppData, className: string, from: string, to: string): boolean {
  const name = to.trim(), p = data.daevanionPresets.find((x) => same(x, className, from));
  if (!p || !name || data.daevanionPresets.some((x) => x !== p && same(x, className, name))) return false;
  p.name = name;
  return true;
}
