# PvP Log and Raid plan calendar (issue #234): design

Status: building · Plan: pvp-log-raid-calendar.plan.md · Designed: 2026-12-09

## Overview
Rename the Arena page to "PvP Log" (labels only: tab id `arena` and `AppData.arena` stay). Make the armory queue honour clicks: the
request queue moves into a small Tauri-free module (`src/infra/queue.ts`, tested with `node --test`) where a URL marked urgent is
started before every "later" waiter, whoever queued it; a first-priority call also skips a cached failure. Page the kill history (25 a
page, existing `pageOf`) so only the page shown is looked up. On the Raid plan, a shadcn-svelte Calendar in a Popover picks any of this
week + 3 (the Worker keeps 4 overrides), and a "Repeat every week" Switch replaces the Every week / Only this week toggles (yours and
the guest form's). Both pages are laid out per the design canvas (https://claude.ai/artifact/9dHXqZQ2bxbhnNzSAHBxjg) as trimmed in
the design interview. The browser demo gets enough kills and matches to check all of it.

```mermaid
sequenceDiagram
  participant UI as Arena.svelte / PlayerCard
  participant A as infra/armory.ts officialProfile
  participant Q as infra/queue.ts
  participant R as armory_get (Rust) / demo
  UI->>A: officialProfile(name, server, first=true) (click)
  A->>Q: urge(searchUrl) — any waiter for it starts before "later" ones, retries too
  A->>A: kept(...): a cached failure is skipped when first
  Q->>R: search
  A->>Q: urge(infoUrl) then profileOf(id, server, first)
  Q->>R: profile
  R-->>UI: Profile → GS / CP cells
```

## Decisions
### ADR-1. Making a click jump a queue that already holds the same request
- Options: A) move the waiting entry once (`promote`) · B) an `urgent` set of URLs that the queue consults whenever it picks the next
  waiter · C) bypass the `kept` cache for clicks (duplicate requests) · D) a cancellable queue
- Chosen: B — `kept` caches the promise, so a click must speed up the request already queued; B survives the search's retry and a
  waiter re-queuing in `slot`'s loop (A loses the promotion in both: review finding), sends nothing twice, and needs no name-keyed set.
- Consequences: an urgent URL stays urgent for the session (a set of a few strings, cleared from the set when its request starts). D stays Deferred (plan D2).

### ADR-2. Queue in its own module
- Options: A) keep `slot` inside `armory.ts` (imports Tauri) · B) `src/infra/queue.ts`, no Tauri import, `armory.ts` uses it
- Chosen: B — the click order is the riskiest logic here and B lets `node --test` cover it (the test runner globs `src/**/*.test.ts`).
- Consequences: one more small file; `armory.ts` behaviour otherwise unchanged (4 at once, 150 ms apart).

### ADR-3. Week picker
- Options: A) shadcn-svelte Calendar (bits-ui + `@internationalized/date`) in a Popover · B) native `<input type="week">` · C) arrows ‹ ›
- Chosen: A — the player asked for an established calendar component; B renders inconsistently in WebView2 and shows ISO week numbers.
- Consequences: one new dependency `@internationalized/date` (approved in the plan), generated `calendar` and `popover` components
  under `src/lib/components/ui/` (excluded from `tsc`, covered by svelte-check).

## Data model
- No `AppData` change, no migration (tab id `arena`, `AppData.arena`, `fights.json` untouched).
- Worker: `server/src/validate.ts` `MAX_WEEKS` 3 → 4 (no D1 migration: `weeks` is a JSON column). Guests share `mergeWeeks`, so they get 4 too.
  `isWeek` already accepts up to +22 days (week +3).
- Browser demo only (`src/infra/meter.ts`): more demo kills and matches; never saved by the real app.

## Features

### F1. Rename to PvP Log
**Interfaces**
```ts
// src/ui/format.ts:20 — the tab's label and blurb (sidebar, palette, page title)
arena: ["PvP Log", "Arena and battlefield matches, PvP kills, assists and deaths."]
```
`Arena.svelte`: Panel titles "Arena history" (was "Match history") and "Kill history"; Intro says PvP Log. `Home.svelte:91` link text
"PvP Log". PlayerCard comment.
**Errors & edge cases:** a remembered tab `arena` / `#arena` still opens the page (id unchanged).
**Tests** (EARS → test):
- sidebar / palette / page show "PvP Log"; columns titled → UI check (`web-ui`): sidebar label, Home link, both Panel titles
- tab id and `AppData.arena` unchanged → `npx tsc --noEmit` + `npm test` (no type or save change)

