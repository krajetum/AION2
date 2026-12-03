# Puurfect theme (cats): design

Status: built · Plan: puurfect-theme.plan.md · Designed: 2026-12-03

## Overview
A new setting, `settings.appTheme` ("default" | "puurfect"), picked in Settings › Display › Themes. While it is "puurfect":
- The main window sets `data-theme="puurfect"` on `<html>`; a token block in `app.css` recolours everything.
- No `data-season` is set and the class accent is ignored.
- The main window mirrors the choice into a shared localStorage key. Overlay windows read it at mount and follow its `storage` event.
- Paw prints (on the sidebar) and cat ears (on Panels and the active nav item) are CSS masks filled with token colours.
- The mascot becomes a calico cat drawn by a new `scripts/mascot-cat.py` (two sheets, Elyos / Asmodian wings), shown even out of game.

Sounds: one `SOUND_THEMES` entry plus the player's recordings, using the existing per-file fallback.

```mermaid
flowchart LR
  S[Settings › Display › Themes] -->|act: settings.appTheme| D[(ui.data / save file)]
  D --> A[App.svelte $effect]
  A -->|data-theme / no data-season / no accent| H[main window html]
  A -->|localStorage aion2-theme| L[(shared localStorage)]
  L -->|read at mount + storage event| O[overlay windows html data-theme]
  D --> M[Mascot.svelte / Empty.svelte] -->|catSheet serverId| P[/public/mascots/cat-*.png/]
```

## Decisions
### ADR-1. How overlays learn the theme
- Options: shared localStorage key + `storage` event · a Tauri event emitted by the main window plus a Rust command for the initial value (like `onOpacity`) · overlays load the save file.
- Chosen: localStorage. Every window shares one origin and one WebView2 profile, so a write in the main window fires `storage` in the others. It needs no Rust, no new command, and survives overlay reloads.
- Consequences: depends on WebView2 delivering `storage` across windows. Checked in `npm run tauri dev` (T3.2). If it fails, fall back to a Tauri `emit("app-theme")` from the main window and `listen` in `overlay()` (both already allowed APIs).

### ADR-2. Where the cat is drawn
- Options: a new `scripts/mascot-cat.py` · a "cat" branch inside `scripts/mascots.py`.
- Chosen: a separate script, like `mascot-extras.py`. `mascots.py`'s `frame()` is a humanoid body (arms, weapons, hair); a four-legged cat shares only the canvas helpers and the wing polygon, which are copied (≈30 lines).
- Consequences: two scripts to keep in sync with `ANIMS` (row order and frame counts); no test reads a sheet today (`mascot.test.ts` only checks `SHEET_COLS`/`SHEET_ROWS`): T5.2 adds the first PNG-size check (IHDR bytes 16-23) for the cat sheets, and `mascot.ts:10`'s comment names both scripts.

### ADR-3. Cat ears versus the Card's `overflow-hidden`
- Options: let titled Panels overflow while Puurfect is on (ears above the top edge) · ears drawn inside the card's top corners · a wrapper element around the Card.
- Chosen: `Panel.svelte` marks its Card with `data-panel`. Under Puurfect, `[data-panel]` gets `overflow: visible` (in `@layer utilities`, so it beats the `overflow-hidden` utility) and `position: relative`, and its `::before` draws two ears above the top edge. The override is unlayered (like the token blocks), so it beats the `overflow-hidden` utility without an `@layer utilities` block.
- Consequences: a Panel whose content relied on the clip (rounded corners on a full-bleed child, a wide table) could spill. The UI check covers Home, DPS, DPS Log, Players and Settings. If one spills, that Panel keeps the clip (`data-panel` left off it) and loses its ears.

### ADR-4. Cat sheet selection
- Options: `catSheet(serverId?)` as its own function · a theme parameter on `sheetFor`.
- Chosen: `catSheet`. The cat needs no class or gender, and the existing `sheetFor` callers and tests stay unchanged.

