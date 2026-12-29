# Raid plan reset week + Judgment Damage Stacks

Status: designed · Design: reset-week-judgment-stacks.design.md · Type: feature | analysis · Planned: 2026-12-29

## Problem
Two requests from the player. (1) Static › Raid plan: the week should read like the game's week, Wednesday (the weekly reset)
first on the left and Tuesday last on the right, with "Weekly reset" in red above Wednesday and a line at each daily reset.
(2) A Templar recording (`aion2-packets-1798564772.txt`, 2026-12-29): every Judgment hit puts a stacking icon on the character
(up to 4) that the game shows with no duration and no stack count; the player wants it as a skill-tracker buff named
"Judgment Damage Stacks".

## Analysis
- **Today:**
  - `src/domain/raidplan.ts:1-9` — a week = 168 slots from Monday 00:00 to Sunday 24:00 in `RAID_PLAN.timeZone` (Europe/Paris); `DAYS` / `DAY_NAMES` Monday first; `weekOf` = the Monday "YYYY-MM-DD", the Worker's key (`server/` `parseAvailability`: a week = a Monday). `src/ui/pages/guild/RaidPlan.svelte` draws My hours and Everyone as day 0..6 = Mon..Sun, and the call-up rows and best days use the same day index.
  - `src/config.ts:20-21` — daily reset 07:00 UTC, weekly Wednesday 07:00 UTC (both TO VERIFY) = 08:00 Paris in winter, 09:00 in summer.
  - Recording, read with `replay` and by hand:
    - Abnormal **122400301**: each Judgment hit (`2a 38`) adds one instance of 3,000 ms (`b8 0b`), and each hit renews every instance held (`2b 38`) to about 3 s after that hit. Four instances (`8d01`, `9101`, `9601`, `9a01`) were held at 6.6 s.
    - It is not in `data/abnormals.json` (no name, no stack limit), so `buffs::buff_name` names it after the applying skill: "Judgment".
    - A second abnormal **122400501**, also named "Judgment" that way, had 2 instances, one ended early (flag `02`).
    - **122400502** = Power of Judgment, 10 s, a separate buff.
  - `src/domain/skill-tracker.ts` keys buffs by name (`buffKey(name)`), so 301 and 501 merge into one "Judgment" entry. The replay showed "×2" where 4 instances were held.
- **Gap / root cause:** the raid plan week is hard-wired Monday-first. Abnormal 122400301 has no name of its own, so it shares its name with another buff and its stacks are mixed up with it.
- **Constraints:**
  - Passive capture only: read the packets as they are, never decrypt or send.
  - Reset times only from `config.ts` (TO VERIFY), shown in the plan's zone with DST.
  - Domain stays pure; the Worker's week key and saved hours keep working for existing statics (no lost hours).
  - A2Tools' files stay close to upstream: the name override goes in companion code (`buffs.rs`), listed in `NOTICE.md` if an A2Tools file changes.
- **Decisions:**
  - Columns in order: Wednesday, Thursday, Friday, Saturday, Sunday, Monday, Tuesday. The Monday and Tuesday are the ones after that Sunday, the days before the next reset: the reset week.
  - A red "Weekly reset" label above the Wednesday column, plus a red line at the weekly reset hour on Wednesday.
  - A thin amber line at the daily reset hour on the other six days, with the tooltip "Daily reset".
  - Abnormal 122400301 = "Judgment Damage Stacks" everywhere: buff picker and square, DPS Log buff uptimes, `replay`.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Raid plan reset week** (M) — the week runs Wednesday to the following Tuesday in every Raid plan view, Wednesday on the left.
  - Acceptance (EARS):
    - THE Raid plan (My hours, Everyone, best days, call-up rows, guests) SHALL list the days in the order Wednesday, Thursday, Friday, Saturday, Sunday, Monday, Tuesday.
    - THE Monday and Tuesday columns SHALL be the dates after that Sunday, so the week's dates run 7 days in a row from the Wednesday.
    - WHEN a week is picked in the calendar popover THE page SHALL show the reset week that holds that day: a Monday or Tuesday belongs to the week of the Wednesday before it.
    - WHEN the player saves hours for "only this week" THE app SHALL keep exactly the hours shown, also those on that week's Monday and Tuesday, and read them back the same way.
    - THE hours already saved by members, every week and only one week, SHALL keep their weekday and hour after the change. No hour is lost or moved to another day.
    - THE blocked hours (Wednesday maintenance, sieges) and "this week" / "next week" tags SHALL follow the new week.
  - Where: `src/domain/raidplan.ts`, `src/ui/pages/guild/RaidPlan.svelte`; the Worker takes Wednesday week keys first (design F0, `server/src/validate.ts`, its own PR to `main`).
    - THE calendar SHALL keep offering this week + 3.
  - Tests: `src/domain/raidplan.test.ts`: the order Wed..Tue; the dates of a picked Monday/Tuesday/Wednesday; an "only this week" save on the reset week's Monday read back on the same column; old saved hours stay on their weekday. UI check in the browser pane (`web-ui`).
  - Depends on: none.

