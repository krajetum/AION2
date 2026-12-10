# Players: export a profile for Claude

Status: designed · Type: feature · Planned: 2026-12-10 · Design: profile-export.design.md

## Problem
The player wants to hand a character's official profile (theirs or another player's) to Claude to reason about damage and gear
(e.g. why their Insignia Explosion hits half as hard as another Assassin's). Today that took a script against the official endpoints.
A button on the opened character in Players should export the profile as text Claude reads well, to the clipboard or to a file.

## Analysis
- **Today:** the opened character is a `CharacterSheet` (`src/ui/parts/sheet.svelte.ts:21`): `profile` (header, stats with effects, boards open/total),
  `eq` (gear / accessories / arcana `Piece`s, skills active / passive / stigma with level and `equipped`), `details[slot]` (`ItemDetail`: main, sub,
  manastones, godstones, skills, set), `reading` (null once every piece is read or failed), `errors[slot]`. The header is in `src/ui/pages/Players.svelte`
  (Compare, official profile, shugo.gg buttons). Clipboard copies elsewhere: `navigator.clipboard.writeText` + `showStatus` (`src/ui/pages/Fights.svelte:63`).
  Files: `src/infra/storage.ts:34` `downloadJson` (a Blob + `<a download>` = the Downloads folder), JSON only.
- **Gap:** no text form of a profile, no button.
- **Constraints:** layers `domain` ← `ui` / `infra` (the text builder is pure, in `domain/`); no new dependency (the menu = the existing shadcn Popover);
  nothing saved in `AppData`; UI in English; raw `<button>`s carry `data-slot`.
  The official API sends level 0 for some equipped stigmas (krajetum's Savage Fang / Swift Contract, checked on shugo.gg 2026-12-10).
- **Decisions:**
  - Format: Markdown (headings, lists/tables); file `.md`.
  - Content: the official profile only (no BiS check, no upgrade plans, no Daevanion node details).
  - Button: one "Export" in the character header, a Popover with "Copy to clipboard" / "Save as file".
  - Disabled while the profile or pieces are being read; failed pieces written as "not read".
  - Stigma equipped with level 0 → "equipped, level not given by the site"; not equipped with level 0 → "not learned".

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. `profileMarkdown`** (M) — pure function building the Markdown of a profile.
  - Acceptance (EARS):
    - THE function SHALL write, in order: a title (name, class, server, level, item level, combat power, read date), stats with their effects,
      Daevanion boards (open/total), every gear, accessory and arcana piece (slot, name, +enchant and exceed, main stats, bonus lines, skill lines,
      manastones, godstones, set with pieces equipped and bonuses), skills (active, passive, stigma with level and equipped state).
    - WHEN a piece's detail failed or is missing THE function SHALL write the piece's name with "not read".
    - WHEN a stigma is equipped with level 0 THE function SHALL write "equipped, level not given by the site"; WHEN not equipped with level 0, "not learned".
    - THE output SHALL start with one line saying it is the official AION 2 profile as read by AION 2 Companion, with the date.
  - Where: `src/domain/profile-export.ts` (+ `profile-export.test.ts`), inputs = `Profile`, `Equipment`, details by slot (types from `domain/armory.ts`).
  - Tests: `npm test` — a fixture profile → headings and key lines present; a failed piece → "not read"; the two stigma level-0 cases; no "undefined"/"null" in the text.
  - Depends on: none

- [ ] **F2. Export button** (S) — "Export" in the opened character's header, Popover with "Copy to clipboard" and "Save as file".
  - Acceptance (EARS):
    - WHEN "Copy to clipboard" is clicked THE page SHALL copy `profileMarkdown` and show "Profile copied" (or "Copy failed").
    - WHEN "Save as file" is clicked THE page SHALL download `<name>-<server>-<YYYY-MM-DD>.md` to Downloads.
    - WHILE the profile is loading or `sheet.reading` is not null THE button SHALL be disabled (title says it is still reading).
    - IF the profile failed THEN THE button SHALL not be shown.
  - Where: `src/ui/pages/Players.svelte` header; `src/infra/storage.ts` `downloadJson` generalized to a text download (`downloadText(name, text, type)`, `downloadJson` on top of it).
  - Tests: UI check in the browser pane (`web-ui`, demo "Demo Alt"): button disabled while reading, copy shows the status, the saved .md opens with every section.
  - Depends on: F1

## Deferred
- **D1. BiS check and upgrade plans in the export** — the app's own analysis · Why later: the player wants raw official data first · Revisit when: asked.
- **D2. Daevanion node details** — each board's open nodes' stats/skills · Why later: more requests and length · Revisit when: Claude's answers need them.
- **D3. Players › Skills tab shows equipped level-0 stigmas as not learned** — same API quirk in the UI · Why later: the player said "not now" (2026-12-10) · Revisit when: asked.

## Open questions
None.
