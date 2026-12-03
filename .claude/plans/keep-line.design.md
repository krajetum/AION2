# Keep a line: design

Status: built · Plan: keep-line.plan.md · Designed: 2026-12-03

## Overview
A small pure module `domain/keep.ts` holds the player's kept lines per character (name + server) and slot, tied to the item's name.
`planPiece` takes the piece's kept lines: worth 100, never a step. `buildUpgrades` gets the character's keeps and passes each piece's.
The opened card shows a Keep toggle on each step and a "Kept" chip row to undo, only for the player's own characters.

```mermaid
flowchart LR
  UI[UpgradeCards Keep toggle] -->|app/keep.ts setKeep| D[(AppData.keptLines)]
  D --> S[sheet.svelte.ts upgrades]
  S -->|buildUpgrades(..., kept)| U[domain/upgrades.ts] -->|planPiece(..., kept)| R[domain/reroll.ts]
  R --> UI
```

## Decisions
### ADR-1. Key a keep by slot + item name, not by item id
- Options: slot + item name · the site's item id · slot only
- Chosen: slot + item name — the player's rule is "that piece": the name is what the player sees and survives a re-read; `Piece.id` exists but isn't known to stay the same across reads, so it isn't trusted for this.
- Consequences: rerolling the same item keeps its keeps (intended); two identical items in Ring1 / Ring2 are separate slots.

### ADR-2. "Mine" = the played character or a name the companion already holds
- Options: meter profile only · profile + `characters` / `wallets` / `pets` names · any character
- Chosen: profile (name + server) or a name in `characters`, `wallets` or `pets` (any case) — the player chose own characters only; alts not logged in this session still count.
- Consequences: a stranger sharing an alt's name would show the button (rare; harmless: it only changes this install's view).

## Data model
- `AppData.keptLines: KeptLines` = `Record<charKey, Record<slotName, { item: string; lines: string[] }>>`, `charKey` = `${name.toLowerCase()}@${serverId}`. Not shared or uploaded; in the export like the rest of the save.
- Migration: `normalize` → `cleanKept(raw.keptLines)` (well-formed entries only, else `{}`); `defaultData` `{}`.

## Features

### F1. Kept lines in the plan
**Interfaces**
```ts
// domain/reroll.ts
export function planPiece(slot: string, lines: string[], allIdeal: Worth[], resetDraws = 4000, canAdd = false,
  keepOwnSkills = true, kept: string[] = []): PiecePlan | null;   // a kept line: worth KEPT_WORTH (100), never in steps
export const KEPT_WORTH = 100;
// domain/upgrades.ts
export function buildUpgrades(eq, details, className, t: Tables, kept: Record<string, KeptSlot> = {}): Upgrades; // key = Piece.slotName (Ring1 / Ring2), never the BiS slot
```
**Errors & edge cases:** keep on a line the piece no longer has → ignored (also the Philosopher's `added` line lost on a transfer); item name differs → the slot's keeps ignored; a kept line also in `ideal` → 100 anyway; two lines with one name → both kept; the score's `best` counts each kept line at 100 among the top values, so the score never passes 100.
**Reactivity:** `sheet.upgrades` (`$derived`) reads `ui.data.keptLines[charKey(found.name, found.serverId)]` inside the derived; `toggleKeep` mutates the `$state` proxy in place (no `structuredClone`, no `===` between proxies).
**Tests:**
- WHEN a line is kept SHALL worth 100, no step → `src/domain/upgrades.test.ts` "a kept line is worth 100 and never rerolled"
- IF another item THEN ignored → `src/domain/upgrades.test.ts` "a keep on another item is ignored"
- order follows the values → covered by the first (the piece's `next` drops to 0 when its only weak line is kept)
- the score never passes 100 → `src/domain/upgrades.test.ts` "a kept line never pushes the score past 100"

**Tasks**
- [x] **T1.1** tests red — `src/domain/upgrades.test.ts`; `KeptSlot` / `KeptLines` types created here in `src/domain/keep.ts`
- [x] **T1.2** `planPiece(…, canAdd, true, kept)`, `buildUpgrades` `kept` — `src/domain/reroll.ts`, `src/domain/upgrades.ts`

### F2. Saved per character
**Interfaces**
```ts
// domain/keep.ts
export interface KeptSlot { item: string; lines: string[] }
export type KeptLines = Record<string, Record<string, KeptSlot>>;
export const charKey: (name: string, serverId: number) => string;
export function toggleKeep(all: KeptLines, key: string, slotName: string, item: string, line: string): void; // mutates; another item = start over; empty slot / char removed
export function cleanKept(raw: unknown): KeptLines;
export function isMine(name: string, serverId: number, data: Pick<AppData, "characters" | "wallets" | "pets">, profile: { name: string; serverId: number } | null): boolean;
// app/keep.ts
export function setKeep(data: AppData, name: string, serverId: number, slotName: string, item: string, line: string): void;
```
**Tests:** `src/domain/keep.test.ts` "toggle on and off", "another item starts over", "cleanKept drops bad entries", "isMine"; `src/domain/save-file.test.ts` "keptLines defaults to {}"; `src/app/keep.test.ts` "setKeep saves under the character's key".

**Tasks**
- [x] **T2.1** tests red — `src/domain/keep.test.ts`, `save-file.test.ts`
- [x] **T2.2** `domain/keep.ts`, `types.ts`, `save-file.ts` (`defaultData` + `normalize` `cleanKept`), `app/keep.ts`

### F3. The button
**Interfaces:** `UpgradeCards` props + `kept?: { mine: boolean; lines: (slotName: string) => string[]; toggle: (slotName: string, item: string, line: string) => void }`; `Players.svelte` builds it from `isMine(open…)` and `setKeep` + `save`; `sheet.svelte.ts` passes `ui.data.keptLines[charKey(...)]` to `buildUpgrades`.
**UI:** each step row gets a small "Keep" button (`Button` ghost size xs, `data-slot`); kept lines show as chips "Kept: HP ×" under the steps; a piece that became done through keeps lists its kept lines under "Already ideal" ("Kept by you: Ring2 HP ×"), so a keep can always be undone; "How it's scored" says a kept line counts as 100; none of it when not mine.
**Tests:** browser pane (`web-ui`, Demo Alt = the demo profile): keep Ring2's Block → its step disappears at once, the piece moves to "Already ideal" with "Kept by you: … Block ×", × brings it back, a reload keeps it.

**Tasks**
- [x] **T3.1** `sheet.svelte.ts`, `UpgradeCards.svelte`, `Players.svelte`; "How it's scored" one line; CLAUDE.md

## Build changes
- 2026-12-03, T3: Keep only on the steps (the lines marked to reroll), the plan's criterion narrowed (review); kept chips filtered by the piece's current lines.

## Risks
- A kept weak line raises the piece's score → intended (the player's choice), said in "How it's scored".

## Plan changes
None. Review (subagent, 2026-12-03): un-keep from "Already ideal", slotName keys, score capped at 100, app test, reactivity, task order fixed.

## Open questions
None.
