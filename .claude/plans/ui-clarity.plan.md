# Clearer buttons, links and the selected page

Status: building (S: built from the plan) · Type: change · Planned: 2026-12-15

## Problem
Players less used to the app don't see what can be clicked, and the page or tab they are on doesn't stand out (the player,
2026-12-15). The author knows where everything is; others don't.

## Analysis
- **Today:** buttons are shadcn-svelte's (`src/lib/components/ui/button/button.svelte`): `ghost` buttons have no border or
  background at rest (only on hover), `link` buttons are underlined only on hover; text links in panels ("Daily list", "All bosses",
  "Your drops on Twitch") look like coloured text. The selected sidebar item is `.tab[aria-current="page"]` (`src/app.css:202`):
  a faint `--sidebar-accent` background and a primary-coloured icon. `UnderlineTabs` and `ToggleGroup` mark the selected one lightly.
  The sidebar's groups (Tasks, Plan, Gear, World, Combat, Social) start closed (`App.svelte` `navOpen`, localStorage `aion2-nav-open`):
  a first start shows only Home, Wiki and Trophies.
- **Constraints:** restyle through the tokens in `app.css` (CLAUDE.md UI system), shadcn components restyled, not replaced; no new
  dependency; the Puurfect theme and the winter season override colours and must still read well.
- **Decisions (2026-12-15):** clearer buttons and links; the selected menu item and the selected tab kept in a visible colour.
  Not picked this round: menu groups open by default, a "Getting started" checklist, help on empty pages.

## Features to implement
- [ ] **F1. The selected page and tab stand out** (S) — sidebar: the current page in the primary colour (text, icon, a bar on its
  left, a tinted background); `UnderlineTabs`: the selected tab's text and a thicker underline in the primary colour; `ToggleGroup`:
  the selected item filled with a primary tint.
  - Acceptance (EARS): THE current page's menu item SHALL show in the primary colour with a bar on its left; THE selected tab of
    every `UnderlineTabs` and `ToggleGroup` SHALL show in the primary colour; WHILE the Puurfect theme or the winter season is on
    THE same SHALL hold with their colours.
  - Tests: browser check (Home, Weekly, Settings tabs, a ToggleGroup) in the default theme, Puurfect and `?season=winter`.
- [ ] **F2. What can be clicked looks clickable** (S) — every button and link shows the hand cursor; `ghost` buttons get a faint border
  and background at rest; `link` buttons and text links in panels are underlined at rest; hover and keyboard focus clearly visible.
  - Acceptance (EARS): THE app SHALL show the hand cursor over every button, link and clickable row; WHEN at rest THE ghost
    buttons SHALL show a border; THE text links SHALL be underlined.
  - Tests: `design.test.ts` keeps passing; browser check on Home, Daily, DPS Log, Players, Settings.

## Deferred
- **D1. Menu groups open by default** · Why later: not picked · Revisit when: the player asks.
- **D2. "Getting started" checklist on Home** · Why later: not picked · Revisit when: the player asks.
- **D3. Help on empty pages and icon-only buttons** · Why later: not picked · Revisit when: the player asks.

## Open questions
None.
