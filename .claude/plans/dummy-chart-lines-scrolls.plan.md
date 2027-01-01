# Training Dummy: chart as the DPS meter's, scrolls and food in a run

Status: ready for implementation · Type: bug · Planned: 2027-01-01

## Problem
1. The Training Dummy's stacked skill chart doesn't look like the DPS meter's: the player wants one line per skill and the
   total DPS as the grey see-through area behind them (as "Party DPS"), in the DPS meter's colours.
2. A run's Buffs say "No scroll or food on this player during the fight" though the player had scrolls on; on boss fights
   the DPS Log shows them.

## Analysis
- **Today:** `ui/parts/SkillChart.svelte` draws `FightChart stacked` with `timeline.ts` `SKILL_COLORS` (bright hex);
  `FightChart`'s `party` mode already draws the lines' sum as a dashed line over a 12% muted fill, labelled "Party DPS".
  A run's buffs: `engine.rs:666` copies your row's `buffs` from the DPS meter's fight on the dummy = `buffs::by_player` over
  `fight_buffs::for_fight(storage, target, first_damage_time, last_damage_time)`: tracks of the abnormal records the storage
  still holds for that window (`fight_abnormal_tracks`).
- **Root cause (2, likely):** the dummy fight's window and the abnormal history the storage keeps: a scroll put on minutes
  before (earlier runs, an idle reset in between) has no record left in that window, so it isn't a track. On a boss the
  scroll is usually put on just before the pull. Not proven on a recording (the player chose the fix without one).
  `buff_timers.rs` (the skill squares' source) keeps your timed buffs with their end: scrolls, food and potions
  (`timer_kind`) are in it whatever happened before.
- **Constraints:** `dummy_run.rs` / `engine.rs` / `snapshot.rs` are ours; nothing new read from the traffic; no new dependency.
- **Decisions:** lines per skill + "Total DPS" area, DPS meter colours (`--chart-1..5` then a few more), Smooth / Average kept;
  consumables from the buff timers, counted while on during the run; class buffs stay from the fight as today.

## Features to implement
- [x] **F1. Skill lines + Total DPS area** (S) — `SkillChart` draws `FightChart` with `party` (label "Total DPS") and the
  skills as lines, not stacked; colours = the DPS meter's tokens first.
  - Acceptance (EARS):
    - THE Training Dummy chart (live, opened run, Compare's Run A / B) SHALL draw one line per skill (top 8 + Other) and their sum as the dashed line over the see-through grey area, labelled "Total DPS".
    - THE colours SHALL be `--chart-1..5` first (as the DPS meter's rows without a class), then extra muted ones, "Other" muted; a skill keeps its colour (the memo stays).
    - THE DPS page and DPS Log charts SHALL stay as they are ("Party DPS").
    - THE Smooth / Average switch SHALL still apply to every line and the total.
  - Where: `FightChart.svelte` (`partyLabel` prop), `SkillChart.svelte`, `timeline.ts` `SKILL_COLORS`; the `stacked` mode stays (unused) or goes.
  - Tests: `timeline.test.ts` "skill colours start with the chart tokens"; browser demo: lines + Total DPS area, DPS page unchanged.
  - Depends on: none

- [ ] **F2. Scrolls and food of a run from your active buffs** (M) — while a run runs, the meter adds up how long each of your
  timed scrolls, food and potions is on; the run's buffs = the fight's other buffs + these.
  - Acceptance (EARS):
    - WHILE a run is running THE meter SHALL add, each update, the time each of your timed buffs of kind scroll / food / potion is on (`buff_timers` snapshot), by name, within the run (from its start, up to its end or the limit).
    - WHEN the run is sent (live or done) THE buffs SHALL be the fight's buffs without scroll / food / potion + these, with name, icon, kind, `own` true, up time.
    - IF a scroll was put on before the run and lasts past it THEN it SHALL show ~100%.
    - IF no timer is known (the meter started in game after the scroll) THEN the fight's entry, if any, SHALL stay (no loss against today).
    - A new run (arm / cancel) SHALL start with none.
  - Where: `src-tauri/meter/src/dummy_run.rs` (kept consumables + `note_buffs(now, &[(name, kind, icon, end_ms)])`), `engine.rs` (feed it each update, merge in the run's buffs).
  - Tests: `cargo test -p aion2-meter` "a scroll on before the run counts the whole run", "a scroll that ends mid-run counts until it ends", "consumables reset on arm", "a fight scroll is kept when no timer knows it".
  - Depends on: none

## Deferred
- **D1. Find the exact cause on a recording** — why the fight's tracks miss an older scroll. Why later: the player chose the
  buff timers without a recording. Revisit when: the DPS Log misses a scroll on a boss too.

## Open questions
None.
