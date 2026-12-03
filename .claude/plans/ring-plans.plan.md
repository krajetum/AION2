# Skill levels past 20 are never wasted; rings judged on their BiS skills

Status: designed · Design: ring-plans.design.md · Type: bug · Planned: 2026-12-03

## Problem
Players › Upgrades put Randronirk's two Templar rings "Up next" (reroll Pummel / Judgment) though both are very good (kisk.app: "Already S+")
and the earrings are clearly worse. The player: a perfect ring = the 3 BiS ring skills + Might + Attack; levels past 20 still scale and
leave room for other changes, so they are never wrong.

## Analysis
- **Today:** `src/domain/upgrades.ts:27-36` (rings, `ranks.json` `skillRank.Ring` "A"): any learned active "helps" only while
  `level − this ring's +1 < SKILL_TARGET` (20); `planPiece(…, keepOwnSkills = !actives)` rerolls the others. `src/domain/arcana.ts:74-97`:
  `covered` (an active at 20 without this arcana is not wanted on it) and `wasted` "over" (levels past 20).
- **Gap / root cause:** (1) the level-20 rule is wrong (the player: past 20 still scales); (2) it double-counts: each piece reads totals that
  include the others, so both rings with Pummel 21 mark it wasted; (3) "any active under 20 = A" gives a ring ~8 wanted skills (17-18% a try).
  Measured with the app's code (2026-12-03, fixtures like Randronirk's): rings next 14.1 / 13.5, earring 10.8 → rings first. With BiS-only
  skills and no level check: earring 10.8, rings 2.8 (HP only, 4% a try) and 0 (score 95, nothing to do).
- **Constraints:** domain pure; no new dependency; "How it's scored" and CLAUDE.md must say the new rules.
- **Decisions:**
  - Rings: skill lines worth A = the class's BiS ring skills (`bisLines(…, "Ring")`, kisk's lists, the player's edits), at any level; Might S, Precision B, Attack B as the static's table; other actives on a ring kept at `KEEP` (a held line can't be drawn, so it shrinks the pool), not aimed at; HP and unranked lines rerolled. No special "ideal" rule: the normal score orders the queue.
  - Arcana: no "covered" (at 20 elsewhere) and no "wasted past 20"; only extra levels on skills not in the list are wasted.
  - BiS lists unchanged (kisk's; Templar ring: Vicious Strike, Judgment, Pummel).

## Features to implement
- [x] **F1. Rings on BiS skills, no level check** (S)
  - Acceptance (EARS):
    - WHEN a ring is planned THE plan SHALL value its class's BiS ring skills at A whatever their level, and SHALL NOT reroll them.
    - IF a ring holds an active skill not in the BiS ring list THEN THE plan SHALL keep it (worth `KEEP`) and not aim at it.
    - WHEN a ring holds HP or another unranked stat THE plan SHALL reroll it.
    - THE queue SHALL put a piece with weak lines and good odds (the earrings) before rings with 2 BiS skills, Might and Attack.
  - Where: `src/domain/upgrades.ts`, `src/assets/ranks.json` (note)
  - Tests: `src/domain/upgrades.test.ts` "rings: BiS skills at any level…" and "Randronirk 2026-12-03: earrings before the rings".
- [x] **F2. Arcana: no level past 20 wasted** (S)
  - Acceptance (EARS):
    - THE arcana plan SHALL want every skill of the list whatever its level, and SHALL count as wasted only extra levels on skills not in the list.
  - Where: `src/domain/arcana.ts`, `src/ui/parts/UpgradeCards.svelte`, `src/ui/parts/sheet.svelte.ts` (unchanged API)
  - Tests: `src/domain/arcana.test.ts` "levels past 20 are never wasted".
- [x] **F3. Texts** (S) — "How it's scored", the cards' footer and CLAUDE.md say the new rules.
  - Tests: svelte-check; UI check in the browser pane when available.

## Deferred
- **D1. Punishment / a 4th main skill per class** — the player said classes usually have 4 · Revisit when: kisk's lists change or the player edits the BiS card.

## Open questions
None.
