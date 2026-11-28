# Upgrades tab redesign: design

Status: built · Plan: upgrades-tab-redesign.plan.md · Designed: 2026-11-28

## Overview
A markup and style rework of `src/ui/parts/UpgradeCards.svelte`, plus moving its long text into `src/ui/parts/UpgradeInfo.svelte`, on branch `feat/players-redesign`
(worktree `clever-montalcini-b30baf`). No domain, app or data change: the component keeps its props and reads the same `Upgrades` (`domain/upgrades.ts`).
Gear and arcana rows share one `card` snippet (the collapsed card's button shell) and the `.step` / `.n` / `.chip` / `.note` CSS; each writes its own body and loops.
The demo profile gets two fixture pieces so every branch can be checked in the browser pane. One layer (ui), no diagram.

## Decisions
### ADR-1. Where the wanted-line chips sit in an opened piece
- Options: once under the steps · inline on every step · inline on the first step only
- Chosen: once under the steps — every step can land the same set (`PlanStep` = `{ line, chance }`), chips per step would repeat 2-4 times (the player's choice, 2026-11-28)
- Consequences: the plan's F2 wording changed (see Plan changes).

### ADR-2. Shared row markup
- Options: one `card(key, rank, p, body)` snippet + shared CSS · generic `steps` / `chip` snippets for both gear and arcana · a new `UpgradeRow.svelte`
- Chosen: `card` snippet + shared CSS — what gear and arcana really share is the button shell (rank, icon, chevron, toggle); their steps and chips carry different content
  (bold line vs cost text, rank/share vs held level / `Lv n / 20` / covered), and per-item snippets can't be built inside a JS `.map()` (review finding)
- Consequences: two hand-written `{#each}` loops for steps, two for chips; one file.

### ADR-3. Narrow widths
- Options: wrap the second line · hide the bar first
- Chosen: wrap (`flex-wrap` on line 2, the next-step part its own flex item, so it drops to a third line) — nothing hidden (the player's choice)

## Data model
None. `UpgradeCards` props unchanged; `UpgradeInfo` gets four more props (F4). Demo fixture only (`src/infra/armory-demo.ts`, outside Tauri).

## Features

### Shared (used by F1-F3)
**Interfaces** (inside `UpgradeCards.svelte`; `import type { Snippet } from "svelte"`)
```svelte
<!-- the collapsed card: li.up (grade edge, .next on the first) > button[data-slot="row"][aria-expanded] with rank (or an empty 20 px column), icon, body, chevron;
     the opened block is rendered by the caller after it. `body` is declared inside each {#each} so it closes over x / plan / i. -->
{#snippet card(key: string, rank: number | null, p: Piece, body: Snippet)}
```
```ts
const nextText = (plan: PiecePlan): { text: string; chance: number } | null =>
  plan.steps[0] ? { text: `Reroll ${plan.steps[0].line}`, chance: plan.steps[0].chance }
  : plan.add ? { text: "Stone line", chance: plan.add.chance } : null; // null: safety only (todo = steps or add, upgrades.ts:44)
```
- Card: padding `px-3 py-2`; icon snippet at `size-8` (32 px), enchant badge kept; `.next` = a 1 px `--star` border, no glow.
- Bar: `.bar` inline 4 px × 64 px, `.now` `--gold`, `.gain` `--star` flat (no gradient); its `title` "Now X, ≈Y after the rerolls" kept.
- `.step`: grid `18px 1fr auto`, no pill background or border; `.n` an 18 px circle in `--muted` / `--foreground`, the first step's in `--star`.
- `.chip`: `.best` `--gold`, `.good` `--chart-4`, `.fine` muted (as today, padding `px-2`); `.cov` struck through.
- `.note`: `flex items-start gap-1.5 text-xs text-muted-foreground`, a 14 px Lucide icon (Gem, RotateCcw, Ban, Sprout); wraps, never truncates. `.opt` boxes removed.

### F0. Demo fixtures (test support)
- [x] **T0.1** add to Demo Alt in `src/infra/armory-demo.ts`: an Earring whose lines are all worth ≥ `KEEP` with room for a stone line (a todo piece with no step), and a Unique Arcana3 with missing skills (the farm branch); a carry-share (unranked) piece if one line of fixture does it — files: `src/infra/armory-demo.ts` — proves: `npm test` (`armory-demo.test.ts` green); a Node check that `buildUpgrades` on the demo now yields a step-less todo and a non-crafted arcana with `missing`.

### F1. Two-line gear cards with the next try
**Body:** line 1: "Up next" badge (first), name in `grade-<g>`, right `+gain` (`--ok-ink`). Line 2 (`flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground`):
slot label · bar · `<b>now</b> → <b class=star>≈after</b> / 100` · `≈N tries` (when steps) · next part `Reroll Crit · 12%` (`text-foreground`, from `nextText`).
Header line above the queue unchanged: "Reading the pieces… n / N", "N of M worth improving", "≈N tries for all", "How it's scored".
**Errors & edge cases:** `reading` on → known cards render (as today); one row open at a time (`picked` / `opened` / `toggle` unchanged), the first todo starts open.
**Tests** (EARS → test):
- two text lines at ~830 px → browser pane (`web-ui`), `resize_window` 1440 × 900 (Players content ≈ 830 px between nav 232 and inspector 280), demo Alt → Upgrades: `javascript_tool` reads each `li.up > button` height ≤ 56 px and logs the content width
- first step + chance on the card → the first card's text contains "Reroll" and "%"
- stone-line fallback → the T0.1 Earring's card shows "Stone line · n%"
- "Up next" + open at start; toggle closes others → clicks + `aria-expanded`
- flat bar → computed `background-image` of `.bar .gain` is `none`
- `npm run check`, `npm test` green

**Tasks**
- [x] **T1.1** `card` snippet, `nextText`, smaller icon, flat `.bar`, trimmed `.up` / `.next`; gear rows on `card` — files: `src/ui/parts/UpgradeCards.svelte` — proves: browser pane checks above, `npm run check`
- [x] **T1.2** narrow widths: at a 1100 px viewport (content ≈ 590) line 2 wraps with the next part on a third line; full-size screenshots at 1440 and 1100 — files: same — proves: browser pane screenshots

### F2. Opened gear piece as numbered steps
**Body:** `{#each plan.steps}` → `.step`: `.n` k+1, `Reroll <b>{s.line}</b>`, `{pct(s.chance)} a try`. Then `Lands any of:` + the `want` chips in one flex row, Best → Good → Fine
(label = rank or share, skill lines "+1", `title` = `why()`), legend `● Best ● Good ● Fine` (with "S / A / B" when `x.ranked`). Notes: stone (`ADD_LINE` stones + Kina, chance, lost on transfer),
reset (when `plan.reset && plan.steps.length`: 300 Kina + 3 Soul Codex, ≈ideal lines, ≈score), unobtainable (lines, "this slot's draw doesn't give it").
**Errors & edge cases:** no steps (stone only) → no step list, chips still shown for the stone line; `want` empty → no chips row.
**Tests:**
- every data point kept → browser pane on the Bracelet (steps, unobtainable, no stone) and the Necklace (steps, stone, reset): each present
- no boxed cards → `javascript_tool`: no `.opt`, `.step` background transparent
- chip hover = rank/share → each chip has a `title`; the T0.1 unranked piece (if added) shows a share label
- `npm run check`

**Tasks**
- [x] **T2.1** opened gear block rewritten (steps, chips once with legend, `.note` lines), `.opt` removed — files: `UpgradeCards.svelte` — proves: checks above
- [x] **T2.2** full-size screenshot of an opened piece, spacing fixed — files: same — proves: screenshot

### F3. Arcana in the same style
**Body** (`card(key, null, …)`): line 1 name; right `<n> missing`. Line 2: `kind · <b>have</b> / wanted skills ·` then crafted: `Transmute A + B · <pct1(better)> better (from {pool})`, else `Farm it`.
Opened: the arcana's own chips (shared `.chip` CSS): `✓` + `+level` when held, missing plain, `.cov` struck with "not needed", `Lv n / 20` (passives `Lv n`), today's three tooltips;
options as `.step` with `.n` = `o.fixed.length` (skills picked, as today), `Transmute picking <b>A + B</b>` + muted `· crystals + Kina` + "it has them already…" note, right `pct1(better) better · pct1(perfect) all` with today's `title`;
`.note` lines: farm advice (today's whole sentence, `!craft`), wasted levels (both kinds, and "find another {kind} … feed this one into it" when nothing is missing), "Every best-in-slot skill." when nothing is missing.
"Only a Unique arcana can be transmuted: …" stays as a short line.
**Tests:** browser pane on Demo Chalice (crafted, option, both wasted kinds), the T0.1 Unique Arcana3 (farm advice), Demo Parchment (notUnique line); `npm run check`.

**Tasks**
- [x] **T3.1** arcana rows on `card` with their own chips and option steps; notes as `.note` — files: `UpgradeCards.svelte` — proves: checks above

### F4. Text out of the way
**Interfaces**
```ts
// UpgradeInfo.svelte props
let { example, ranked, ranks, source, className, players }: {
  example: { p: Piece; plan: PiecePlan } | null; ranked: boolean;
  ranks?: { tiers: Record<string, number>; source: string; captured: string };
  source: { source: string; sourceUrl: string; captured: string }; className: string; players: number } = $props();
```
- `UpgradeInfo`: a "Sources & rules" block with what today's footer (`UpgradeCards.svelte:151`) says that the panel doesn't already (sources with dates and the link, Korea's top players + count, rank B skill lines, rings, value ranges not counted, Soul Binding on bracelets); today's Arcana hint (`:142`) merged into its Arcana block where not already said.
- `UpgradeCards` footer = one line: `Lines ranked by {ranks.source} ({ranks.captured}) · rings: <a>{source.source}</a> ({source.captured})`, or without ranks `Lines worth top {className}s' shares: <a>{source.source}</a> ({source.captured})`; the Arcana hint paragraph removed.
**Tests:** browser pane: one line under the queue; the info panel contains "Sync Stone", "Soul Binding", "can't be rerolled", "Chalice is crafted", "Korea"; the footer link has `target="_blank"`; `npm run check`; `npm test` green.

**Tasks**
- [x] **T4.1** `UpgradeInfo` props + "Sources & rules" + Arcana hint merged, and `UpgradeCards` passes the new props, footer to one line, Arcana paragraph removed (one commit: the props and their caller together) — files: `src/ui/parts/UpgradeInfo.svelte`, `src/ui/parts/UpgradeCards.svelte` — proves: checks above

### F5. Docs
- [x] **T5.1** rewrite CLAUDE.md's Upgrades description (`:67`, "now → after bar … a reset as two cards"): two-line cards with the next try, flat bar, numbered steps, chips once with a legend, one-line notes, one-line footer, the rules in "How it's scored"; mention the demo fixtures if CLAUDE.md lists the demo's pieces — files: `CLAUDE.md` — proves: review

## Risks
- Raw `<button>`s hit the legacy control rules → keep `data-slot="row"` (fix from `437d130`).
- Text moved to the info panel could be dropped → F4's phrase list covers both old paragraphs; the review compares old and new text side by side.
- Long `.note` sentences → they wrap, never truncate.

## Plan changes
- F2: wanted-line chips once under the steps instead of inline on each step (ADR-1, the player's yes 2026-11-28).
- Decisions: narrow widths wrap (ADR-3).

## Open questions
None.

## Build changes
- 2026-11-28, T1.2: at a 1100 px viewport the inspector hides and the content stays ≈ 803 px (cards still two lines), so the wrap was checked at 600 px (content 514: two lines) and 375 px (content 289: line 2 wraps, no horizontal scroll). Line 2's separators are a `.dot::before` (Svelte trimmed the space before `·` inside `{#if}`).
- 2026-11-28, T2.2: the inspector's global `.chip` (app.css, "Playing X") gave these chips a `10px 8px 0` margin since F7: the component's `.chip` now sets `margin: 0`. Step numbers use `--foreground` at 14% (`--muted` was invisible on `--card`).

## Review
Subagent review 2026-11-28, 12 findings, all applied: T4 merged into one task (props and caller together); generic `steps` / `chip` snippets dropped for one `card(…, body)` snippet + shared CSS;
arcana keep their own chips; T5.1 rewrites CLAUDE.md:67; the height test names its viewport; kept data listed (pool size, "+1", bar title, "/ 100", header, wasted and farm sentences);
arcana `.n` stays the picked count; the impossible "no step, no stone" case dropped; footer text merged without duplicates; link test added; demo fixtures (T0.1) for the stone-only and farm branches.

## Build review
Subagent code review 2026-11-28: no bugs. Fixed: "Sources & rules" repeated two sentences the panel already had; a wasted-only arcana card had lost its pool size and next action (now "Feed it into another <kind>", pool shown for crafted); footer branches merged; CLAUDE.md wording. Not changed: the S / A / B legend can disagree with a chip's colour when more than 10 lines of one rank sit above it (worth drops 1 per line); unlikely with the real tables.
