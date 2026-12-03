// Players › Upgrades' Keep: the player's own lines on a piece (domain/keep.ts) into the save file.
import { charKey, toggleKeep } from "../domain/keep.ts";
import type { AppData } from "../domain/types.ts";

export function setKeep(data: AppData, name: string, serverId: number, slotName: string, item: string, line: string) {
  toggleKeep(data.keptLines, charKey(name, serverId), slotName, item, line);
}
