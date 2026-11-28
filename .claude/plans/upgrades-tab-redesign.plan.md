# Upgrades tab redesign

Status: designed · Type: change · Planned: 2026-11-28 · Design: upgrades-tab-redesign.design.md

## Problem
The Players page's Upgrades tab (built in the players redesign, F7) is hard to read: cards are tall, an opened piece is a stack of
boxes, and nothing says at a glance what to do next. Rework the component to be clearer and take less space, same data, same plan logic.

## Analysis
- **Today** (branch `feat/players-redesign`, worktree `clever-montalcini-b30baf`, not merged yet: the work continues there):
  - `src/ui/parts/UpgradeCards.svelte`: one column of bordered cards. A gear row (`:80-92`) = rank, 40 px icon with enchant, then three stacked lines:
    "Up next" badge + name, a 6 px bar with a rainbow gain gradient (`.bar`, `:159-162`), "slot · now → ≈after / 100 · ≈tries"; "+gain" and a chevron on the right (~70 px a row).
  - An opened gear row (`:93-109`): reroll steps as rounded pills with a gradient number bubble (`.step`, `.n`), a sentence "Reroll each until…",
    a Best / Good / Fine grid of chips (`TIERS`, `.chip`), Philosopher's Stone and reset as two tinted boxes (`.opt`), an unobtainable note.
  - Arcana (`:113-142`): same card rows; opened = skill chips, Transmute options as `.step` pills, farm advice, wasted levels box; then a ~120-word hint paragraph (`:142`).
  - "Already ideal" (`:144-149`): an icon strip with names on hover, skills at 20 as a line.
  - Footer (`:151`): a ~150-word paragraph on sources, ranks and rules.
  - One row open at a time already (`picked` / `opened` / `toggle`, `:55-58`); the first piece to improve opens at start.
  - `src/ui/parts/UpgradeInfo.svelte`: "How it's scored" panel (formulas worked on the first card).
  - Called once from `src/ui/pages/Players.svelte:260` (`up`, `reading`, `className`, `players`, `source`, `ranks`).
  - Plans come built from `domain/upgrades.ts` (`Upgrades`, `GearPlan`, `ArcanaItem`), `domain/reroll.ts` (`PiecePlan`: `steps`, `after`, `tries`, `add`, `reset`, `unobtainable`), `domain/arcana.ts`.
  - Outside Tauri the demo profile (`src/infra/armory-demo.ts`) feeds the tab, so it can be checked in the browser pane.
- **Gap:** low data per pixel, prose mixed into the data, every element the same visual weight, the next action hidden until a row is opened.
- **Constraints:** UI only: no change to `domain/reroll.ts` / `arcana.ts` / `upgrades.ts` or their tests; no new dependency (Lucide icons already allowed);
  the app's tokens (`--card`, `--border`, `--gold`, `--star`, `--ok-ink`, `--muted-foreground`, `--chart-*`) and shadcn / app components; `design.test.ts` green (no old shared classes);
  raw `<button>`s keep `data-slot` (legacy control rules); one column at any width (players-redesign decision); English UI.
- **Decisions:**
  - Pain points: rows too tall, opened piece a wall of boxes, hard to see what to do next. (Explanatory text: keep a short footer.)
  - Rows: keep the card shape, trimmed to two lines, no gradient bar.
  - Next action: every collapsed card shows its first step on its second line; the first card keeps "Up next" + highlight and starts open.
  - Opened piece: numbered steps, each one line; the wanted lines once under them as chips, tier = chip colour with one legend; stone and reset as one-line notes.
  - Narrow widths (< ~600 px): the card's second line wraps (the next step on a third line), nothing hidden.
  - Text: a one-line footer (source + date) under the queue; everything else moves into the "How it's scored" panel.
  - Arcana opened: skill chips (have / missing / not needed), Transmute choices as the same numbered lines; farm advice and wasted levels as one-line notes.
  - "Already ideal" stays an icon strip with names on hover; one row open at a time (as today).
  - Defaults (clarify pass): a piece with no reroll step but a stone line shows the stone line's chance on its card; a collapsed arcana shows its first Transmute option, else "Farm it".

## Features to implement
Ordered: implement top to bottom. All in `src/ui/parts/UpgradeCards.svelte` unless said.