**Tasks**
- [x] **T1.1** Labels and titles — files: `src/ui/format.ts`, `src/ui/pages/Arena.svelte`, `src/ui/pages/Home.svelte`, `src/ui/parts/PlayerCard.svelte` (comment), CLAUDE.md — proves: UI check

### F2. Clicked lookups first
**Interfaces**
```ts
// src/infra/queue.ts (no Tauri import)
export interface Queue {
  /** Waits for a free slot (at most `max` in flight, starts `gapMs` apart). An urgent `url` goes before every non-urgent waiter. Returns `done`. */
  slot(first?: boolean, url?: string): Promise<() => void>;
  /** Marks a URL urgent: its waiter (now or later, retries too) is picked right after the "first" waiters. Empty URL ignored. */
  urge(url: string): void;
}
export function makeQueue(max = 4, gapMs = 150, now = Date.now, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Queue;
// done(): next = waiting.first.shift() ?? the first later waiter whose url is urgent (removed from urgent) ?? waiting.later.shift()

// src/infra/armory.ts
const q = makeQueue();
async function getJson(url: string, first = false): Promise<any>;              // q.slot(first, url) on both the Tauri and the demo path
function kept<T>(key: string, keepMs: number, make: () => Promise<T>, failedMs = FAILED_MS, first = false): Promise<T>;
//   cache entry { until, p, failed }; IF first AND the entry failed THEN make() again (a click tries the site)
export function searchPlayers(name: string, serverId: number, first = true): Promise<Found[]>;   // passes first to kept
export function profileOf(characterId: string, serverId: number, first = true): Promise<Profile | null>; // passes first to kept
export async function officialProfile(name: string, serverId: number, first = false): Promise<Profile | null>;
//   first → q.urge(searchUrl(name, serverId)); search; then q.urge(infoUrl(id, serverId)); profileOf(id, serverId, first)
```
UI:
```ts
// Arena.svelte — asked remembers the priority it was asked at
const asked: Record<string, "first" | "later"> = {};
const lookUp = (name: string, serverId: number, k: string, first: boolean) => { asked[k] = first ? "first" : "later"; officialProfile(name, serverId, first)… };
// match effect: skip only when asked[k] === "first" (a key the kill page asked "later" is asked again, first → urged)
// kill-page effect: skip when k in asked
```
`PlayerCard.svelte` calls `officialProfile(name, server, true)`.
**Errors & edge cases:**
- site down: a first call skips the cached failure and `getJson` already skips `siteDown` for first → a click shows the real result or error.
- the same player queued twice (kill row then click): one request (same `kept` promise), its URL urged.
- the search's 400 ms retry after a failure: same URL, still urgent → stays ahead.
- demo mode (`!isTauri()`): the demo path goes through `q.slot(first, url)` too, so the UI check exercises it.
**Tests** (EARS → test):
- queue starts first and urgent requests before later ones → `src/infra/queue.test.ts` "urgent waiter starts before earlier later waiters", "first waiters still go before urgent", "a re-queued urgent waiter keeps its place", "empty url is never urgent", "at most max in flight, gapMs apart" (fake `now` / `sleep`)
- opened match asks first, also for players the kill page asked → UI check (demo, F2b data): open a match whose opponent is on the kill page, its GS/CP fill before the rest of the page
- PlayerCard asks first → UI check: open a kill row's card while the page's lookups run; it fills next
- site down still tried for first → `kept`'s failed-entry bypass reviewed in T2.2; UI check not possible without the real site (say so)

