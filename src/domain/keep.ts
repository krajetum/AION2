// The player's kept lines in Players › Upgrades: a line they want on a piece whatever the ranks say. Per character (name + server),
// per equipment slot (Ring1, Ring2, …), tied to the item's name: another item in the slot drops them. Pure.

/** The lines kept on the item now in one slot. */
export interface KeptSlot { item: string; lines: string[] }
/** charKey → slotName → the kept lines (`AppData.keptLines`). */
export type KeptLines = Record<string, Record<string, KeptSlot>>;
