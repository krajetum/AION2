// Players › Upgrades' and Plan › Gear optimizer's Keep: only on the player's own characters (domain/keep.ts isMine);
// the lines kept on the item now in that slot, and the toggle that saves them (app/keep.ts).
import type { Found } from "../../domain/armory.ts";
import { charKey, isMine } from "../../domain/keep.ts";
import { setKeep } from "../../app/keep.ts";
import { act } from "../actions.ts";
import { ui } from "../state.svelte.ts";

type Item = { slotName: string; name: string };
export function keepFor(c: Found | null, me: { name: string; serverId: number } | null):
  { lines: (p: Item) => string[]; toggle: (p: Item, line: string) => void } | undefined {
  if (!c || !isMine(c.name, c.serverId, ui.data, me)) return undefined;
  return {
    lines: (p) => {
      const k = ui.data.keptLines[charKey(c.name, c.serverId)]?.[p.slotName];
      return k && k.item === p.name ? k.lines : [];
    },
    toggle: (p, line) => act(() => setKeep(ui.data, c.name, c.serverId, p.slotName, p.name, line)),
  };
}
