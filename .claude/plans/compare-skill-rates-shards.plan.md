# Compare: hit rates per skill, and Power Shards in a run

Status: F1 built · F2 waits for a recording · Type: feature · Planned: 2027-01-01

## Problem
From a player's request: in the Training Dummy's Compare, each skill's crit / perfect / multi-hit / double rate (today only
a single run's overview has them; Compare shows overall stats). And, if possible, which Power Shards were used.

## Analysis
- **Today:** `ui/parts/SkillCompare.svelte` (Training Dummy Compare, DPS Log compare, Static > Fights) shows per skill
  A /s, B /s, change, hits, crit. Per-skill hit quality is already saved: `SkillRow.q` (`HitCounts`, bosses and dummies),
  rates by `domain/meter.ts` `hitRates`; the single run's table shows them through `ui/parts/HitQuality.svelte`.
  `domain/fights.ts` `compareSkills` pairs the two runs' skills by name (`SkillDiff.a` / `.b` = the rows).
- **Power Shards** (AION 2: Power Shard +5%, Superior +10%, Abyssal +10% and PvP Defense pierce; switched on with B, one
  used per attack; metabot.gg / thegameswiki / aion2hub): not in the abnormals table (`data/i18n/abnormals/en.json` has no
  "Shard"), so not a buff. The meter reads inventory stacks of the item codes the app sends (`currencies.rs`,
  `meter_item_codes`): the shards' stacks falling during a run = which type and how many. Only one code is known
  (aion2hub: Superior Power Shard (Bound) 533460004); the others, and whether each use sends a `1b 56` bag change, are not.
- **Constraints:** passive capture only (inventory records the meter already parses); no new dependency; no guessed ids.
- **Decisions:** one column per stat with "A → B" in each cell, the better side green; shards: record first, then build;
  show the type, how many were used, and both in Compare.

## Features to implement
- [x] **F1. Hit rates per skill in Compare** (S) — SkillCompare gets Crit, Perfect, Double, Multi-hit columns, each cell "A → B".
  - Acceptance (EARS):
    - THE per-skill table SHALL show Crit, Perfect, Double hit and Multi-hit as "A% → B%" for each skill, the higher side green (Crit already shown becomes this form).
    - IF a side has no data for a rate (older record, DoT, skill missing in that run) THEN that side SHALL show "—" and neither side is coloured.
    - THE rates SHALL be computed as the single run's (`hitRates` on `SkillRow.q`; crit from the row's crit rate), so the two views agree.
    - THE DPS Log compare and Static > Fights SHALL show the same columns (shared component).
  - Where: `domain/fights.ts` (`SkillDiff` + a `rateDiff` helper) or `domain/meter.ts`, `ui/parts/SkillCompare.svelte`.
  - Tests: `src/domain/fights.test.ts` "rateDiff: A → B, better side, missing side"; browser demo: two runs → Compare shows the four columns.
  - Depends on: none

- [ ] **F2. Power Shards in a run** (M) — **blocked on a recording** (Open questions): the shard type(s) active and how many
  were used during the run, from the inventory stacks; shown on the run and in Compare.
  - Acceptance (EARS, to confirm against the recording):
    - WHILE a run is running THE meter SHALL count each known shard code's stack drops (in the bag) as shards used, by type.
    - WHEN the run ends THE run SHALL keep `shards: { name, used }[]`; the run's view and Compare SHALL show them ("Superior Power Shard · 412 used"; none = "No shard used").
    - IF a code is not known yet THEN nothing SHALL be guessed.
  - Where: `src/domain` shard table (codes), the item codes sent to the meter, `dummy_run.rs` or the app side from `Wallet.items` changes (decided after the recording).
  - Tests: from the recording's frames (a fixture), `cargo test` or `npm test`.
  - Depends on: the recording

## Deferred
None.

## Open questions
- The item codes of Power Shard and Abyssal Power Shard (and their unbound forms); whether each attack's shard use sends a
  bag change the meter reads, or only in batches. → the player records a run with a shard active (Settings › Diagnostics,
  "known items" ticked; the shard codes must be in the app's item list for the "known items" filter: else "every frame").