## Data model
- `Settings.appTheme: AppTheme` (`"default" | "puurfect"`): the picked app theme · migration: `normalize` sets `rs.appTheme === "puurfect" ? "puurfect" : "default"` (missing or junk → "default"); `defaultData` sets "default". Exported with the save file like every setting.
- localStorage `aion2-theme` (`"default" | "puurfect"`): a mirror only, written by the main window and read by overlays; never the source of truth.
- No `fights.json`, IndexedDB, Worker or D1 changes.

## Features

### F1. App theme setting
**Interfaces**
```ts
// domain/types.ts
export type AppTheme = "default" | "puurfect";
interface Settings { /* … */ appTheme: AppTheme; } // the app's look, picked in Settings › Display › Themes
// domain/save-file.ts: defaultData().settings.appTheme = "default"; normalize: appTheme: rs.appTheme === "puurfect" ? "puurfect" : "default"
```
UI: in Settings `sub === "themes"`, the Themes Panel's first row: `<label class={ROW}><span>App theme</span><NativeSelect value={s.appTheme} …>` with Default / Puurfect options, changed through `act(() => { s.appTheme = … })`. The hint gets one sentence: Puurfect replaces the seasonal colours and the class accent (snow and the Advent calendar stay).

**Errors & edge cases:**
- An old save has no field → "default".
- An imported save has a junk value → "default".
- Halloween/Winter toggles stay usable; they apply again once the theme is back to Default.

**Tests** (EARS → test):
- THE save file SHALL default `appTheme` to "default", and normalize unknown values → `src/domain/save-file.test.ts` "appTheme: old saves and junk values become default, puurfect is kept"
- WHEN the player picks Puurfect THE app SHALL save and apply it without a restart → UI check (`web-ui`): pick it, the palette changes at once; reload, it is still Puurfect.

**Tasks**
- [x] **T1.1** Test, then add `AppTheme` / `Settings.appTheme`, default + normalize — files: `domain/types.ts`, `domain/save-file.ts`, `domain/save-file.test.ts` — proves: the save-file test above.
- [x] **T1.2** "App theme" select in Settings › Display › Themes + hint sentence — files: `ui/pages/Settings.svelte` — proves: `npm run check`, UI check.

### F2. Calico night palette
**Interfaces**
```css
/* app.css, after the season blocks (same specificity, later wins; season isn't set anyway) */
:root[data-theme="puurfect"] {
  --background: #17110d; --card: #211812; --popover: #241a14; --sidebar: #1b140f;
  --secondary: #2c2119; --muted: #281e17; --accent: #33271e; --sidebar-accent: #2c2119;
  --border: #352a21; --input: #4a3a2d; --sidebar-border: #2c2119;
  --foreground: #f6ece0; --card-foreground: #f6ece0; --popover-foreground: #f6ece0; --sidebar-foreground: #e3d6c6;
  --secondary-foreground: #f6ece0; --accent-foreground: #f6ece0; --sidebar-accent-foreground: #f6ece0;
  --muted-foreground: #cbb9a6; --faint-foreground: #ac9985;
  --primary: #f0a35e; --primary-fill: #a65a1c; --ring: #f0a35e; --sidebar-primary: #f0a35e; --sidebar-ring: #f0a35e;
  --primary-foreground: #17110d; --sidebar-primary-foreground: #17110d; /* dark label on caramel: buttons, switches, checkboxes, the logo */
  --primary-ink: #fff; /* the badge's label on --primary-fill (style.css aliases it to --primary-foreground) */
  --star: #ff9fb5; /* pink nose: BiS and gear stars; --gold stays Kina gold */
}
```
```ts
// App.svelte
const puurfect = $derived(s.appTheme === "puurfect");
const season = $derived(puurfect ? "" : winter ? "winter" : …);           // existing line, Puurfect first
$effect(() => { if (puurfect) html.dataset.theme = "puurfect"; else delete html.dataset.theme; localStorage.setItem("aion2-theme", s.appTheme); });
const accent = $derived(s.classAccent && !puurfect ? classColor(…) : ""); // existing line
```
`--star` / `--primary-ink` live in `style.css`'s `:root` (the `legacy` layer); the unlayered block in `app.css` wins (checked in review). `localStorage` access is wrapped in try/catch like `WIDE_KEY`; `html` = `document.documentElement`.