- [ ] **F2. Reset lines on the Raid plan grid** (S) — red "Weekly reset" above Wednesday and a red line at its reset hour; a thin amber line at the daily reset hour on the other days.
  - Acceptance (EARS):
    - THE grids (My hours, Everyone) SHALL show "Weekly reset" in red above the Wednesday column.
    - THE grids SHALL draw a red line at the weekly reset hour on Wednesday and a thin amber line at the daily reset hour on the six other days, at the boundary between the hours before and after it.
    - THE reset hour SHALL come from `RESET_CONFIG`, converted into `RAID_PLAN.timeZone` for that date (08:00 Paris in winter, 09:00 in summer for 07:00 UTC).
    - THE amber line SHALL have the tooltip "Daily reset" and the red one "Weekly reset".
  - Where: `src/domain/raidplan.ts` (a reset hour per day of the shown week), `RaidPlan.svelte` + its styles through the tokens (`--destructive`, an amber token).
  - Tests: `src/domain/raidplan.test.ts`: reset hours of a winter week and a summer week (DST); UI check in the browser pane.
  - Depends on: F1.

- [ ] **F3. Judgment Damage Stacks** (S) — abnormal 122400301 is a buff of its own named "Judgment Damage Stacks": time left (3 s, renewed on each hit) and up to 4 stacks.
  - Acceptance (EARS):
    - THE meter SHALL name abnormal 122400301 "Judgment Damage Stacks" in `Update.buffTimers`, the DPS Log's buffs and `replay`.
    - WHILE instances of 122400301 are on the player THE buff timer SHALL show the number held (1-4) and end at the latest instance's end.
    - WHEN a Judgment hit renews the stacks (`2b 38`) THE timer's end SHALL move to the renewed end (about 3 s after the hit).
    - THE Skill tracker's picker SHALL list it under Class, apart from "Judgment" (122400501) and Power of Judgment.
  - Where: `src-tauri/meter/src/buffs.rs` (a companion name table over `buff_name`), its stack limit 4 for `buff_timers.rs` if needed; `src/domain/skill-tracker.ts` only if the class group needs it.
  - Tests: `cargo test -p aion2-meter`: the recording's `2a 38` / `2b 38` frames for 122400301 as a fixture → name "Judgment Damage Stacks", 4 stacks at 6.6 s, end ≈ 3 s after the last hit; `replay` on the recording prints it.
  - Depends on: none.

## Deferred
- **D1. Name 122400501** — the second abnormal named "Judgment" (2 instances, one ended early) · Why later: its role is unknown from one recording · Revisit when: a recording or the player shows what it is.

## Open questions
- Why `replay` showed ×2 for 122400301 while 4 instances were held (the merge by name with 122400501, or a count in `buff_timers.rs`): F3's test settles it.
- Whether a fifth hit pushes out the oldest stack, or keeps 4 and only renews: the player says 4 is the max; no recording has a fifth hit yet. F3 caps the count at 4 either way.
- The reset times are TO VERIFY (`config.ts`); the lines follow whatever is there.
