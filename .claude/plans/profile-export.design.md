# Players: export a profile for Claude: design

Status: building · Plan: profile-export.plan.md · Designed: 2026-12-10

## Overview
A pure function in `domain/` turns what the opened `CharacterSheet` already read (profile, equipment, piece details) into one Markdown
text. The Players header gets an "Export" Popover with two actions: copy that text (`navigator.clipboard`, as the DPS Log does) or save
it as a `.md` file in Downloads (the same Blob + `<a download>` way `downloadJson` uses, generalized to text). Nothing is saved or sent.

## Decisions
### ADR-1. The menu
- Options: shadcn Popover (installed, used by the Raid plan) · DropdownMenu (not installed: `npx shadcn-svelte add`) · two buttons
- Chosen: Popover — already in the kit, two plain buttons inside; the player chose one button with a menu
- Consequences: no keyboard menu-navigation (arrows); Tab works

## Data model
None: nothing in `AppData`, `fights.json`, IndexedDB or the Worker.

## Features

### F1. `profileMarkdown`
**Interfaces**
```ts
// src/domain/profile-export.ts
import type { Equipment, ItemDetail, Profile } from "./armory.ts";
export interface ProfileExport {
  profile: Profile;
  eq: Equipment | null;                                     // null = the equipment read failed: "Equipment: not read"
  details: Record<number, ItemDetail | null | undefined>;   // by Piece.slot; null / absent = "not read"
  serverName: string;                                       // profile.serverName || found.serverName
}
/** The profile as Markdown, in the order of the plan's F1; dated with profile.atMs (YYYY-MM-DD HH:MM UTC). */
export function profileMarkdown(x: ProfileExport): string;
/** `<name>-<server>-<YYYY-MM-DD>.md`, spaces and characters not allowed in Windows file names replaced by "_" ("Demo_Alt-…"). */
export function profileFileName(name: string, serverName: string, atMs: number): string;
/** A skill's state: "Lv N", "not learned", or "equipped, level not given by the site". */
export function skillState(s: { level: number; equipped: boolean }): string;
```
Layout: first line = the source line (`Official AION 2 profile of <name>, read by AION 2 Companion on <date>.`), then `# <name> — <class>, <server>` · `## Profile` (level, item level, CP, title, `raceName`) · `## Stats`
(`- Might 110 — Attack increase +11%`) · `## Daevanion` (`- Nezekan 62/88`) · `## Gear`, `## Accessories`, `## Arcana` (per piece
`### <slotName>: <name> +15 (exceed 4)`, then `- Main:`, `- Bonus:` (added lines marked "(Philosopher's Stone)"), `- Skills:`,
`- Manastones:`, `- Godstones: <name> — <desc on one line>`, `- Set: <name> (n equipped): 2: …; 4: …`, empty lists left out) ·
`## Pet & wing` (`Equipment.pet`, `Equipment.wing`; absent = left out) · `## Skills` (`### Active` / `### Passive` / `### Stigma` with `skillState`, equipped stigmas marked "(equipped)").
Main stat `value` + `extra` written as `473 (+174)`, extra left out when empty or "0". Item skill lines with `level` null → `Name —`.

**Errors & edge cases:**
- a piece with `details[slot]` null/absent → `### Slot: Name +n — not read`
- `eq` null → the three piece sections and Skills replaced by "Equipment: not read"
- missing numbers (level, item level, CP null) → "—", never "null"/"undefined"
- multi-line godstone `desc` → newlines replaced by "; "

**Tests** (EARS → test):
- THE function SHALL write every section in order → `src/domain/profile-export.test.ts` "writes every section in order"
- WHEN a piece's detail failed THE function SHALL write "not read" → "a piece not read says so"
- WHEN a stigma is equipped with level 0 … / not equipped with level 0 … → "skillState: level 0 equipped vs not"
- THE output SHALL start with the source line → "starts with the source line" (also: the second line is `# <name> — …`)
- no "undefined" / "null" in the text, eq null handled → "missing values never print undefined or null"
- file name → "file name is safe and dated"

**Tasks**
- [x] **T1.1** Tests with a fixture (a small Profile, Equipment with one gear piece, one arcana, one failed piece, three stigmas) — files: `src/domain/profile-export.test.ts` — proves: red
- [x] **T1.2** `profileMarkdown`, `profileFileName`, `skillState` — files: `src/domain/profile-export.ts` — proves: T1.1 green

### F2. Export button
**Interfaces**
```ts
// src/infra/storage.ts
/** Saves `text` as a file in Downloads (the webview's download). */
export function downloadText(name: string, text: string, type?: string): void; // type default "text/plain"
export function downloadJson(name: string, value: unknown): void; // = downloadText(name, JSON.stringify(value, null, 2), "application/json")
```
Players.svelte header (the `{#snippet}` with Compare, line ~246): `{#if profile}` a `Popover.Root` whose Trigger is
`buttonVariants({ variant: "outline", size: "sm" })` with `<Download />Export`, disabled (`disabled` on `Popover.Trigger`, which renders a button; title "Still reading the profile…")
while `sheet.loading || sheet.reading || (!sheet.eq && !sheet.eqError)` (`reading` is null before the equipment arrives); Content: two `Button variant="ghost"` "Copy to clipboard" (`navigator.clipboard.writeText(md)`
→ `showStatus("Profile copied")` / `showStatus("Copy failed", true)`, as Crafting does) and "Save as file" (`downloadText(profileFileName(...), md, "text/markdown")`);
the Popover closes after either. `md` built on click from `sheet.profile`, `sheet.eq`, `sheet.details`, server name.

**Errors & edge cases:**
- profile failed → no button (the header shows the error already)
- equipment failed (`eqError`) while the profile is there → button enabled, export says "Equipment: not read"
- clipboard refused → "Copy failed" status
- Compare side B is not exported (only the opened character)

**Tests** (EARS → test):
- copy → UI check (`web-ui`, open "Demo Alt"): click Copy → status "Profile copied" (the text is covered by F1's unit tests; the pane can't read the clipboard reliably)
- save → UI check: wrap `HTMLAnchorElement.prototype.click` with `javascript_tool`, click Save → `a.download` = `Demo_Alt-<server>-YYYY-MM-DD.md`, the Blob's text starts with the source line (a Blob download shows in no network list)
- disabled while reading → UI check: open "Demo Alt" and read the trigger's `disabled` in the same browser_batch (the demo reads pieces 150 ms apart, ~2 s), then enabled once read
- no profile → UI check: "Demo Broken" shows no Export
- `downloadJson` unchanged for callers → `npx tsc --noEmit`, Map "Export drops" still downloads (UI check)

**Tasks**
- [x] **T2.1** `downloadText`, `downloadJson` on top of it — files: `src/infra/storage.ts` — proves: `npx tsc --noEmit`, `npm run check`
- [x] **T2.2** Export Popover in the header — files: `src/ui/pages/Players.svelte` — proves: the UI checks above

## Risks
- The official API changes field names → the parsers already absorb it; the export only reads parsed types
- Very long godstone / set texts → one line each; the whole export of a full profile stays a few KB

## Review
Subagent review 2026-12-10: 8 findings, all fixed here (source line first, as the plan says; disabled until the equipment answered;
`disabled` not `aria-disabled`; copy failure as an error status; field names `raceName` / `wing` / null skill levels; file name without
spaces; UI checks that the pane can actually do).

## Plan changes
None.

## Open questions
None.
