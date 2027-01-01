# Training dummy runs, hit-quality stats, Compare gear lines, drag priorities

Status: designed · Design: training-dummy-and-meter-stats.design.md · Type: feature · Planned: 2027-01-01

## Problem
The player sent four requests plus screenshots of another meter's "Training Dummy" page as the reference (2027-01-01):
1. A Training Dummy section under Combat: a run starts with the first hit on a dummy and stops exactly at a set time (or at a damage goal). Only your own damage counts. Runs are named, grouped and compared.
2. Players › Compare: click a gear piece to see its actual lines, not just "x of y ideal lines".
3. DPS meter: add multi-hit, double hit, perfect and back/front stats, and an Everyone / My party / Just me filter.
4. Daevanion optimizer: reorder priorities by drag and drop instead of pressing ↑ once per step.

## Analysis
- **Today:**
  - Dummies are known to the meter but treated as "not a boss" (`src-tauri/meter/src/combat/dps_calculator.rs:256-259`, `i18n/lookup.rs:130` `is_training_dummy`). So:
    - no advanced stats, no everyone's skills and no buffs (`engine.rs:407` `boss`);
    - no DPS Log entry (`domain/fights.ts` keeps boss fights only);
    - `Target` (`domain/meter.ts:41`) has no dummy flag.
  - A2Tools already counts per skill `back_count`, `frontal_count`, `perfect_count`, `double_count`, `multi_hit_count` / `multi_hit_hits` / `multi_hit_damage` (`combat/data_storage.rs:160-175`, summed per actor at `dps_calculator.rs:1659-1674`). `snapshot.rs` forwards only hits and `crit_rate` (`snapshot.rs:46,143,278,329`). `SkillRow` / `PlayerRow` have no such fields (`domain/meter.ts:4-40`).
  - A party filter already exists:
    - `partyOnly` (`engine.rs:67`, `snapshot.rs:231` `keep_party`);
    - `meter_party_only` (`src-tauri/src/meter.rs:402`, `infra/meter.ts:41`);
    - a two-way ToggleGroup on the DPS page (`ui/pages/Dps.svelte:116`);
    - the demo (`infra/meter.ts:270,341`).
  - The DPS Log already has an opened fight view (FightChart, skills, `PlayerDetail`, `BuffList`, `Timeline`), two-fight compare (`compareSkills`, `parts/SkillCompare.svelte`) and its own file (`infra/fights.ts`, `fights.json`).
  - Players › Compare (`src/ui/parts/PlayerCompare.svelte`, `domain/compare.ts` `slotPairs` / `pieceText`) shows each slot's two pieces with icon, enchant and an ideal-lines count. Both sheets already hold every piece's details (`parts/sheet.svelte.ts` `details`; `parts/GearCard.svelte` draws main stats, bonus lines and manastones).
  - Daevanion priorities use ↑/↓ buttons (`ui/pages/parts/EffectList.svelte:19,52-53`).
- **Gap:**
  - A dummy fight needs the boss-only data (everyone's skills not needed: your row only), a dummy flag, a per-run clock that cuts at an exact millisecond, a run store and a page.
  - The hit-quality counts exist but aren't sent.
  - "Just me" is missing.
  - Compare hides the lines it already has.
  - Priorities have no drag.
- **Constraints:**
  - Passive traffic copy only. The time limit ends the run in the app; nothing is sent to the game.
  - A2Tools files stay close to upstream: changes go in `engine.rs` / `snapshot.rs`, and any A2Tools file touched is listed in `src-tauri/meter/NOTICE.md`.
  - Layers `domain` ← `app` ← `ui` / `infra`.
  - Allowed deps only: drag and drop with Pointer Events, no library.
  - Meter hit times are on the meter's clock: runs cut by offsets from the run's first hit, never by `===` on absolute times.
  - Old shared CSS classes stay out (`design.test.ts`).
- **Decisions (interview 2027-01-01):**
  - One plan, smallest features first (drag → Compare → hit stats + filter → Training dummy).
  - Dummy runs in their own file next to `fights.json`, kept forever, not in the save file or export.
  - Hit-quality stats on bosses and dummy runs only.
  - Compare: clicking a slot row opens it with both pieces' lines side by side, ideal lines ticked, differences coloured.
  - Run cut at the exact ms of the limit from each hit's own time.
  - A run's page = the DPS Log's fight view + notes, name and group.
  - Comparing two runs = the DPS Log's compare + (added by the player) a simpler summary table of the key numbers with coloured differences on top.
  - Filter Everyone / My party / Just me on the DPS page only, replacing the party switch; the overlay gets no new button or stats and shows the rows the filter picks, as today's party switch does (design round, 2027-01-01). The choice is saved in settings (today's switch was not).
  - Run flow:
    - auto-start on first hit (switch);
    - sound when the time is up;
    - Time / Damage goal switch;
    - groups with New group / Continue;
    - named runs.
  - Priorities: a ⋮⋮ grip per row, drag at once, the arrows removed.
  - Any training dummy's hits count during a run.
  - Idle reset or pauses never end a run: only the limit, the goal, Stop or Cancel do.
  - Runs of every character in one list with a Character column; deleted by hand (a run or a group); no cap.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Drag-and-drop priorities** (S) — Daevanion › Priorities: each ticked effect has a ⋮⋮ grip; dragging it moves the effect, and a line shows where it will land.
  - Acceptance (EARS):
    - WHEN the player presses a row's grip and drags THE list SHALL show a drop line between rows, and on release move the effect there and re-run the optimizer once.
    - WHEN Esc is pressed or the pointer is released outside the list THE order SHALL stay as it was.
    - THE Priorities view SHALL have no ↑/↓ buttons; the order SHALL still be saved per pool in presets as today.
  - Where: `src/ui/parts/EffectList.svelte`; a pure `moveTo(list, from, to)` in `domain/daevanion.ts`.
  - Tests: `src/domain/daevanion.test.ts` "moveTo moves an effect to any index"; a browser-pane drag check on `web-ui`.
  - Depends on: none

