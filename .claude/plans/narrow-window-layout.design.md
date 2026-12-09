# Narrow window layout: design

Status: built · Plan: narrow-window-layout.plan.md · Designed: 2026-12-09

## Overview
Two changes to the shell, UI layer only (`src/ui/App.svelte`, `src/app.css`), nothing saved in `AppData`.
At ≤ 1200 px the right column leaves the grid: its content (a snippet) is rendered inside the installed, unused shadcn
`Sheet` (bits-ui Dialog, side right) instead of the `<aside>`; the page-head panel button opens it. Above 1200 px the
same snippet renders in the `<aside>` as today, and the button keeps toggling `wide`. The nav's existing 52 px icon-rail
rules move from the 760 px media query to the 1200 px one. No diagram: one layer.

## Decisions
### ADR-1. How the drawer is built
- Options: reuse the shadcn `Sheet` (`src/lib/components/ui/sheet`) · CSS off-canvas of the same `<aside>` (fixed +
  `.open` class, hand-made dim and Esc)
- Chosen: Sheet — dim, click-outside, Esc, focus trap and focus return come with bits-ui; the component is already in the
  repo (no new dependency, no `shadcn add`).
- Consequences: the column's markup becomes a `{#snippet column()}` rendered in one of two places (only one mounted at a
  time); the Sheet portals to `<body>` at z-50, so while open it is above the mascot (z-40) and the palette shares its
  z-index (only one is open at a time in practice). Plan criterion changed accordingly (Plan changes).

### ADR-2. Detecting "narrow"
- Options: `MediaQuery` from `svelte/reactivity` (already used in `src/lib/hooks/is-mobile.svelte.ts`) · a manual
  `matchMedia` listener
- Chosen: `new MediaQuery("max-width: 1200px")` — reactive, removes its listener itself, same query string as the CSS.

## Data model
None. The drawer's open state is memory only (`$state`, starts `false`); `wide` / localStorage `aion2-wide` unchanged.

## Features

### F1. Right column as a drawer at ≤ 1200 px
**Interfaces** (`src/ui/App.svelte`)
```ts
import { MediaQuery } from "svelte/reactivity";
import * as Sheet from "$lib/components/ui/sheet/index.js";

const narrow = new MediaQuery("width <= 1200px");     // same breakpoint as app.css (range syntax: no fractional gap)
let drawer = $state(false);                            // never saved
function togglePanel(): void { if (narrow.current) drawer = !drawer; else toggleWide(); }
$effect(() => { void ui.tab; drawer = false; });           // any page change closes it (see Build changes)
$effect(() => { if (!narrow.current) drawer = false; }); // widened past 1200 px: the Sheet closes normally
```
```svelte
{#snippet column()} …today's <aside> children, unchanged, minus the unused id="char" on the select… {/snippet}
{#if !narrow.current}<aside class="inspector" aria-label="Timers">{@render column()}</aside>{/if}
<!-- Root always mounted: bits-ui renders the content only while open, so closing never unmounts an open dialog
     (no scroll lock / pointer-events left on <body>, the out-animation runs) -->
<Sheet.Root open={drawer && narrow.current} onOpenChange={(o) => { drawer = o; }}>
  <Sheet.Content side="right" showCloseButton={false}
    class="inspector drawer block data-[side=right]:w-[280px] data-[side=right]:sm:max-w-[85vw] max-w-[85vw] gap-0 bg-sidebar overflow-y-auto">
    <Sheet.Title class="sr-only">Wallet and timers</Sheet.Title>{@render column()}</Sheet.Content>
</Sheet.Root>
<!-- page-head button: onclick={togglePanel}; aria-pressed={!wide} only when wide window,
     aria-expanded={drawer} when narrow; title "Show the wallet and timers" / "Hide …" by the state that applies -->
```
CSS (`src/app.css`, `@layer components`):
- remove from `@media (max-width: 1200px)` the inspector strip rules (`.inspector { position: static; … grid … }`,
  `.inspector details > summary.label`, `main { grid-row: 2 }`, `.side { grid-row: 1 / span 2 }`); keep
  `.shell { grid-template-columns: 52px minmax(0, 1fr) }` (F2).
- the Sheet's own utilities live in Tailwind's `utilities` layer, which beats `@layer components`, and its width ones are
  `data-[side=right]:w-3/4` / `data-[side=right]:sm:max-w-sm` (specificity 0,2,0, a different variant: tailwind-merge
  keeps them), so the overrides use the same variant: `data-[side=right]:w-[280px] data-[side=right]:sm:max-w-[85vw]`;
  `bg-sidebar`, `gap-0` and `block` (instead of the Sheet's `flex flex-col`: the column's children are plain blocks)
  merge normally. The Sheet's `fixed inset-y-0 h-full` already beat the shared `.side, .inspector` sticky/height rule;
  `.inspector` gives padding and the left border. No `.inspector.drawer` rule needed (`drawer` is a hook for the checks).
- no close X (`showCloseButton={false}`): at `top-3 right-3` it covered the character select; the dim and Esc close it.
- the two media queries use range syntax, `(width <= 1200px)` / `(width > 1200px)` (the old `max-width: 1200px` /
  `min-width: 1201px` left fractional widths at 125% scaling under neither).
