// The player's kept lines in Players › Upgrades: a line they want on a piece whatever the ranks say. Per character (name + server),
// per equipment slot (Ring1, Ring2, …), tied to the item's name: another item in the slot drops them. Pure.

/** The lines kept on the item now in one slot. */
export interface KeptSlot { item: string; lines: string[] }
/** charKey → slotName → the kept lines (`AppData.keptLines`). */
export type KeptLines = Record<string, Record<string, KeptSlot>>;

/** One character: its name in any case + its server. */
export const charKey = (name: string, serverId: number) => `${name.trim().toLowerCase()}@${serverId}`;

/** Keep the line, or let it go if kept. A different item in the slot starts over; an empty slot and character are removed. */
export function toggleKeep(all: KeptLines, key: string, slotName: string, item: string, line: string): void {
  const slots = (all[key] ??= {});
  const now = slots[slotName];
  if (!now || now.item !== item) slots[slotName] = { item, lines: [line] };
  else if (now.lines.includes(line)) now.lines = now.lines.filter((l) => l !== line);
  else now.lines = [...now.lines, line];
  if (!slots[slotName].lines.length) delete slots[slotName];
  if (!Object.keys(slots).length) delete all[key];
}

/** Well-formed entries only (a save from another version or an edited export). */
export function cleanKept(raw: unknown): KeptLines {
  const out: KeptLines = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, slots] of Object.entries(raw as Record<string, unknown>)) {
    if (!slots || typeof slots !== "object") continue;
    for (const [slot, v] of Object.entries(slots as Record<string, unknown>)) {
      const k = v as { item?: unknown; lines?: unknown };
      if (!k || typeof k.item !== "string" || !Array.isArray(k.lines)) continue;
      const lines = k.lines.filter((l): l is string => typeof l === "string" && !!l);
      if (lines.length) (out[key] ??= {})[slot] = { item: k.item, lines };
    }
  }
  return out;
}

/** The player's own characters: the one played in game (name + server), or a name the companion already holds. */
export function isMine(name: string, serverId: number, data: { characters: { name: string }[]; wallets: Record<string, unknown>; pets: Record<string, unknown> },
  profile: { name: string; serverId: number } | null): boolean {
  const n = name.trim().toLowerCase();
  if (profile && profile.serverId === serverId && profile.name.trim().toLowerCase() === n) return true;
  return [...data.characters.map((c) => c.name), ...Object.keys(data.wallets), ...Object.keys(data.pets)].some((x) => x.trim().toLowerCase() === n);
}