- [ ] **F2. Compare: a gear slot's lines** (S) — Players › Compare: click a slot row to open it. It shows both pieces' main stats (+ enchant), bonus lines (ideal ones ticked, Philosopher's line marked), manastones and arcana skills, side by side. A line only one side has, or with a higher value, is coloured; click again to close.
  - Acceptance (EARS):
    - WHEN the player clicks a slot row THE row SHALL open below with both pieces' lines, the same data the Gear tab's card shows.
    - WHILE a side's piece details are not read yet THE side SHALL say "Reading…"; IF a slot is empty on one side THEN that side SHALL say "—".
    - THE lines SHALL be paired by stat name; a value higher than the other side's SHALL be green, a line the other side lacks SHALL be marked.
  - Where: `domain/compare.ts` (`pieceLines(a, b)` pairing the lines), `src/ui/parts/PlayerCompare.svelte`, reusing `GearCard`'s line rendering.
  - Tests: `src/domain/compare.test.ts` "pieceLines pairs by name and marks higher / missing"; a browser-pane check with "Demo Alt" vs "Demora".
  - Depends on: none

- [ ] **F3. Hit-quality stats + Everyone / My party / Just me** (M)
  - Stats: per skill and per player, the share of hits that were multi-hit, double, perfect and back / front, as the reference table shows. They appear as columns in the DPS page's player rows and skills table, `PlayerDetail` (DPS Log, Static pulls) and dummy runs.
  - Filter: a three-way toggle on the DPS page (the overlay unchanged).
  - Acceptance (EARS):
    - WHILE the target is a boss or a training dummy THE meter SHALL send per skill and per player the counts of back, front, perfect, double and multi-hit hits (multi-hit count and its hits).
    - THE UI SHALL show them as % of direct hits (DoT ticks left out, like crit), "—" when a saved fight has none.
    - WHEN the filter is "Just me" THE DPS page (and the overlay, which follows the meter's rows) SHALL show only your row, at 100% share; "My party" and "Everyone" behave as today's switch.
    - THE filter choice SHALL be kept across restarts (`settings.meterWho`, sent to the meter at start).
    - THE saved fights SHALL keep the new counts (same `fights.json` format; older fights load without them).
  - Where:
    - `src-tauri/meter/src/snapshot.rs` (counts into `Skill` / `Row`) and `engine.rs` (the dummy counts as "boss" for these totals; the filter as a mode instead of `party_only`);
    - `src-tauri/src/meter.rs` (`meter_party_only` → a mode command);
    - `domain/meter.ts` (fields, `hitRates`), `domain/fights.ts` (`packFight` / `FIGHTS_FORMAT`);
    - `ui/pages/Dps.svelte`, `ui/parts/PlayerDetail.svelte` / `PlayerStats.svelte`;
    - the demo in `infra/meter.ts`.
  - Tests:
    - `cargo test -p aion2-meter` "snapshot forwards hit-quality counts" and "keep_me keeps only your row at 100%";
    - `src/domain/meter.test.ts` "hitRates over direct hits";
    - `src/domain/fights.test.ts` "pack/unpack keeps q", "a record without q still loads".
  - Depends on: none

- [ ] **F4. Training Dummy section** (L) — a new page under Combat, shaped like the reference screenshots:
  - Setup: name, Goal switch Time / Damage (a switch between the two), time limits None / 0:30 / 1:00 / 2:00 / 3:00 / 5:00 / Custom (m:ss), or a damage number; Start run; New group; the switch "Start a run with your first hit on a dummy"; a status line ("Training Scarecrow targeted, ready for a run").
  - During a run: a live timer to the ms, your DPS, Stop and save, Cancel, and the DPS page's live view of your row.
  - At the end: the sound, then the run saved.
  - Runs list by group ("Group from <date>", Continue), each with #, name, character, duration and DPS; tick two to compare.
  - Opened run: the DPS Log's fight view + notes.
  - Compare: a summary table (DPS, damage, duration, crit, perfect, double, multi-hit, back/front, casts/min) with coloured differences, then the DPS Log's skill compare and timelines.
  - Acceptance (EARS):
    - WHEN auto-start is on and you hit a training dummy with no run going THE app SHALL start a run at that hit's time.
    - WHEN auto-start is off THE Start run button SHALL arm a run that starts at your next hit on a dummy.
    - WHILE a run goes THE app SHALL count only your own damage, on any training dummy; the meter's idle reset and pauses SHALL NOT end it.
    - WHEN the time limit is reached THE run SHALL end and keep exactly the hits up to the limit (cut at the ms by each hit's own time from the run's first hit), then play the sound and save the run.
    - WHEN the goal is Damage and your damage reaches it THE run SHALL end at that hit, and its result SHALL be the time taken.
    - WHEN the limit is None THE run SHALL end only on Stop and save.
    - WHEN the player presses Stop and save THE run SHALL be saved as it is; WHEN Cancel THE run SHALL be dropped.
    - THE run SHALL keep: name (default "Run N"), group, character, goal and limit, duration, damage, DPS, your skills with the hit-quality counts, buffs, casts, the per-second timeline and notes. It SHALL be saved in its own file and never in the save file, the export or the Worker.
    - WHEN "New group" is pressed THE next run SHALL start a new group; "Continue" on a group SHALL make the next runs join it.
    - WHEN two runs are ticked THE page SHALL offer Compare: the summary table with differences (green = better) and the DPS Log's compare.
    - THE player SHALL be able to rename a run, edit its notes, and delete a run or a whole group.
    - THE sound SHALL use a new "Training dummy" notification channel (switch, volume, theme like the others).
    - IF the meter is not connected THEN the page SHALL say so, and the browser demo SHALL run a labelled demo run.
  - Where:
    - Rust: `engine.rs` / `snapshot.rs` send a dummy flag on `Target` and, on a dummy, your row's skills, totals, buffs and hit times (the first hit's offset and per-hit times needed to cut);
    - domain: `domain/dummy.ts` (run state machine: armed / running / done, `cutAt`, `goalReached`, groups, summary diff) and `domain/alerts.ts` (channel);
    - infra: `infra/dummy.ts` (file `dummy-runs.json` through `savefile.rs`: allow the name);
    - app / ui: `app/dummy.ts`; `ui/pages/Dummy.svelte` (tab `dummy`, sidebar Combat group); reuse of the DPS Log's parts (`FightChart`, `PlayerDetail`, `BuffList`, `Timeline`, `SkillCompare`);
    - the run fed from `main.ts`'s meter updates.
  - Tests:
    - `src/domain/dummy.test.ts`: "starts on first dummy hit", "armed start", "cuts hits after the limit at the exact ms", "damage goal ends at the reaching hit", "idle reset does not end a run", "other players' damage ignored", "groups: new / continue", "summary diff signs";
    - `cargo test -p aion2-meter` "dummy target flagged and detailed";
    - a browser-pane check of the page with the demo run.
  - Depends on: F3 (the hit-quality counts in the run and its compare)

## Deferred
None.

## Open questions
- Whether A2Tools' back / front / perfect / double counts match what the game shows. The reference shows Back 0% and Front 100% on a dummy, which may be normal for a dummy. Check against a live boss fight after F3.
- Whether a hit's own time, as A2Tools keeps it, is precise enough to cut at the exact ms (the design checks the field; ≤ 200 ms updates otherwise).
