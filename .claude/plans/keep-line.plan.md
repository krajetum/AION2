# Keep a line: the player's own choice in Upgrades

Status: built · Design: keep-line.design.md · Type: feature · Planned: 2026-12-03

## Problem
Players › Upgrades tells the player which lines to reroll by the static's ranks. A player who wants a line anyway (HP on a ring, a
skill they like) has no way to say so: the card keeps telling them to reroll it. The player: a "Keep" button on a line, for people who
want to do things their own way.

## Analysis
- **Today:** `src/domain/upgrades.ts` `buildUpgrades` builds each piece's plan with `planPiece(slot, lines, ideal, …)`
  (`src/domain/reroll.ts`): a line worth < `KEEP` (50) is a step to reroll; `PiecePlan.lines` = each line's worth. The open card lists
  its steps (`src/ui/parts/UpgradeCards.svelte`). Nothing the player sets reaches a plan except their own BiS lists (`AppData.bis`).
  "Mine" today = the meter profile (`Players.svelte` `isMe`); the companion also knows the player's characters by name
  (`AppData.characters`, `wallets` / `pets` keys).
- **Gap:** no per-piece override; the plan can't be told "this line stays".
- **Constraints:** domain pure, the save file changes → `normalize` default; UI from `src/lib/components/ui/*`; English UI text.
- **Decisions:**
  - Effect: a kept line counts as a good line at full value (worth 100) and is never rerolled; the piece's score rises with it.
  - Scope: one piece = slot + item name; a different item in that slot drops the slot's keeps.
  - Only the player's own characters (the one played in game, `characters`, `wallets` / `pets` names); others show no button.

## Features to implement
- [ ] **F1. Kept lines in the plan** (S) — `buildUpgrades` takes the kept lines per slot; `planPiece` values them at 100 and never rerolls them.
  - Acceptance (EARS):
    - WHEN a line is kept THE plan SHALL value it at 100 and SHALL NOT list it as a step.
    - IF the slot holds a different item than the one the keep was set on THEN THE keep SHALL be ignored.
    - THE order of the queue SHALL follow from the new values (no special case).
  - Where: `src/domain/reroll.ts`, `src/domain/upgrades.ts`
  - Tests: `src/domain/upgrades.test.ts` "a kept line is worth 100 and never rerolled", "a keep on another item is ignored".
  - Depends on: none
- [ ] **F2. Saved per character** (S) — `AppData.keptLines`: character key (name + server) → slot → { item name, lines }; `app/` toggle; `normalize` defaults `{}`; old keeps of a slot dropped when the item changes.
  - Acceptance (EARS):
    - WHEN the player keeps or un-keeps a line THE save file SHALL hold it for that character, slot and item.
    - WHEN an old save loads THE app SHALL start with no keeps.
  - Where: `src/domain/types.ts`, `src/domain/save-file.ts`, `src/app/` (new `keep.ts` or `bis.ts`)
  - Tests: `src/domain/save-file.test.ts` default; `src/app/*.test.ts` toggle.
  - Depends on: F1
- [ ] **F3. The button** (S) — on the opened card each line (step or kept) gets a Keep toggle, only for the player's own characters; kept lines show "Kept".
  - Acceptance (EARS):
    - WHILE the opened character is one of the player's THE card SHALL show a Keep toggle on each line marked to reroll, and an × on each kept line; otherwise none.
    - WHEN a line is kept THE card SHALL redraw from the new plan at once.
  - Where: `src/ui/parts/UpgradeCards.svelte`, `src/ui/pages/Players.svelte` (pass `mine`), `sheet.svelte.ts`
  - Tests: browser pane (`web-ui`, Demo Alt = the demo meter's character): keep the ring's Block, the step disappears.
  - Depends on: F1, F2

## Deferred
- **D1. Keep on any character** — the player chose own characters only · Revisit when: asked.

## Open questions
None.
