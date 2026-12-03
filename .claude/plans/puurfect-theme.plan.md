# Puurfect theme (cats)

Status: designed · Type: feature · Planned: 2026-12-03 · Design: puurfect-theme.design.md

## Problem
The player wants a cat-inspired theme, "Puurfect", for the companion. It has two parts: a visual theme (colours, decorations, a cat mascot) picked in Settings and usable any day of the year, and a Puurfect sound theme of cat sounds the player records.

## Analysis
- **Today:**
  - Palettes are token blocks in `src/app.css:66-85` (`:root[data-season="winter"|"halloween"]`). `src/ui/App.svelte:63-70` sets `data-season` only by date (+ `settings.winterTheme` / `halloween`).
  - The class accent overrides `--primary` over any palette (`App.svelte:73-79`).
  - Winter-only visuals live in `style.css:592-634` (aurora on the sidebar, frost on cards) and `parts/Winter.svelte` (snow, `settings.snow`). The Advent calendar is on Home (`winterActive`).
  - Mascot: `domain/mascot.ts` `sheetFor(job, gender, serverId)` returns null without a class. `ui/parts/Mascot.svelte:20` shows it only once `ui.meter.profile` exists; `parts/Empty.svelte` uses `sheetFor` too. Sheets are drawn by `scripts/mascots.py` (48 px frames, rows = `ANIMS`).
  - Sound themes: `SOUND_THEMES` (`domain/alerts.ts:45`) + `public/sounds/<theme>/<name>.wav|mp3`. `infra/notifier.ts` `playSound` falls back file by file to the default. The Settings picker and the per-channel "custom" pick already exist.
  - Overlay windows load no save file (`main.ts:232` `overlay()`). They get only their opacity, from Rust (`onOpacity`).
- **Gap:** there is no theme the player picks for themselves (only date-driven ones), no cat art, no cat sounds, and no way for overlays to know a theme.
- **Constraints:**
  - Colours only as tokens (`design.test.ts`); no old shared classes.
  - No new dependencies. The art is original, drawn by our scripts (like `mascots.py`).
  - The sounds are the player's own recordings (no licence issue).
  - UI text is in English.
  - Layers: `domain` ← `app` ← `ui` / `infra`.
  - Save-file change = `normalize` in `save-file.ts` with a test.
