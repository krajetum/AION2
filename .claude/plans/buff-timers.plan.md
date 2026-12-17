# Buff timers in the skill overlay

Status: built · Design: buff-timers.design.md · Type: feature · Planned: 2026-12-16

## Problem
The player wants the skill overlay to show buffs too, each in its own square like a skill, but with how long the buff
still lasts instead of a cooldown (e.g. the Templar's 광분, "Frenzy" in the meter's table, which the player calls Fury).
Buffs are picked in Settings like skills, in their own section so the two lists are not mixed.

## Analysis
- **Today:** the meter already parses every abnormal record (`src-tauri/meter/src/capture/abnormal.rs`: `2a 38` added,
  `2b 38` changed, `2c 38` removed, `33 36` your self record at each map load listing all you have on; each with
  instance, abnormal id, length, server-clock end, caster, skill). Names and icons: `buffs.rs` `buff_name` / `buff_icon`,
  hidden ones `buffs::hidden`. Only fight-level uptime is sent today (`buffs.rs` `by_player`), not what is on you now.
  The skill overlay: `cooldowns.rs` → `Update.cooldowns` → `domain/skill-tracker.ts` (`SkillList` seen / picked per
  character) → `parts/SkillPicker.svelte` (Settings › Overlays) → one square window per pick (`src-tauri/src/skill_squares.rs`,
  label `skill-<base>`, `ui/SkillSquare.svelte`; snapping, linking, shared size).
- **Gap:** nothing tracks the timed buffs on you now with their end, and the tracker / picker / squares know only skills.
- **Recording check (2026-12-15 19:5x, Templar, you = 175):** timed buffs added on you: Executor 120900001 (20 s),
  Punishing Benediction 127300021 (10 s), Insulting Roar 127700071 (5 s), Dodge 200 (300 ms), others unnamed.
  The table has Frenzy as 10000008 / 10000015 / 10000016 / 18038601 and a separate "Fury" 127800001/11/12 (another class).
- **Constraints:** passive traffic copy only; server times onto the local clock (`end` is the server's: offset from adds,
  never `===` on them); layers `domain` ← `app` ← `ui` / `infra`; no new dependency; meter updates every 200 ms.
- **Decisions:**
  - A picked buff not on you: its square stays, icon dimmed (grey, faded).
  - The picker lists every timed buff seen on you (yours and others' on you: party buffs, scrolls, food), up to 3 h long; passives and hidden buffs never.
  - Stacks: the time left of the newest stack, plus a small count in the corner from 2 stacks.
  - A buff is identified by its name (one entry for all its ids; a respec keeps the tick).
  - Settings: the picker has a Skills section and a Buffs section, never mixed. Everything else is shared with the skill
    squares (one switch, one size, snapping and linking across both).

## Features to implement
Ordered: implement top to bottom.

- [x] **F1. Your timed buffs in the meter** (M) — a meter module tracking the timed abnormals on you now, sent as `Update.buffTimers`.
  - Acceptance (EARS):
    - WHEN a timed abnormal (length 1 ms-3 h, not hidden) is added or changed on you THE meter SHALL list it with its name, icon, end on this machine's clock and its length when seen added.
    - WHEN it is removed, or its end passes, THE meter SHALL stop listing it.
    - WHEN your self record comes (map load) THE meter SHALL replace the list with the timed abnormals it names.
    - WHILE several instances of one abnormal are on you THE meter SHALL list it once with the latest end and the stack count.
    - THE meter SHALL move server-clock ends onto the local clock by the gap measured on fresh adds (0 before the first; a gap over 10 min ignored).
  - Where: `src-tauri/meter/src/buff_timers.rs` (new), `tap.rs`, `engine.rs` / `snapshot.rs`, `lib.rs`; `replay` prints `BUFF:` lines.
  - Tests: `cargo test -p aion2-meter buff_timers` (add, end, removal, passive ignored, stacks, map load, offset) + the 2026-12-15 recording's Executor add.
  - Depends on: none

- [x] **F2. Buffs seen and picked per character** (S) — buffs into the save next to skills, in their own map.
  - Acceptance (EARS):
    - WHEN the meter lists a buff on the character played THE app SHALL add it to that character's seen buffs (name, icon, length, last seen).
    - THE app SHALL keep seen buffs apart from seen skills, and picks of both in one ordered list (buff picks as `BUFF_ID` + abnormal id).
    - IF a save has no buffs THEN THE app SHALL load it unchanged (empty buff map); malformed entries are dropped.
  - Where: `domain/skill-tracker.ts` (`SkillList.buffs`, `takeBuffs`, `isBuff`, `cleanSkillTracker`), `app/skill-tracker.ts`, `main.ts`.
  - Tests: `npm test` `skill-tracker.test.ts` (take, pick order across both, clean old saves).
  - Depends on: F1

- [x] **F3. Buffs section in the picker** (S) — Settings › Overlays: a Skills section and a Buffs section.
  - Acceptance (EARS):
    - THE picker SHALL show the character's seen skills and seen buffs in two separate sections, each with its own hint when empty.
    - WHEN a buff is ticked THE app SHALL add its square to the overlay, in the order ticked with the skills (#n).
  - Where: `ui/parts/SkillPicker.svelte`; demo: one labelled demo buff (`ui/skill-tracker.ts`, `infra/meter.ts`).
  - Tests: UI check in the browser pane (`web-ui`, demo meter): two sections, ticking a buff shows #n.
  - Depends on: F2

- [x] **F4. Buff squares** (S) — a picked buff's square shows the time left while on, dimmed while off, stack count from 2.
  - Acceptance (EARS):
    - WHILE the buff is on you THE square SHALL show its icon at full colour and the time left (`cdText`).
    - WHILE it is not THE square SHALL show its icon dimmed and no time.
    - WHILE 2 or more stacks are on THE square SHALL show the count in a corner.
    - THE square SHALL snap, link, move and resize like a skill square (the same windows, labels `skill-<BUFF_ID + id>`).
  - Where: `ui/SkillSquare.svelte`, `src-tauri/src/skill_squares.rs` (labels only if needed), `main.ts` route.
  - Tests: browser pane with the demo buff (on, off, stacks); `tauri dev` by the player for the real overlay.
  - Depends on: F1, F3

## Deferred
- **D1. Debuffs on your target** — timers of your debuffs on the boss · Why later: not asked · Revisit when: the player asks.
- **D2. Party members' buffs** — · Why later: not asked · Revisit when: the player asks.

## Open questions
- Which of the four "Frenzy" ids the Templar's 광분 is: the picker shows whatever the game sends, nothing to guess; check in a recording if the name looks wrong.
