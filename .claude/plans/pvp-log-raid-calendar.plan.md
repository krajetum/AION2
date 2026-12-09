# PvP Log and Raid plan calendar (issue #234)

Status: designed · Design: pvp-log-raid-calendar.design.md · Type: change · Planned: 2026-12-09

## Problem
GitHub issue krajetum/AION2#234 (player feedback, Italian): the Raid plan's "This week / Next week" and "Every week / Only this week"
buttons aren't clear to everyone; the Arena log should be called "PvP log", with columns "Arena history" and "Kill history"; it still
loads too slowly, and clicking a name or a match should be looked up before the rest; 5v5 arenas don't show in the arena history.
The player wants a proper calendar component from an established library, and both pages redesigned with the design tool.

## Analysis
- **Today:**
  - Raid plan week choice = a ToggleGroup "This week / Next week" (`src/ui/pages/guild/RaidPlan.svelte:205`, `offset` 0/1, `week = addWeeks(thisWeek, offset)`);
    save scope = ToggleGroup "Every week / Only this|next week" (`RaidPlan.svelte:219`, `scope` "every" | "week"), with hint text at `:229`.
  - The Worker accepts a week from last week to 3 weeks ahead (`server/src/validate.ts:416` `parseAvailability`) but keeps only
    `MAX_WEEKS = 3` week overrides per member, the latest weeks winning (`validate.ts:412`, `mergeWeeks` `:463`).
  - Arena page `src/ui/pages/Arena.svelte` (tab id `arena`, sidebar group "Combat" in `src/ui/state.svelte.ts:15`, badge `App.svelte:171`):
    "Match history" left, "Kill history" right (all kills of the view rendered at once, up to `MAX_KILLS` 500).
  - Slowness, root cause: `Arena.svelte:63` looks up `officialProfile` for every kill row of the view shown, and `:51` for every player of
    an opened match; `PlayerCard.svelte:23` too. `officialProfile` (`src/infra/armory.ts:124`) always queues at the "later" priority
    (`slot(first=false)`, `armory.ts:27`), so an opened match or a clicked player waits behind up to ~1000 kill-row requests.
  - shadcn-svelte has a Calendar built on bits-ui (installed); it imports `@internationalized/date` (not installed).
  - `src/domain/players.ts:8` `pageOf(list, page, size)` already pages a list.
- **Gap / root cause:** the week controls name relative weeks and an abstract scope; the lookup queue has no notion of what the player
  clicked; the kill history asks for every row, not the ones shown; the page name doesn't say "PvP".