**Tasks**
- [x] **T2.1** (test first) `queue.ts` + `queue.test.ts` — files: `src/infra/queue.ts`, `src/infra/queue.test.ts` — proves: the queue cases
- [x] **T2.2** `armory.ts` on the queue: `getJson` passes the url (both paths), `kept(…, first)` skips a failed entry, `officialProfile(…, first)` urges — files: `src/infra/armory.ts` — proves: `npm test`, `npx tsc --noEmit`
- [x] **T2.3** Demo data: ~40 kills (kinds mixed, players from two demo matches, some on the matches' rosters) and a 10v10 battlefield match next to the arena one — files: `src/infra/meter.ts` (demo only) — proves: UI check shows 2 kill pages and both match kinds
- [x] **T2.4** Callers: `asked` with priority, opened match and PlayerCard first — files: `src/ui/pages/Arena.svelte`, `src/ui/parts/PlayerCard.svelte` — proves: UI check (order)

### F3. Kill history paged
**Interfaces**
```ts
// Arena.svelte
const KILL_PAGE = 25;
let killPage = $state(0);
const shown = $derived(pageOf(kills, killPage, KILL_PAGE));   // src/domain/players.ts, 0-based, clamps
// the kill-page lookup $effect iterates shown.items (was kills); the UnderlineTabs onchange sets killPage = 0
```
Pager under the table: "from–to of N" + ‹ › Buttons (`aria-label` "Previous page" / "Next page"), only when `shown.pages > 1`.
**Errors & edge cases:** a new kill arrives (front of the list) → the page index stays, `pageOf` clamps; an opened row (`killOpen`) on another page isn't shown.
**Tests** (EARS → test):
- 25 a page, clamped → `src/domain/players.test.ts` new case "pageOf with size 25: 26 items = 2 pages, page 1 is 26–26" + existing clamp cases
- pager shown, back to page 1 on view change, lookups only for the page → UI check with T2.3's demo kills (queue/network shows only page 1's names until ›)

**Tasks**
- [x] **T3.1** (test first) the size-25 `pageOf` case — files: `src/domain/players.test.ts` — proves: itself
- [ ] **T3.2** Paged table, pager, page reset, lookups over `shown.items` — files: `src/ui/pages/Arena.svelte` — proves: UI check

### F4. Raid plan week picker
**Interfaces**
```ts
// src/domain/raidplan.ts
export const PLAN_WEEKS = 4;                                   // this week + 3, = the Worker's MAX_WEEKS
/** The Monday of a calendar date "YYYY-MM-DD" (the date as shown, no zone). */
export function weekOfDate(date: string): string;
/** A date the picker offers: its week is thisWeek or one of the next PLAN_WEEKS - 1. */
export const isPickable = (date: string, thisWeek: string) => { const w = weekOfDate(date); return w >= thisWeek && w < addWeeks(thisWeek, PLAN_WEEKS); };
/** "this week" / "next week" / "in 2 weeks" … for a week relative to thisWeek. */
export function weekTag(week: string, thisWeek: string): string;
```
```ts
// server/src/validate.ts
export const MAX_WEEKS = 4; // "only this week" entries kept per member: this week and the next 3
```
`RaidPlan.svelte`:
- `offset` replaced by `let week = $state(thisWeek)`; an `$effect` puts it back to `thisWeek` when it falls before it (week rolled over).
  Every text built from `offset` (`:221`, `:272` "Call-ups, next/this week", `:320`, `:335`) uses `weekTag(week, thisWeek)` or the dates.
- Popover trigger = Button with a calendar icon + `weekLabel(week)` + muted `weekTag`; `<Calendar type="single" weekStartsOn={1}
  preventDeselect isDateDisabled={(d) => !isPickable(d.toString(), thisWeek)}>`, picked week's seven days highlighted through the day
  snippet's class; picking a day sets `week = weekOfDate(…)` (an `undefined` value ignored) and closes the popover. Both My hours and
  Everyone read `week`.
- `scope` replaced by `let repeat = $state(true)` (`repeat = !own` on reset); `Switch` "Repeat every week" with `onCheckedChange`
  setting `dirty = true`; hint "On: your usual hours, for every week without hours of its own." / "Off: saved for <dates> only; your
  usual hours stay for the other weeks."; `save` maps `repeat` → today's two `saveAvailability` shapes.
- Guest form: `gScope` replaced by `gRepeat` with the same Switch and wording, on the picked `week`.
**Errors & edge cases:**
- week rolls over while open → back to `thisWeek`.
- Worker still on `MAX_WEEKS` 3 for the minutes between the release and the `server` job → a 4th override drops the oldest; same merge deploys both.
- DST / zones: `weekOfDate` and `isPickable` are civil-date math on "YYYY-MM-DD" strings, no zone.
- clicking the picked day again: `preventDeselect` keeps it.
**Tests** (EARS → test):
- day click → its week → `src/domain/raidplan.test.ts` "weekOfDate: a Monday is itself, a Sunday goes back 6 days, across a month and a year end"
- range disabled outside this week..+3, ends inclusive → `raidplan.test.ts` "isPickable: thisWeek's Monday and the Sunday 3 weeks on are pickable; the Sunday before and the Monday 4 weeks on are not"
- button shows the dates and tag → `raidplan.test.ts` "weekTag: this week / next week / in 2 weeks / in 3 weeks" + UI check
- switch starts off when the week has own hours; Save maps to the right shape; both views follow the week → UI check against the Worker dev server or `npm run tauri dev` on a test static (`web-ui` has no guild: say so if not done)
- Worker keeps 4 → `server/src/validate.test.ts` new case "mergeWeeks keeps the latest 4 of 5 weeks" (5 future weeks: red at 3)

