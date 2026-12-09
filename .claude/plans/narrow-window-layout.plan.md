# Narrow window layout: right column as a drawer, nav as an icon rail

Status: designed · Type: bug · Planned: 2026-12-09 · Design: narrow-window-layout.design.md

## Problem
Issue #233 "Too cropped when not full screen": players say the page is hard to see and the side bars are intrusive when the
window is small (the left bar too). At 1200 px and below the right column (character, wallet, resets, events, field bosses)
becomes a full-width block above the page, so every page starts far down; the left nav keeps 232 px down to 760 px.

## Analysis
- **Today:** `src/app.css:172` shell = grid `232px | 1fr | 280px`; `src/app.css:267-274` (≤ 1200 px): the inspector turns
  static, `grid-row: 1` over `main` (`grid-row: 2`), an auto-fit grid of 220 px blocks → the page is pushed down by its
  whole height; `src/app.css:275-291` (≤ 760 px): nav = 52 px icon rail (labels clipped, `title` tooltips from
  `App.svelte:230`, group labels hidden, groups forced open), compact topbar. `src/ui/App.svelte:95-99` `wide` (localStorage
  `aion2-wide`) hides the right column (`.shell.no-inspector`), toggled by the page-head button `App.svelte:241`
  (`.side-toggle`, `ICON.panel`); `App.svelte:260` `<aside class="inspector">`. Default window 1280×760
  (`src-tauri/tauri.conf.json`).
- **Gap / root cause:** the ≤ 1200 px rule moves the inspector into the page's flow instead of out of it; the nav's rail
  only starts at 760 px, so between 760 and 1200 px the nav still takes 232 px.
- **Constraints:** CSS + Svelte only, no new dependency; UI state in localStorage/memory, nothing in `AppData`; styles in
  `app.css` `@layer components` (no old shared classes, `design.test.ts`); raw buttons need `data-slot`; English UI text.
- **Decisions:**
  - Right column at ≤ 1200 px = a slide-over drawer from the right, over the page, no reflow.
  - It is opened by the existing page-head panel button; the wide-window "hide column" (`wide`, `aion2-wide`) stays as is
    and separate.
  - The drawer always starts closed (app start, page change); its state is not saved.
  - While open: a light dim over the page; a click on it or Esc closes the drawer.
  - Left nav at ≤ 1200 px = the existing 52 px icon rail (the 760 px rail rules move up to 1200 px).
  - Breakpoint stays 1200 px (the default 1280 window keeps three columns).
  - Focus/keyboard (defaults, not asked): the button carries `aria-expanded`, Esc closes, focus returns to the button.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Right column as a drawer at ≤ 1200 px** (M) — replace the "strip above the page" rule with an off-canvas
  panel on the right that slides over the page, toggled by the page-head panel button.
  - Acceptance (EARS):
    - WHILE the window is ≤ 1200 px wide THE shell SHALL hide the right column and SHALL start every page directly under
      the top bar (no block above it).
    - WHEN the player clicks the page-head panel button at ≤ 1200 px THE app SHALL slide the right column in from the
      right, over the page (fixed, full height, 280 px, scrolls inside), without moving the page's content.
    - WHILE the drawer is open THE app SHALL dim the page behind it, and the panel button SHALL show `aria-expanded="true"`.
    - WHEN the player clicks the dim, presses Esc or opens another page THE app SHALL close
      the drawer, and focus SHALL return to the panel button when it was closed by Esc or the dim.
    - THE drawer SHALL start closed at app start; its open state SHALL NOT be saved.
    - WHILE the window is > 1200 px THE panel button SHALL keep its current behaviour (`wide`, `aion2-wide`), and the
      drawer state SHALL have no effect.
    - IF the window is widened past 1200 px while the drawer is open THEN THE app SHALL show the normal column (per
      `wide`) with no dim left over.
    - THE drawer SHALL sit above the sticky top bar (z 20) and, while open, above the mascot (the Sheet's z-50, the
      palette's layer; design ADR-1).
  - Where: `src/ui/App.svelte` (a `drawer` `$state`, the button's handler picks drawer vs `wide` by
    `matchMedia("(max-width: 1200px)")`, a dim element, Esc in the existing `keydown`, close in `go()` / on hash change),
    `src/app.css` (the ≤ 1200 px block: `.inspector` fixed off-canvas + `.open`, the dim, no `grid-row` swap for `main`).
  - Tests: UI check in the browser pane (`web-ui`): at 1100×760 the page starts under the top bar; the button opens the
    drawer over the page (page content's position unchanged, read with `getBoundingClientRect`); dim click, Esc and a
    page change each close it; at 1280×760 the button still hides/shows the column; widening with the drawer open
    leaves no dim. Screenshots at full size. `npm run check` and `npm test` (`design.test.ts`) pass.
  - Depends on: none

- [ ] **F2. Nav as an icon rail at ≤ 1200 px** (S) — move the existing 52 px rail rules from the 760 px query to the
  1200 px one; keep the compact top bar and smaller page padding at ≤ 760 px.
  - Acceptance (EARS):
    - WHILE the window is ≤ 1200 px wide THE nav SHALL be the 52 px icon rail (every group's icons, labels as tooltips,
      badges on icons), and the page SHALL take the rest of the width.
    - WHILE the window is > 1200 px THE nav SHALL be the 232 px labelled list as today.
    - WHILE the window is ≤ 760 px THE top bar and page padding SHALL be compact as today.
  - Where: `src/app.css` (the two media queries).
  - Tests: UI check in the browser pane at 1100, 1280 and 700 px wide: rail / full nav / rail + compact top bar; every
    page reachable from the rail; tooltips present (`title`).
  - Depends on: none (done with F1 in the same media query, after it)

## Deferred
Not in this round.

- **D1. Collapse-the-nav button at any width** — a toggle to use the rail on wide windows too · Why later: the
  automatic rail at ≤ 1200 px covers the reported case · Revisit when: players ask for the rail on full-screen windows.
- **D2. Raise the breakpoint to 1400 px** — the default 1280 window would get the compact layout · Why later: the
  player chose to keep 1200 px · Revisit when: complaints continue at the default window size.

## Open questions
None.
