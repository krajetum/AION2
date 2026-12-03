# Skill levels past 20 never wasted; rings on BiS skills: design

Status: built · Plan: ring-plans.plan.md · Designed: 2026-12-03

## Overview
Remove the level-20 rule everywhere it judges pieces. Rings take the class's BiS ring skills (`bisLines(…, "Ring")`) at the ring's
skill rank (A) at any level, the path `buildUpgrades` already had for a profile without actives; other actives on a ring stay at `KEEP`
(`planPiece` `keepOwnSkills` default true). Arcana lose `covered` and "wasted past 20"; only extra levels on skills not in the list are
wasted. No new rule for "ideal": the normal score orders the queue.

## Decisions
### ADR-1. Drop the level check instead of counting the surplus once
- Options: count levels past 20 once across pieces · drop the check
- Chosen: drop it — the player: past 20 still scales and frees other pieces; counting once would still reroll a BiS skill off a ring.
- Consequences: `SKILL_TARGET`, `ArcanaPlan.covered`, `wasted.why` gone; UI chips no longer show "/ 20" or "not needed".

## Data model
None.

## Features
### F1. Rings
`buildUpgrades` (unchanged signature): `skills = rankSkills(t.ranks, linesOf(slot) ?? [], skillRank)`, `planPiece(slot, lines, ideal, 4000, canAdd)`.
Tests: `upgrades.test.ts` "rings: BiS skills at any level worth A, other actives kept, weak lines rerolled", "Randronirk 2026-12-03: …".
- [x] **T1.1** tests red, **T1.2** `upgrades.ts`

### F2. Arcana
`ArcanaPlan.wasted: { name: string; levels: number }[]`, no `covered`.
Tests: `arcana.test.ts` "levels past 20 are never wasted; extra levels on skills not wanted are".
- [x] **T2.1** tests red, **T2.2** `arcana.ts`, `UpgradeCards.svelte`

### F3. Texts
- [x] **T3.1** `UpgradeInfo.svelte`, the cards' footer, `ranks.json` note, CLAUDE.md

## Risks
- A ring's other actives worth `KEEP` raise its score a little → they never get a step, so no effect on the order.

## Plan changes
The first plan ("2 BiS skills = ideal") was replaced the same day: it hid real weak lines; the measured cause was the level rule.

## Open questions
None.
