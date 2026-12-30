# Daevanion glyph images missing

Status: built · Type: bug · Planned: 2026-12-30

## Problem
In the desktop app every glyph of the Daevanion optimizer shows a broken image (the player, 2026-12-30, after the no-character build).

## Analysis
- **Today:** `DaevanionGrid.svelte` draws `BoardNode.icon` = the detail endpoint's `icon` field
  (`…/static-aion2-gamedata/resources/UT_FWindow_Daevanion_Node_<Grade>_Sprite.png`, also in `daevanion-boards.json`).
- **Root cause:** those files don't exist: the official site can't load them either (checked in the player's browser pane, 2026-12-30). The site draws a glyph
  with CSS backgrounds `…/static-aion2/characters/img/daevanion/board_icon_<common|rare|legend|unique>[_open].png` (140 px) and the start
  `board_icon_start_<class>.png`, where Spiritmaster = `elementalist`, Brawler = `fighter`, the others their name lowercased (all 9 load; checked the same day).
  The headless browser checks had no network, so the broken image was never seen.
- **Constraints:** NCSOFT's CDN images, loaded like the item and skill icons (not bundled).
- **Decisions:** the player's request to test the companion and fix what doesn't work.

## Features to implement
- [x] **F1. Glyph images as the site draws them** (S)
  - Acceptance (EARS):
    - THE grid SHALL show each glyph with `board_icon_<grade>.png`, owned ones `_open`, the start `board_icon_start_<class>.png`
    - IF the class has no known start image THEN THE start SHALL show the ★ as before
  - Where: `src/domain/daevanion.ts` `glyphIcon`, `ui/parts/DaevanionGrid.svelte` (`className` prop), `ui/pages/Daevanion.svelte`
  - Tests: `daevanion.test.ts` "glyphIcon: grades, owned, start per class"
  - Depends on: none

## Deferred
None.

## Open questions
None.
