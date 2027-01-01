# Training Dummy: a DoT tick must not start a run

Status: built · Type: bug · Planned: 2027-01-01

## Problem
With auto-start on, a DoT still ticking after a time run ends (e.g. 1:00) starts the next run by itself. Only a direct hit of
yours should start a run. (The player's first report also named Cancel and the Cleric class; they then said Cancel works as it
should and only the DoT is a problem.)

## Analysis
- **Today:** `src-tauri/meter/src/dummy_run.rs` `start_or_apply` (armed run): a hit within `QUIET_MS` 2 s of the last one
  (`quiet_from`) only moves the pause on; any later hit calls `begin`, DoT ticks (`Hit.dot`) included. `arm` after a finished run
  sets `quiet_from` = the run's last counted hit; ticks past the limit aren't counted (`apply` drops them) but do reach
  `start_or_apply` once the next run is armed (`main.ts` `takeDummyRun` re-arms as soon as the done run is saved).
- **Root cause:** a DoT tick 2 s or more after the last hit (the DoT's tick interval, or the gap `END_GRACE_MS` + the re-arm
  leaves) is taken as the first hit of the next run.
- **Constraints:** `dummy_run.rs` is ours (not A2Tools'), no NOTICE entry; passive capture only, nothing new read.
- **Decisions:** Cancel keeps today's behaviour (the player: "come funziona ora va bene"); the fix is only about DoT ticks.

## Features to implement
- [x] **F1. Only a direct hit starts a run** (S) — an armed run ignores DoT ticks until your first direct hit on a dummy.
  - Acceptance (EARS):
    - WHILE a run is armed THE meter SHALL ignore your DoT ticks on a dummy: they neither start the run nor count in it.
    - WHEN your first direct hit on a dummy lands (after the `QUIET_MS` pause, for a re-arm) THE meter SHALL start the run there; DoT ticks after it count as today.
    - WHILE a run is armed after another ended THE pause SHALL be measured on your direct hits only (a ticking DoT doesn't hold the next run back).
    - THE behaviour of a first arm (no pause) and of hits on targets not tagged yet (`BUFFER_MS`) SHALL stay as today, with DoT ticks never starting a run from the buffer either.
  - Where: `src-tauri/meter/src/dummy_run.rs` `start_or_apply` (+ the buffered hits' replay path), tests in the same file.
  - Tests: `cargo test -p aion2-meter` "a DoT tick after a time run doesn't start the next", "a DoT tick doesn't start a first armed run", "the pause counts direct hits only", "a buffered DoT tick doesn't start a run".
  - Depends on: none

## Deferred
- **D1. The last run's DoT inside the next run** — ticks of a DoT applied before the next run's first direct hit still count in
  it once it started; an opener that is only a DoT moves the start to your first direct hit (its earlier ticks are lost). Why later: telling them apart needs the DoT's application time per skill; usually a few ticks. Revisit
  when: the player sees runs with DoT damage before their own casts.

## Open questions
None.