- **Constraints:** allowed deps only (`@internationalized/date` approved by the player for the shadcn Calendar, added through
  `npx shadcn-svelte@1.8.1 add calendar`; CLAUDE.md's allowed list updated); layers `domain` ← `app` ← `ui` / `infra`; raid-plan weeks in
  `RAID_PLAN.timeZone`, Monday first (`weekOf`); `server/` change deploys through the `server` job; the internal name "Fight Log" stays
  the DPS Log's (tab `fights`); the tab id `arena` and save key `AppData.arena` stay (no migration).
- **Decisions:**
  - Design phase (2026-12-09): mockups on the design canvas https://claude.ai/artifact/9dHXqZQ2bxbhnNzSAHBxjg; kept: Arena/Battlefield filter, Raid plan two-column layout; turned down: count tiles, size label, details panel (REJECTED_PROPOSALS.md).
  - Calendar = shadcn-svelte Calendar as a week picker; the hourly grid stays.
  - Pickable weeks: this week to 3 weeks ahead; the Worker's `MAX_WEEKS` raised to 4 so all four can hold own hours.
  - "Every week / Only this week" → a Switch "Repeat every week" (on = your usual week, off = only the picked week, its dates shown).
  - Page name "PvP Log"; columns "Arena history" and "Kill history".
  - Performance: clicks jump the queue; kill history paged at 25 rows, lookups only for the page shown.
  - Redesign covers the PvP Log and the Raid plan; mockups made with the design tool in the design phase, then built.
  - 5v5 arenas missing: deferred until a recording exists.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Rename to PvP Log** (S) — sidebar, palette, page title and intro say "PvP Log"; the left column "Arena history", the right "Kill history".
  - Acceptance (EARS):
    - THE sidebar, the search palette and the page SHALL show "PvP Log" for tab `arena`.
    - THE PvP Log SHALL title its columns "Arena history" and "Kill history".
    - THE app SHALL keep the tab id `arena` and `AppData.arena` unchanged (existing saves and remembered tabs open the page).
  - Where: `src/ui/format.ts` (tab label), `src/ui/pages/Home.svelte` (link), `src/ui/pages/Arena.svelte`, CLAUDE.md
  - Tests: UI check in the browser pane (`web-ui`): sidebar label and both panel titles; `design.test.ts` still passes.
  - Depends on: none

- [ ] **F2. Clicked lookups first** (S) — an opened match's players and a clicked player's card are looked up ahead of background lookups.
  - Acceptance (EARS):
    - WHEN a match is opened THE PvP Log SHALL ask its players' official profiles at the first priority.
    - WHEN a player row is opened (match or kill history) THE PlayerCard SHALL ask that profile at the first priority.
    - WHILE kill-history lookups are queued THE queue SHALL start first-priority requests before them.
    - IF the site is down (`siteDown`) THEN a first-priority lookup SHALL still be tried (as the Players page's are).
  - Where: `src/infra/armory.ts` (`officialProfile(name, serverId, first = false)`), `src/ui/pages/Arena.svelte`, `src/ui/parts/PlayerCard.svelte`
  - Tests: UI check outside Tauri (the demo queue): with a full kill page queued, opening a match fills its GS/CP before the kill rows;
    `npx tsc --noEmit`.
  - Depends on: none

- [ ] **F3. Kill history paged** (S) — 25 rows a page with a pager; profiles looked up only for the rows of the page shown.
  - Acceptance (EARS):
    - THE Kill history SHALL show at most 25 rows a page, newest first, with page controls when there are more.
    - WHEN a page is shown THE PvP Log SHALL look up only that page's players not asked yet this visit.
    - WHEN the view (kills / assists / killed by) changes THE Kill history SHALL go back to page 1.
    - IF a new kill arrives THEN the page shown SHALL stay valid (clamped by `pageOf`).
  - Where: `src/ui/pages/Arena.svelte`, reusing `src/domain/players.ts` `pageOf(list, page, 25)`
  - Tests: existing `pageOf` tests cover the clamping; UI check: 26+ demo kills → two pages, lookups only for page 1 until page 2 opens.
  - Depends on: F1

- [ ] **F4. Raid plan week picker** (M) — a calendar popover picks the week (this week to +3); "Repeat every week" switch replaces the scope toggle.
  - Acceptance (EARS):
    - WHEN a day in the calendar is clicked THE Raid plan SHALL show the week holding it (Monday first, `RAID_PLAN.timeZone`) in My hours and Everyone.
    - THE calendar SHALL disable days before this week's Monday and after the Sunday 3 weeks ahead, and highlight the picked week.
    - THE week button SHALL show the picked week's dates (e.g. "8 – 14 Dec").
    - WHILE "Repeat every week" is on THE Save SHALL store the hours as the usual week; WHILE off, only for the picked week (its dates in the hint).
    - WHEN the picked week has its own hours THE switch SHALL start off (as `scope` starts on "week" today).
    - THE Worker SHALL keep up to 4 week overrides per member (`MAX_WEEKS` 4), so this week's own hours survive saving 3 more.
  - Where: `npx shadcn-svelte@1.8.1 add calendar popover` (adds `@internationalized/date`), `src/domain/raidplan.ts` (a pure helper for
    the pickable range / the week of a date), `src/ui/pages/guild/RaidPlan.svelte`, `server/src/validate.ts` (`MAX_WEEKS`), CLAUDE.md
    (allowed deps, raid plan text)
  - Tests: `npm test` — raidplan helper (week of a date across a DST change, range ends inclusive, outside the range refused);
    server test: `mergeWeeks` keeps 4 weeks; UI check of the popover and switch.
  - Depends on: none

- [ ] **F5. Redesign PvP Log and Raid plan** (L) — both pages laid out per mockups made with the design tool in the design phase and
  approved by the player; built from the existing components (`Panel`, `UnderlineTabs`, `StatTile`, shadcn ui), dark tokens, Puurfect theme too.
  - Acceptance (EARS):
    - THE PvP Log and the Raid plan SHALL match the approved mockups at the app's widths (narrow and `xl`).
    - THE redesign SHALL keep every function of F1-F4 and of today's pages (map naming, PlayerCard, guests, call-ups, test ping).
    - THE pages SHALL use no legacy shared classes (`design.test.ts`).
    - THE Arena history SHALL offer All / Arena / Battlefield filter chips (by `matchKind`), All by default.
    - THE Raid plan SHALL put the week picker, the "Repeat every week" switch with its hint and Undo / Save in a left column, the hour grid on the right (stacked on narrow widths).
    - WHEN a match is opened THE Arena history SHALL expand it inline with today's full player table (Server, Lv, GS, CP, Dealt, Taken, Deaths).
  - Where: `src/ui/pages/Arena.svelte`, `src/ui/pages/guild/RaidPlan.svelte`, their parts
  - Tests: `npm run check`, `design.test.ts`, full-size screenshots in the browser pane compared with the mockups (default and Puurfect).
  - Depends on: F1, F2, F3, F4

## Deferred
Not in this round.

- **D1. 5v5 arenas missing from Arena history** — find why the engine (`engine.rs:575` `arena_match`) or the page drops them · Why later:
  the cause can't be seen without data · Revisit when: the player has a packet recording of a 5v5 match (Settings > Diagnostics), then
  `replay` it.
- **D2. Drop queued lookups of pages no longer shown** — the armory queue can't cancel; paging fast still sends the old page's lookups ·
  Why later: 25 rows a page keeps it small · Revisit when: paging feels slow.
- **D3. Profiles cached across visits** (offered, not picked) — GS/CP kept in the save · Revisit when: the player asks.

## Open questions
None.