**Errors & edge cases:**
- Winter season + Puurfect: Home's Advent calendar keeps its own `winterActive` check. `data-season` is skipped, so the aurora and frost (`style.css` `[data-season="winter"]`) are off, and `Winter.svelte` (snow + New Year fireworks) is not mounted (`winter && s.snow && !puurfect`); the Settings snow switch is disabled while Puurfect is on.
- Class accent on + Puurfect: the inline `--primary` properties are removed (the existing effect's `removeProperty` branch).
- Reduced motion: no animations are added.

**Tests** (EARS → test):
- WHILE puurfect THE main window SHALL use the tokens and not set `data-season` → UI check: `document.documentElement.dataset` = `{theme: "puurfect"}` with `?season=winter&day=12` (javascript_tool), snow canvas present, Advent on Home.
- WHILE puurfect THE class accent SHALL NOT override `--primary` → UI check: class accent on; computed `--primary` = `#f0a35e`.
- Contrast ≥ 4.5:1 → checked at design time (white/fill 5.12, muted/bg 9.83, muted/card 9.16, faint/card 6.35) plus `--primary-foreground` on `--primary` (dark brown on caramel ≈ 9:1; white would be 2.1:1), re-checked from computed values in T2.1; `design.test.ts` passes (raw colours only in token blocks).

**Tasks**
- [x] **T2.1** Token block in `app.css` + `App.svelte` derivations (theme attribute, season skip, accent skip, localStorage mirror) — files: `src/app.css`, `src/ui/App.svelte` — proves: `npm test` (design.test), UI check with screenshots of Home, DPS and Settings (Default vs Puurfect, and Puurfect in `?season=winter&day=12`).

### F3. Palette on the overlays
**Interfaces**
```ts
// main.ts, in overlay()
const html = document.documentElement;
const applyTheme = () => { let t = null; try { t = localStorage.getItem("aion2-theme"); } catch {} if (t === "puurfect") html.dataset.theme = t; else delete html.dataset.theme; };
applyTheme(); addEventListener("storage", (e) => { if (e.key === "aion2-theme") applyTheme(); });
```
Overlays already use the legacy aliases (`--ground`, `--surface`, `--gold`), which resolve to the new tokens, so they recolour with no other change. Ears and paw prints target `[data-panel]` and `.side`, which overlays don't render.

**Errors & edge cases:**
- localStorage unavailable or empty (first run before the main window wrote it) → Default look until the main window writes.
- The "Edit overlays" panel (`#hud`) is left as it is (it's a settings card, not an overlay).

**Tests** (EARS → test):
- WHEN an overlay opens while Puurfect is on THE overlay SHALL use the tokens / switch live → `npm run tauri dev`: DPS overlay + events overlay open, switch the theme twice in Settings, both follow without reopening.
- THE overlays SHALL get no ears or paw prints → same check, visual.

**Tasks**
- [x] **T3.1** `applyTheme` + `storage` listener in `overlay()` — files: `src/main.ts` — proves: `npx tsc --noEmit`.
- [ ] **T3.2** Live check in the desktop app (ADR-1's fallback if `storage` doesn't cross windows) — files: none or `src/main.ts` — proves: the tauri dev check above.

### F4. Decorations
**Interfaces**
```svelte
<!-- Panel.svelte -->
<Card.Root data-panel class={cn("mb-3 gap-3 scroll-mt-16", cls)} {id}>
```
```css
/* app.css @layer components: Puurfect decorations. Shapes = SVG data URLs used as masks (fill='black', no colour), painted with a token. */
:root[data-theme="puurfect"] .side { isolation: isolate; } /* keeps its position: sticky (app.css:151) */
:root[data-theme="puurfect"] .side::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background: var(--primary); opacity: .06; /* covers the sidebar's first screen; it scrolls its own content */ mask: url("data:image/svg+xml,…paw…") 0 0 / 56px 64px repeat; }
:root[data-theme="puurfect"] .side .tab[aria-current="page"], :root[data-theme="puurfect"] [data-panel] { position: relative; }
:root[data-theme="puurfect"] [data-panel]::before, :root[data-theme="puurfect"] .side .tab[aria-current="page"]::before {
  content: ""; position: absolute; top: -7px; left: 14px; width: 30px; height: 8px; pointer-events: none;
  background: var(--border); mask: url("data:image/svg+xml,…two ears…") no-repeat center / contain; }
/* unlayered (outside @layer), so it beats the overflow-hidden utility */
:root[data-theme="puurfect"] [data-panel] { overflow: visible; }
```
The ears on the active nav item use `--primary` (they sit on the sidebar). Ears on Panels use `--border`. Scoped to `.side .tab` so the Static page's own section menu (`Guild.svelte:103`, also `.tab[aria-current]`) gets none. With a 1 px gap between tabs, the active item's ears may overlap the tab above: tune `top` in the UI check. SVG data URLs hold no `#` (masks need no fill colour). Exact sizes are tuned in the UI check.

**Errors & edge cases:**
- Narrow window (52 px icon rail): paw pattern still tiles; ears on the active icon are centred (`left: 50%; translate`).
- A Panel that needs its clip (ADR-3) → drop `data-panel` from that one.
- Default theme → every selector is scoped under `[data-theme="puurfect"]`, so nothing changes.

**Tests** (EARS → test):
- WHILE puurfect THE sidebar SHALL show paw prints, and Panels + the active nav item ears → UI check: full-size screenshots of the sidebar (wide, ≤ 760 px) and Home / DPS Log / Settings.
- THE decorations SHALL NOT take the pointer, cover text or change layout → UI check: `getBoundingClientRect` of a Panel identical in Default and Puurfect (javascript_tool); clicks on the sidebar links still work.
- WHILE default THE app SHALL look as today → `design.test.ts` passes; Default screenshots match the current look.

**Tasks**
- [x] **T4.1** `data-panel` on Panel's Card + paw-print and ear CSS — files: `src/lib/components/app/Panel.svelte`, `src/app.css` — proves: `npm test`, `npm run check`, UI check above.

### F5. Cat mascot
**Interfaces**
```ts
// domain/mascot.ts
/** The Puurfect theme's cat: black wings on an Asmodian server, white otherwise (none known too). */
export const catSheet = (serverId = 0): string => (faction(serverId) === "Asmodian" ? "cat-asmo" : "cat-elyos");
// Mascot.svelte
const sheet = $derived(!s.mascot ? null : s.appTheme === "puurfect" ? catSheet(profile?.serverId) : profile ? sheetFor(profile.job, s.mascotGender, profile.serverId) : null);
// Empty.svelte
const sheet = $derived(ui.data.settings.appTheme === "puurfect" ? catSheet(p?.serverId) : (p && sheetFor(…)) || "gladiator-m-elyos");
```
```text
scripts/mascot-cat.py               # both sheets into public/mascots/
scripts/mascot-cat.py OUT elyos|asmo [--preview]
```
The cat is a round calico chibi on all fours: cream body with orange and black patches, pink nose, whiskers, a curly tail, and small Daeva wings (white Elyos / black Asmodian, the same colours as `mascots.py`). Each row matches `ANIMS` (rows and frame counts):

| Row | Frames | What the cat does |
|---|---|---|
| idle | 4 | sitting, tail swish, blink |
| walk | 6 | four-legged gait |
| shout | 4 | up on its hind legs, mouth open, sound lines |
| happy | 6 | hops |
| celebrate | 6 | hind legs, paws up, confetti |
| sad | 4 | ears down, tear |
| held | 4 | scruffed, legs dangling |
| thrown | 4 | curled-ball spin |
| dizzy | 4 | stars |
| land | 3 | squash on all fours |
| rift | 4 | claws clinging to a rock, sideways |
| fight | 6 | paw swipe with a slash and sparks |

The settings "Gender" select is `disabled={!s.mascot || s.appTheme === "puurfect"}`, and the mascot hint (`Settings.svelte:184`) gets a sentence for the cat (it shows out of game too).

**Errors & edge cases:**
- Out of game (no profile) → the cat with white wings.
- `settings.mascot` off → no cat, and no mascot in empty states (existing rule).
- Theme switched back → the class mascot with the existing rules; `Mascot.svelte`'s effect re-runs on `sheet` change (it drops in again, as for a class change).
- An unknown faction → white wings.

**Tests** (EARS → test):
- THE script SHALL draw both sheets with every `ANIMS` row → `src/domain/mascot.test.ts` "the cat sheets exist with the ANIMS size" (read the PNG width/height from its header: `SHEET_COLS * FRAME` × `SHEET_ROWS * FRAME`, as for the class sheets if such a check exists; otherwise this one adds it for the cat only).
- WHILE puurfect THE mascot SHALL be the cat without a profile, Asmodian wings on an Asmodian server → `mascot.test.ts` "catSheet: white wings without a server, black on an Asmodian one" (`catSheet()`, `catSheet(1301)` → elyos, `catSheet(2313)` → asmo) + UI check: cat walks in `web-ui` with no profile; drag, throw, shake.
- WHILE puurfect THE empty states SHALL show the cat → UI check on an empty page (e.g. DPS Log with no fights).
- WHILE default THE mascot SHALL behave as today → existing `sheetFor` tests unchanged.

**Tasks**
- [x] **T5.1** Test, then `catSheet` — files: `domain/mascot.ts`, `domain/mascot.test.ts` — proves: "catSheet…" test.
- [x] **T5.2** `domain/mascot.ts` `CAT` / `catCell`: each ANIMS animation as cells of Aichan_owo's unmodified "Little Black Cat" sheet (`public/mascots/little-black-cat.png`, 32 px cells, shown at 3x = `SIZE`) — files: `domain/mascot.ts`, `mascot.test.ts` — proves: "every animation has ANIMS' frames, each a cell the pack's sheet has".
- [x] **T5.3** `Mascot.svelte`, `Empty.svelte` pick the cat; Settings Gender disabled + mascot hint rewritten — files: `ui/parts/Mascot.svelte`, `ui/parts/Empty.svelte`, `ui/pages/Settings.svelte` — proves: `npm run check`, UI check.
- [x] **T5.4** CLAUDE.md: `appTheme`, `data-theme`, `aion2-theme`, `CAT` / `catCell`, the Credits page and the Patreon button in the Layout notes — files: `CLAUDE.md` — proves: review.

### F6. Puurfect sound theme
**Interfaces**
```ts
// domain/alerts.ts
export const SOUND_THEMES = [/* … */ { id: "pingy", name: "Pingy" }, { id: "puurfect", name: "Puurfect" }] as const;
```
Files: `public/sounds/puurfect/<name>.wav|mp3`, names from the plan's recording checklist. Before adding them: trim silence and normalize loudness to the other themes' level. `playSound` and `normalize` (`isTheme`) need no change.

**Errors & edge cases:**
- A channel without a recording → its default file (existing fallback).
- An `.mp3` only → found after the `.wav` attempt (existing).

**Tests** (EARS → test):
- WHEN Puurfect is picked THE alerts SHALL play its files; per channel under custom → `src/domain/alerts.test.ts` "puurfect is a sound theme for the preset and per channel" (`isTheme`, `themeFor`).
- IF no file THEN default → UI check: Settings › Sounds, test a channel with and one without a recording (no console error, a sound plays).
- Separate from the visual theme → no code links them (review).

**Tasks**
- [ ] **T6.1** (when the player hands over recordings) Test, then the entry + the files — files: `domain/alerts.ts`, `domain/alerts.test.ts`, `public/sounds/puurfect/*` — proves: the alerts test + UI check.

## Risks
- WebView2 doesn't deliver `storage` across windows → ADR-1's fallback: a Tauri event (T3.2).
- `overflow: visible` on Panels spills content → per-Panel opt-out (ADR-3); UI check on the main pages.
- A four-legged cat at 48 px reads poorly → the player reviews the `--preview` GIF before T5.3; adjust in the script.

## Plan changes
See Build changes.

## Build changes
- 2026-12-03 · T2.1 · No snow (nor New Year fireworks, same component and switch) while Puurfect is on; the Settings snow switch disabled; hint says so · the player's request during the build ("remove the snow when there is the new theme").
- 2026-12-03 · T4.1 · Ears only on titled Panels (`data-panel` when `title` or `head`, as the plan says), painted `--input` 36×10 px at top -9 px (`--border` was invisible on the background); every decoration rule unlayered in one block (simpler than splitting `@layer components` / unlayered) · UI check.
- 2026-12-03 · T4.1 · Cat ears = original 14×20 pixel ears in the style of a picture the player showed (white rim, pink inside; `src/assets/puurfect/ear-left.png`, `ear-right.png` = its mirror), on the two top corners of titled Panels (6 px in, 9 px above the edge: they stay in the 10-12 px gap between cards); none on the sidebar menu · the player's request after seeing the first ears; the picture itself was from the web with no licence, so not used.
- 2026-12-03 · T5.2 · The drawn cat was rejected ("ugly"); the player will provide a cat sprite later. T5.2-T5.3 wait for it; `catSheet` (T5.1) stays. The rejected script is kept outside the repo, in the session notes folder.
- 2026-12-03 · T4.1 · No cat ears at all: the player asked to remove them from the cards. F4 = the paw prints only; `data-panel` and the ear images removed · the player's request.
- 2026-12-03 · T5.2 · The mascot = the player's black cat sprite sheet (`scripts/cat-source.png`, 32 px cells, 24 rows; snapped back to its grid from the player's picture) laid into the ANIMS rows by `scripts/mascot-cat.py`, with mascots.py's wing (smaller, behind the body), a light rim and our effects; replaces the drawn calico (rejected) · the player's sprite. Its source and licence: asked.
- 2026-12-03 · T5.3 · Under Puurfect the mascot gets no winter look or winter rows (`winter` false in `Mascot.svelte`: no cocoa, skates or snowballs): the cat's sheet has only the 12 ANIMS rows · a hidden case the design left open.

## Open questions
- Which recordings the player provides (T6.1 waits for at least one file).
- 2026-12-03 · T5.2 · The edited cat sheets (wings, outline, re-laid rows) are dropped: Aichan_owo's licence forbids editing or redistributing the files. The app reads the pack's sheet unchanged (`CAT` / `catCell` map ANIMS to its cells, scaled on screen only, a 90° turn per frame for `thrown`), no wings · the player's choice ("Unmodified original file"). `scripts/mascot-cat.py` and the `catSheet` faction pick are gone; the PNG is committed once the player gives the downloaded file.
- 2026-12-03 · Credits · A Credits page (tab `credits`, sidebar footer: the cat with "Aichan_owo - itch.io", the code / data / art NOTICE.md lists, a Patreon section) and a Patreon button left of the top bar's search (`config.ts` `PATREON_URL`) · the player's request during the build. NOTICE.md lists the cat outside the GPL.
- 2026-12-03 · T5.2 · The player's downloaded sheet (462 x 766) has 33 x 32 px cells, not the 32 px grid of the stand-in: `CAT` w / h / width / height, `catPos` with a per-row `dy` (the art's rows drift up to 2 px); the cat shown at 4x (128 px box, the player's "scale a little more"). The PNG is committed byte for byte (`little-black-cat.png`) on the player's go.
