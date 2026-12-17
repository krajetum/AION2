// The bundled mascot atlases (src/assets/mascots/*.json, Aseprite exports), parsed once on first use.
import { parseAseprite, type Atlas } from "../domain/mascot-atlas.ts";
import { ONCE } from "../domain/mascot.ts";

const FILES = import.meta.glob("../assets/mascots/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
const stemOf = (path: string) => path.slice(path.lastIndexOf("/") + 1, -".json".length);
const RAW = new Map(Object.entries(FILES).map(([p, j]) => [stemOf(p), j]));
const parsed = new Map<string, Atlas | null>();

/** An atlas by file stem; null (and a warning) when it is missing or doesn't parse. */
export function atlasOf(stem: string): Atlas | null {
  if (!parsed.has(stem)) {
    const a = RAW.has(stem) ? parseAseprite(RAW.get(stem), ONCE) : { error: "no such file" };
    if ("error" in a) console.warn(`mascot atlas ${stem}: ${a.error}`);
    parsed.set(stem, "error" in a ? null : a);
  }
  return parsed.get(stem)!;
}
export const haveAtlas = (stem: string): boolean => RAW.has(stem);