- `.shell.no-inspector .inspector { display: none; }` stays (wide windows only: the aside isn't mounted when narrow).

**Errors & edge cases:**
- widened past 1200 px with the drawer open → `$effect` sets `drawer = false`, the Sheet unmounts, the aside shows per `wide`.
- narrowed below 1200 px while `wide` is on → the aside isn't mounted anyway; `wide` is kept for when it widens again.
- page change from the palette or a link (hash change) → `drawer = false`.
- Ctrl+Z inside the drawer → the window `keydown` still runs (bits-ui doesn't stop it); unchanged behaviour.
- the character `NativeSelect` / checkboxes inside the portal → same `ui` state, no change.
- season / Puurfect styles target `.side`, not `.inspector`: the drawer keeps `--sidebar` colours.
- `toggleWide` from wide window then narrowing: button title/state follows `narrow.current`.

**Tests** (EARS → test; UI checks in the browser pane, `web-ui`, `resize_window`):
- WHILE ≤ 1200 px … start every page directly under the top bar → at 1100×760: `.page-head` top ≈ top bar bottom + 20 px; no `aside.inspector` in the DOM.
- WHEN the button is clicked … slide in over the page without moving content → `main` `getBoundingClientRect()` equal before/after; `[data-slot=sheet-content]` visible, 280 px wide (computed width, not 384), its children not stretched into a flex column, character select fully visible.
- WHILE open … dim, `aria-expanded="true"` → `[data-slot=sheet-overlay]` present; button attribute read.
- WHEN dim click / Esc / page change … close; focus back on the button → each of the three (a page change from the palette, Ctrl+K, which opens over the drawer), then `document.activeElement` is the panel button for Esc and dim (bits-ui returns focus to the element focused before opening).
- THE drawer SHALL start closed → reload at 1100 px: no sheet content.
- WHILE > 1200 px … button keeps `wide` behaviour → at 1280×760 the click hides/shows `aside.inspector`, `localStorage["aion2-wide"]` flips.
- IF widened while open … no dim left → open at 1100, resize to 1280: no overlay, aside visible.
- THE drawer above the top bar … → screenshot with drawer open: top bar dimmed under it.
- `npm run check`, `npm test` (`design.test.ts`) pass.

**Tasks**
- [x] **T1.1** Column as a snippet, `narrow` + `drawer` + `togglePanel`, Sheet when narrow, aside when wide, close on page/hash change and on widening; button attributes — files: `src/ui/App.svelte` — proves: `npm run check`; the UI checks above (open/close paths)
- [x] **T1.2** CSS: drop the ≤ 1200 px strip rules, drawer padding/border, utilities on `Sheet.Content` — files: `src/app.css`, `src/ui/App.svelte` — proves: UI checks at 1100 / 1280 (page under top bar, content not moved, 280 px drawer), full-size screenshots, `npm test`

### F2. Nav as an icon rail at ≤ 1200 px
**Interfaces** — CSS only: the rail rules (`.shell` 52 px column, `.side` padding, `.brand` labels hidden, `.side details::details-content`, `.side > details` separators, `.side .tab` centred 40 px, `.lbl` clipped, `.count` hidden, `.badge` on the icon) move from `@media (max-width: 760px)` into `@media (max-width: 1200px)`; `@media (max-width: 760px)` keeps only `main` padding, `.topbar` compact, `.search-btn`, `.patreon-btn span`.

**Errors & edge cases:** Puurfect `.side::before` paw prints and season `.side` backgrounds on a 52 px rail → visual check; `title` tooltips already on every `.tab` (`App.svelte:230`).

**Tests:**
- WHILE ≤ 1200 px … rail → at 1100 px `nav.side` width 52 px, `.lbl` clipped, every tab clickable.
- WHILE > 1200 px … 232 px list → at 1280 px width 232 px, labels shown.
- WHILE ≤ 760 px … compact top bar → at 700 px Patreon label hidden, page padding 16 px.

**Tasks**
- [x] **T2.1** Move the rail rules to the 1200 px query — files: `src/app.css` — proves: the three width checks + screenshots (default and Puurfect theme)

## Risks
- Sheet's `data-[side=right]:` width utilities beat plain ones → overridden with the same variant; the computed width is part of the UI check.
- The palette (Dialog, z-50) opened with Ctrl+K while the drawer is open → both modal; bits-ui stacks the later one on top; picking a page closes the drawer.
- Closing by unmount leaving body locked → avoided: `Sheet.Root` always mounted, open bound to `drawer && narrow.current`.

## Review
Subagent review (2026-12-09), all fixed in this file: drawer width lost to the Sheet's `data-[side=right]:` utilities;
Sheet unmounted while open; "click the button again" impossible under the dim; close X over the character select;
flex column layout; needless sticky fallback; `id="char"` possibly doubled; no `Sheet.Title`; fractional-width gap
between the media queries.

## Plan changes
- F1 criterion "below the palette dialog and the mascot" → "above the sticky top bar and the mascot while open (z-50,
  same layer as the palette)": follows ADR-1, the player's choice of the Sheet (2026-12-09).
- F1 criterion "clicks the panel button again" dropped: the dim covers the button, so that click is the dim click (review).

## Open questions
None.

## Build changes
- 2026-12-09, T1.1: "close on page change" is one `$effect` on `ui.tab` instead of `drawer = false` in `go()` and
  `onhashchange`: the palette, Pets, Members and PlayerCard set `ui.tab` themselves with `replaceState` (no hashchange),
  so the drawer stayed open after picking a page in the palette (found in the browser check).
- 2026-12-09, review: `text-[length:inherit]` on `Sheet.Content`: the Sheet's `text-sm` shrank inherited text to 11.4 px
  (the aside's is 13 px). Accepted as is: folds in the drawer (Wallet, Resets…) open again each time it opens (remounted).