- [ ] **F1. Two-line gear cards with the next try** (M) — collapsed card: line 1 = rank, item icon (32 px) with enchant, name (grade colour), "Up next" badge on the first, "+gain" and chevron right;
  line 2 = slot · thin flat bar now → after (`--gold` now, `--star` gain, no gradient) with "now → ≈after" · ≈tries · next step ("Reroll <line> · <n>% a try", or the stone line's chance when there is no step).
  - Acceptance (EARS):
    - THE collapsed gear card SHALL fit in two text lines at ~830 px (about 52 px tall, vs ~70 px today).
    - THE collapsed card SHALL show the piece's first reroll step and its chance a try without being opened.
    - IF a piece has no reroll step and has room for a Philosopher's Stone line THEN its card SHALL show "Stone line · <n>%" instead.
    - THE first card SHALL keep the "Up next" badge and highlight and SHALL start open.
    - WHEN a card is pressed THE card SHALL open and any other open card SHALL close; a second press SHALL close it.
    - THE score bar SHALL use flat token colours, no gradient.
  - Where: `UpgradeCards.svelte` (gear row markup, `icon` snippet size, `.bar` / `.up` styles).
  - Tests: browser pane (`web-ui`, demo profile → Upgrades): card height measured with `javascript_tool`, first card open, toggle closes others; `npm run check`.
  - Depends on: none

- [ ] **F2. Opened gear piece as numbered steps** (M) — each step one line: number, "Reroll <line>", "<n>% a try" right; then once, under the steps, "Lands any of:" with the wanted lines it lacks as small chips coloured by tier (Best / Good / Fine)
  (every step can land the same set: `PlanStep` = line + chance only, so chips per step would repeat; design decision 2026-11-28);
  one small legend for the tier colours (and rank / share on hover, as today's `why`); Philosopher's Stone and reset as one-line notes with an icon; unobtainable as a one-line note.
  - Acceptance (EARS):
    - THE opened piece SHALL show every data point it shows today: steps with chance, wanted lines with tier and rank/share, stone line (cost, chance, lost on transfer), reset (cost, ≈ideal lines, ≈score), unobtainable lines.
    - THE opened piece SHALL use no boxed cards inside the card (no `.opt` boxes, no pill-shaped steps).
    - WHEN a chip is hovered THE chip SHALL show its rank and note, or its carry share (as today).
  - Where: `UpgradeCards.svelte` (opened gear block, `.step` / `.chip` / `.opt` styles).
  - Tests: browser pane on a demo piece with several reroll steps and a stone line: every item present, screenshot; `npm run check`.
  - Depends on: F1

- [ ] **F3. Arcana in the same style** (S) — collapsed arcana = the same two-line card (no rank): kind · have / wanted skills · first Transmute option ("Transmute <A + B> · <n>% better") or "Farm it"; "<n> missing" right.
  Opened: skill chips (✓ have with +level, missing, struck through when not needed) + Transmute choices as F2's numbered lines (crystals + Kina, % better · % all) + farm advice and wasted levels as one-line notes.
  - Acceptance (EARS):
    - THE arcana cards SHALL share F1's card shape and F2's step and chip styles.
    - THE opened arcana SHALL keep every data point it shows today (skill levels and target, covered skills, each Transmute option's cost and odds, the "has them already" note, farm advice, wasted levels).
    - IF only non-Unique arcana are left THEN THE "Only a Unique arcana can be transmuted" line SHALL still show.
  - Where: `UpgradeCards.svelte` (arcana block).
  - Tests: browser pane on the demo profile's arcana; `npm run check`.
  - Depends on: F1, F2

- [ ] **F4. Text out of the way** (S) — the ~150-word footer becomes one line (source + date, link kept: "Lines ranked by <source> (<date>) · rings: <kisk> (<date>)"); the Arcana hint paragraph and the rest of the footer's rules move into `UpgradeInfo.svelte` (a "Sources & rules" block and the Arcana block).
  - Acceptance (EARS):
    - THE tab SHALL show at most one line of explanatory text under the queue.
    - THE "How it's scored" panel SHALL hold every rule and source the footer and Arcana hint state today (no text dropped, only moved).
    - THE source link SHALL still open in the browser (plain `<a target="_blank">`, caught by `openLinksInBrowser`).
  - Where: `UpgradeCards.svelte`, `UpgradeInfo.svelte` (props: `ranks`, `source`, `className`, `players` passed through).
  - Tests: browser pane: footer one line, info panel shows the moved text; `npm run check`; `npm test` (`design.test.ts`) green.
  - Depends on: F3

- [ ] **F5. Docs** (S) — CLAUDE.md's Players › Upgrades wording updated if it describes the card layout.
  - Acceptance (EARS):
    - THE CLAUDE.md layout section SHALL match the Upgrades tab as built.
  - Where: `CLAUDE.md`.
  - Tests: review.
  - Depends on: F1-F4

## Deferred
- **D1. Two-column queue in wide mode** — already deferred by players-redesign (D1) · Why later: one column chosen at any width · Revisit when: wide mode feels empty.
- **D2. Kina / stone totals for the whole queue** — players-redesign D2 · Why later: not asked · Revisit when: the player wants a shopping list.
- **D3. "Already ideal" folded / several rows open at once** — offered, not chosen · Why later: icons strip + one open row preferred · Revisit when: the queue gets long enough that the strip gets in the way.

## Open questions
None.