**Tasks**
- [ ] **T4.1** (test first) `PLAN_WEEKS`, `weekOfDate`, `isPickable`, `weekTag` — files: `src/domain/raidplan.ts`, `src/domain/raidplan.test.ts` — proves: those cases
- [ ] **T4.2** (test first) `MAX_WEEKS` 4 — files: `server/src/validate.ts`, `server/src/validate.test.ts` — proves: "mergeWeeks keeps the latest 4 of 5 weeks"
- [ ] **T4.3** `npx shadcn-svelte@1.8.1 add calendar popover` (adds `@internationalized/date`); CLAUDE.md allowed deps + component list — files: `src/lib/components/ui/calendar/*`, `popover/*`, `package.json`, `package-lock.json` — proves: `npm run check`
- [ ] **T4.4** Picker, `week` state, relative texts, "Repeat every week" for you and guests — files: `src/ui/pages/guild/RaidPlan.svelte`, CLAUDE.md (raid plan text) — proves: `npm run check`, UI check

### F5. Redesign PvP Log and Raid plan
**Interfaces** (no new module interfaces)
- PvP Log: page header (title + one-line blurb), two Panels side by side from `xl`: "Arena history" with a ToggleGroup All / Arena /
  Battlefield and the inline expansion with today's full player table; "Kill history" with UnderlineTabs Your kills / Assists / Killed by
  carrying counts, the paged table and pager footer. Kept out: count tiles, size label, details panel (REJECTED_PROPOSALS.md); no "profiles read" status (not planned).
- Raid plan: header with the My hours / Everyone ToggleGroup; left column card (week picker + popover, Repeat switch + hint, Undo / Save,
  the range form under them), right card (grid + legend); `flex-wrap` stacks them on narrow widths; Everyone view and guests unchanged in content.
```ts
// Arena.svelte
let kindFilter = $state<"all" | "Arena" | "Battlefield">("all");
const matches = $derived(kindFilter === "all" ? log.matches : log.matches.filter((m) => matchKind(m) === kindFilter));
```
**Errors & edge cases:** a filter with no matches → a one-line hint in the panel; the Puurfect theme → tokens only, no hex.
**Tests** (EARS → test):
- matches the approved mockups → full-size screenshots in the browser pane (default + Puurfect, narrow + `xl`) next to the canvas
- keeps every function → UI check list: map naming, PlayerCard + "Gear and stats", paging, filter; Raid plan: guests, call-ups, test ping (guild parts need a test static, see F4)
- no legacy classes → `src/ui/design.test.ts` (`npm test`)
- filter chips; inline full player table → UI check with T2.3's demo matches of both kinds
- two-column Raid plan, stacked when narrow → screenshots at narrow and `xl`

**Tasks**
- [ ] **T5.1** PvP Log layout + Arena / Battlefield filter — files: `src/ui/pages/Arena.svelte` — proves: `npm run check`, `npm test`, screenshots
- [ ] **T5.2** Raid plan two-column layout — files: `src/ui/pages/guild/RaidPlan.svelte` — proves: `npm run check`, screenshots

## Risks
- shadcn Calendar's day snippet may not expose a per-day class for the week highlight → highlight the picked day only and show the week's dates on the trigger.
- Raid plan has no demo data outside Tauri → its UI checks need a test static (Worker dev) or `npm run tauri dev`; the build reports it if not done.
- A click while 4 requests are in flight waits for the first to finish (≤ ~1 s) → acceptable.

## Plan changes
- F5 gained (player's picks in the design interview, 2026-12-09): Arena / Battlefield filter chips, the Raid plan two-column layout, the
  inline match expansion with the full player table. Count tiles, size label and the details panel were turned down (REJECTED_PROPOSALS.md).
  The canvas still shows them; the build follows this design, not those parts of the canvas.
- Review fixes: F1's Where is `format.ts` + `Home.svelte` (not `state.svelte.ts` / `App.svelte`); F3's demo data comes from T2.3.

## Open questions
None.

## Build changes
- 2026-12-09, T2.1: urgent URLs are never removed from the set (ADR-1 said "cleared when its request starts", which would lose the
  search's retry); a finished request hands its slot straight to the next waiter, so no waiter re-queues and loses its place.
