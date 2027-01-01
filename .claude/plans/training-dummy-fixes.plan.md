# Training Dummy fixes: live skill chart, compare view, time limit

Status: designed · Design: training-dummy-fixes.design.md · Type: bug · Planned: 2027-01-01

## Problem
The player's four reports on Combat › Training Dummy (built in `training-dummy-and-meter-stats`):
1. the chart shows only after the run ends, not while it runs;
2. the chart shows "<character>" and "Party DPS": it should show each skill's share over time, stacked, like the player's reference screenshot (Condemnation, Noble Aura, …, Other); party doesn't matter;
3. "there is no compare": comparing runs isn't found; also overlay two runs' curves to see how they differ over time;
4. picking 1:00 (or any limit) still stops at 2:00.

## Analysis
- **Today:**
  - `src/ui/pages/Dummy.svelte:80-81` auto-arms once per visit with the limit remembered at page open (`arm()` → `ui.dummyPlan.goal`, `dummyArm(...limitMs)`); changing the limit afterwards changes `goal` but not the armed plan, and `main.ts` `takeDummyRun` re-arms with `plan.goal` → every run keeps 2:00 (**root cause of 4**).
  - `src/domain/dummy.ts:56` `runFrom` sets `series: { [char]: perSecond }`; `src/ui/parts/FightView.svelte:82` draws `FightChart party` → one line + the party area (**2**).
  - `src-tauri/meter/src/dummy_run.rs:96,273` keeps only the run's total per second; skills have totals only → no per-skill series to draw, live or saved.
  - The live card (`Dummy.svelte`) has no chart, only the timer and `PlayerDetail` (**1**).
  - Compare exists (`Dummy.svelte:102-106,194`): ticking two runs renders a summary + `SkillCompare` + `Timeline` in a card above the list, easy to miss; no overlaid curves (**3**; it did render in the browser demo).
- **Gap:** per-skill per-second data from the meter; a stacked skill chart; the armed run following the setup; a visible compare view with overlaid curves.
- **Constraints:** passive capture only (the data already comes from `append_damage`, nothing new read); A2Tools files untouched (only `dummy_run.rs` / `snapshot.rs`, ours); `dummy-runs.json` keeps `RUNS_FORMAT` readable (old runs without skill series still open); uPlot already a dep (no new dependency); 200 ms updates: the live payload must stay small.
- **Decisions:**
  - Chart = stacked areas per skill, the top 8 skills + "Other", Smooth / Average switch (as the reference).
  - Solo only: no party area or party line on Training Dummy charts; no solo/party switch.
  - Compare = a "Compare" button by the runs list (enabled with two ticked) opening its own view: summary table, both runs' total DPS curves overlaid on one chart, a Run A / Run B switch for the stacked skill chart, then the skill table.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. The armed run follows the setup** (S) — changing kind, limit, custom time or damage goal while a run is armed and not started re-arms it with the new goal.
  - Acceptance (EARS):
    - WHEN the player changes the goal while a run is armed and not started THE page SHALL send the new goal to the meter (`dummy_set_goal`, no re-arm) and the meter SHALL use the new limit.
    - WHEN a run armed with 1:00 starts THE meter SHALL end it at 1:00 (done), and the auto re-arm SHALL keep 1:00.
    - IF the run already started THEN the meter SHALL keep its goal and the next run SHALL use the new one.
  - Where: `ui/pages/Dummy.svelte` (an effect on `goal`), `domain/dummy.ts` (`sameGoal` helper), `main.ts` re-arm unchanged.
  - Tests: `src/domain/dummy.test.ts` "sameGoal"; browser demo: pick 1:00 after auto-arm → the demo run ends at 1:00.
  - Depends on: none

- [ ] **F2. Per-skill seconds from the meter** (M) — the run keeps each skill's damage per second; sent live and kept in the saved run.
  - Acceptance (EARS):
    - THE run SHALL keep, per skill, damage per second of the run (same slots as the total).
    - WHEN the meter sends the live run THE update SHALL carry the top 8 skills' seconds + "Other" (the rest summed), so each second's parts add up to the total.
    - WHEN a finished run is saved THE `DummyRun` SHALL keep those series; IF a saved run has none (older runs) THEN its chart SHALL fall back to the total line.
  - Where: `src-tauri/meter/src/dummy_run.rs` (`SkillAcc.per_second`), `snapshot.rs` `DummyRunLive.skill_series`, `domain/meter.ts` type, `domain/dummy.ts` `runFrom` → `series` = skill name → seconds, `packRuns` / `unpackRuns` (format kept readable).
  - Tests: `cargo test -p aion2-meter` "skill seconds add up to the total", "other sums the rest"; `src/domain/dummy.test.ts` "runFrom keeps skill series", "old run without skill series".
  - Depends on: none

- [ ] **F3. Stacked skill chart, live and saved** (M) — one chart: stacked areas per skill (top 8 + Other), Smooth / Average, no party; on the live card while running and on an opened run.
  - Acceptance (EARS):
    - WHILE a run is running THE live card SHALL show the stacked chart updated with each meter update.
    - WHEN a run is opened THE Damage tab SHALL show the same stacked chart from its saved series; no "Party DPS" line or area on Training Dummy.
    - THE chart SHALL have a Smooth / Average switch and a legend with each skill's colour; hovering a second shows each skill's DPS.
    - THE DPS Log's charts SHALL stay as they are.
  - Where: `lib/components/charts/FightChart.svelte` (a `stacked` mode, or a small `SkillChart.svelte` on uPlot), `ui/parts/FightView.svelte` (`solo` / skill mode prop), `ui/pages/Dummy.svelte` live card, `domain/timeline.ts` (`stackSeries` helper: cumulative bands).
  - Tests: `src/domain/timeline.test.ts` "stackSeries"; browser demo: live chart grows during the demo run, opened run shows skill bands.
  - Depends on: F2

- [ ] **F4. Compare view with overlaid curves** (M) — a "Compare" button by the runs list (enabled with two runs ticked) opens a Compare view.
  - Acceptance (EARS):
    - WHEN two runs are ticked THE list header SHALL enable "Compare (2)"; WHEN clicked THE page SHALL open the Compare view (Back returns to the list, ticks kept).
    - THE Compare view SHALL show the summary table, one chart with both runs' total DPS per second overlaid (the existing `Timeline`, moved here), a Run A / Run B switch showing that run's stacked skill chart, then `SkillCompare`.
    - IF fewer than two runs are ticked THEN the button SHALL be disabled with a hint "Tick two runs".
  - Where: `ui/pages/Dummy.svelte`, `FightChart` lines mode (reused), `ui/parts/Timeline.svelte` (kept or replaced by the overlay).
  - Tests: browser demo: two runs → Compare → overlaid chart visible.
  - Depends on: F3

## Deferred
- **D1. Solo / party run switch** — Why later: the player said runs are usually solo. Revisit when: someone asks to measure party runs on a dummy.

## Open questions
None.