- **Decisions:**
  - Activation: a Settings pick (Display), always on, not by date.
  - Graphics: the cat palette + decorations + a cat mascot. No ambient effect.
  - Palette: "Calico night": warm dark brown, caramel/orange primary, cream text, pink-nose accent.
  - Versus seasons: Puurfect wins the colours. The Advent calendar still works; the Winter/Halloween palettes, the winter aurora/frost and the snow (with the New Year fireworks, the same switch) do not apply while Puurfect is on (the player's wish, 2026-12-03, during the build).
  - Decorations: paw prints on the sidebar, cat ears on Panel cards / the active nav item. No yarn progress bar, no paw cursor.
  - Mascot: one calico cat replaces the class mascot, with Daeva wings by faction (white Elyos / black Asmodian; white when unknown). Shown always, even out of game (still behind `settings.mascot`). It does every `ANIMS` animation.
  - Class accent: ignored while Puurfect is on.
  - Overlays: they use the Puurfect palette too (colours only, no ears or paw prints).
  - Sounds: separate from the visual theme. They ship with whatever recordings exist; each missing file plays its default sound.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. App theme setting** (S): `settings.appTheme: "default" | "puurfect"`, a choice in Settings › Display.
  - Acceptance (EARS):
    - THE save file SHALL default `appTheme` to `"default"`, and `normalize` SHALL turn any unknown or missing value into `"default"`.
    - WHEN the player picks Puurfect in Settings › Display THE app SHALL save it and apply the theme without a restart.
  - Where: `domain/types.ts` (Settings), `domain/save-file.ts` (default + normalize), `ui/pages/Settings.svelte` (Display tab, ToggleGroup or NativeSelect).
  - Tests: `save-file.test.ts`: an old save without the field gets "default", and a junk value becomes "default".
  - Depends on: none

- [ ] **F2. Calico night palette** (S): a token block for Puurfect, set on `<html>` by the main window.
  - Acceptance (EARS):
    - WHILE `appTheme` is "puurfect" THE main window SHALL use the Puurfect tokens (background, card, sidebar, border, foreground, muted, primary / primary-fill, ring, gold/star accent pink-nose) and SHALL NOT set `data-season`.
    - WHILE `appTheme` is "puurfect" THE class accent SHALL NOT override `--primary`.
    - WHILE `appTheme` is "puurfect" in Winter THE Advent calendar SHALL still work, and THE snow (and New Year fireworks) SHALL NOT show.
    - THE primary fill SHALL carry a white label at ≥ 4.5:1 contrast, and the muted text on the background SHALL be ≥ 4.5:1.
  - Where: `src/app.css` (a new `:root[data-theme="puurfect"]` block), `ui/App.svelte` (the season / accent derivations).
  - Tests: `design.test.ts` still passes (raw colours only in token blocks); UI check in the browser pane (`web-ui`), screenshots of Home, DPS and Settings in Default vs Puurfect, and in Puurfect with `?season=winter` (snow shown, colours Puurfect).
  - Depends on: F1

- [ ] **F3. Palette on the overlays** (S): overlay windows follow the chosen theme, live.
  - Acceptance (EARS):
    - WHEN an overlay window opens while Puurfect is on THE overlay SHALL use the Puurfect tokens.
    - WHEN the player changes the theme THE open overlays SHALL switch without being reopened.
    - THE overlays SHALL get no cat ears or paw prints.
  - Where: `main.ts` `overlay()` + the main window passing the theme (mechanism decided in design: e.g. a shared localStorage key + the `storage` event, or an event like `onOpacity`).
  - Tests: `npm run tauri dev`: switch the theme with the DPS overlay and cube popup open (the browser preview can't open overlay windows).
  - Depends on: F2

- [ ] **F4. Decorations** (M): paw prints on the sidebar, cat ears on Panel cards and the active nav item; original CSS/SVG.
  - Acceptance (EARS):
    - WHILE `appTheme` is "puurfect" THE sidebar SHALL show a faint paw-print pattern behind its links, and titled Panel cards SHALL show the player's two pink ears on their top corners; the menu SHALL show none (changed during the build, 2026-12-03).
    - THE decorations SHALL not take the pointer, cover text, or change layout (no shift in card size or position).
    - WHILE `appTheme` is "default" THE app SHALL look exactly as today.
  - Where: `src/app.css` `@layer components` (or the Panel component / the sidebar markup in `App.svelte`), inline SVG data URLs using token colours.
  - Tests: UI check in the browser pane: full-size screenshots of the sidebar (wide and the 52 px icon rail) and a page of Panels; `npm run check`.
  - Depends on: F2

- [ ] **F5. Cat mascot** (L): a calico pixel cat with Daeva wings, two sheets (Elyos / Asmodian), replacing the class mascot while Puurfect is on.
  - Acceptance (EARS):
    - THE script SHALL draw `public/mascots/cat-elyos.png` and `cat-asmo.png` with every `ANIMS` row (idle, walk, shout, happy, celebrate, sad, held, thrown, dizzy, land, rift, fight), 48 px frames, facing right.
    - WHILE `appTheme` is "puurfect" and `settings.mascot` is on THE mascot SHALL be the cat, also when no game profile is known (wings white), and Asmodian wings when the profile's server is Asmodian.
    - WHILE `appTheme` is "puurfect" THE empty states that show the mascot (`Empty.svelte`) SHALL show the cat.
    - WHILE `appTheme` is "default" THE mascot SHALL behave as today (class sheet, only with a profile).
  - Where: `scripts/mascots.py` (a cat body; reuse its frame/anim pipeline and wing drawing), `domain/mascot.ts` (`sheetFor` gets the theme), `ui/parts/Mascot.svelte`, `ui/parts/Empty.svelte`.
  - Tests: `mascot.test.ts`: `sheetFor` with Puurfect returns `cat-elyos` with no class / unknown server, and `cat-asmo` for an Asmodian server; class sheets unchanged for Default. UI check: the cat walks, is dragged, thrown and shaken in the browser pane (it shows without a profile).
  - Depends on: F1

- [ ] **F6. Puurfect sound theme** (S): `{ id: "puurfect", name: "Puurfect" }` in `SOUND_THEMES`, files in `public/sounds/puurfect/`. Added once the player hands over the first recordings.
  - Acceptance (EARS):
    - WHEN the player picks Puurfect in Settings › Notifications › Sounds (or per channel under "custom") THE alerts SHALL play `public/sounds/puurfect/<name>.wav|mp3`.
    - IF a channel has no Puurfect file THEN THE app SHALL play that channel's default sound (existing `playSound` fallback).
    - THE visual theme and the sound theme SHALL stay separate choices.
  - Where: `domain/alerts.ts` (one entry), `public/sounds/puurfect/` (the player's files, trimmed and normalized in loudness), `NOTICE.md` (credit the player's recordings if they want).
  - Recording checklist for the player (suggested, any subset): `default` meow · `check` short "mrrp" · `auto` purr-chirp · `reset` long meow · `news` soft meow · `guild` double meow · `cloud` meow · `event` meow · `boss` angry yowl · `cube` curious trill · `cube-lost` hiss · `rift` / `invasion` / `shugo` (events) optional · `gartua` optional.
  - Tests: `alerts.test.ts`: `isTheme("puurfect")` is true, and `themeFor` returns it for the preset and in "custom". UI check: Settings › Sounds lists Puurfect; the test button on a channel with and without a file (console/no error, fallback plays).
  - Depends on: none (needs the player's recordings)

## Deferred
Not in this round.

- **D1. Ambient cat effect** (a cat crossing the bottom of the window, or paw prints following the cursor): offered, not picked · Why later: the mascot already moves around; first see how it feels · Revisit when: the player asks for more life on screen.
- **D2. Fur colour picker** (black / ginger / white / grey cat): a palette swap in the same script · Why later: one calico first · Revisit when: the player wants variety.
- **D3. Yarn-ball progress bars, paw cursor**: not picked this round · Revisit when: the player asks for more decorations.
- **D4. More picked app themes**: F1's setting makes room for them · Revisit when: the player wants another one.

## Open questions
- The recordings: which channels the player will record, and in which format (`.wav` preferred, `.mp3` works). F6 waits for at least one file.
- The exact Calico night hex values are set in design and checked for contrast; the player approves the screenshots.

## Verification (end to end)
- `npm test`, `npx tsc --noEmit`, `npm run check`, plus `python3 scripts/mascots.py` to redraw the sheets.
- Browser pane `web-ui`: Settings › Display → Puurfect. Full-size screenshots of Home, DPS (demo fight), Settings, the sidebar wide and narrow, the cat mascot without a profile, and `?season=winter&day=12` (snow + Advent, Puurfect colours). Switch back to Default: everything looks as before.
- `npm run tauri dev`: the overlays switch palette live; the Puurfect sounds play, with the fallback.
