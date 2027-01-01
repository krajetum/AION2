# Compare: hit rates per skill, and Power Shards in a run

Status: F1 built · F2 ready (recording of 2027-01-01 19:4x read) · Type: feature · Planned: 2027-01-01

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
- **Decisions:** no shard damage number (not in the packets; no estimate); hits with a shard shown; one column per stat with "A → B" in each cell, the better side green; shards: record first, then build;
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

- [ ] **F2. Power Shards in a run** (M) — the shard type(s) used and how many during the run, from the inventory stacks;
  shown on the run and in Compare. The player's recording (aion2-packets-1798829112, a dummy hit with each shard in turn,
  then none): every use = one `1b 56` bag change of the shard's stack, −1 (Power Shard 533460001 ×16, 30,241 → 30,226;
  Superior 533460004 ×10, 12,927 → 12,918; Abyssal 533460006 ×8, 26,968 → 26,961; none without a shard), each ~100 ms
  before its hit (the use is at the cast); `4e 8d <code>` = the B slot switched to that shard. 533460004 confirmed by
  aion2hub; 001 / 006 by the order the player used them. All three "(Bound)"; unbound codes, if any, not known.
  - Acceptance (EARS):
    - WHILE a run is running THE meter SHALL count each drop of a shard stack (by stack id) as shards used, by type; a rise (bought, looted) or a stack first seen SHALL count nothing.
    - WHEN a run starts THE uses of the last `SHARD_LEAD_MS` 1 s before its first hit SHALL count (the use comes before the hit).
    - WHEN the run ends THE run SHALL keep `shards: { name, used }[]`; the run's view and Compare SHALL show them ("Superior Power Shard · 412 used"; none = "No shard used").
    - IF a code is not known yet THEN nothing SHALL be guessed.
    - THE run SHALL count the direct hits the game flagged with a shard (bit `0x10` of the hit record's switch value: on every shard part of the recording, never in the part without; A2Tools reads only the low bits) and show "N of M hits".
    - THE run SHALL NOT show a damage number for the shards: the hit record carries one total, no shard share (same layout with and without; the player's choice 2027-01-01: the real difference = Compare's DPS of a run with vs without).
  - Where: `currencies.rs` (the shard stacks of every `1b 56`, whatever the Crafting codes) → `dummy_run.rs` (`shard_stack`), `snapshot.rs` (names, `DummyRunLive.shards`), `domain/meter.ts` / `dummy.ts` (`DummyRun.shards`), `FightView` / Compare summary.
  - Tests: `cargo test` "a shard change from the recording", "shard uses counted while running", "the use before the first hit counts", "a purchase or a new stack counts nothing"; `npm test` "runFrom keeps shards", summary row; browser demo.
  - Depends on: none

## Deferred
None.

## Open questions
- Unbound shards' codes, if they exist (not in the recording): they'd count nothing until added.
