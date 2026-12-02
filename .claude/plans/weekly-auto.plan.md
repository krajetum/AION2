# Weekly tasks ticked by the game

Status: built · Design: weekly-auto.design.md · Type: feature · Planned: 2026-12-02

## Problem
Only the command purchases tick a weekly task by themselves today. The player wants the shops (Wind Breeze, Abyss, Nightmare),
the instanced runs (Nightmare, Ascension Trial, Shugo Festival, Daily Dungeon) and the tickets left ticked and shown from the game
too, like the duties and the Season page; Morph crafts and the Chaotic Outer Reshanta time after the recordings they still need.

## Analysis
- **Today:** weekly tasks in `src/domain/seed.ts` (Content: Daily Dungeon, Ascension Trial, Shugo Keys, Odyle Energy, Nightmare
  Tickets, Chaotic Outer Reshanta …; Buy: Odyle Energy (Wind Breeze Shop) Server 16 / Character 4, Soul Crystal (Wind Breeze Shop)
  1000, Soul Codex (Nightmare Shop) 3, Soul Codex Reset (Nightmare Shop) 3, Potential Stone (Abyss Shop) Must 2 + Extra 1, Lesser
  Abyssal Manastone / Soulstone 50; Morph: Odyle Energy, Merit Chests, Silver Medals). The game ticks only the command tasks
  (`src/domain/missions.ts` `COMMAND_GOODS` / `purchaseSteps`, `app/missions.ts` `takeMissions`, meter `missions.rs` `03 8c`);
  duties and the Kina cap are daily. Auto ticks are undoable progress, said by `main.ts` `tickedByGame` (channel `auto`).
- **Recordings (2026-12-02, the player's; uploads of this session):** 15:49:08 Morph + Wind Breeze (`1796222948`), 15:53:22 shops
  + a Nightmare run (`1796223202`), 15:59:10 Ascension Trial + Shugo Festival (`1796223550`, Randronirk), 16:00:10 another
  player's Shugo run (`1796223610`), 16:23:17 Daily Dungeon (`1796224997`), 17:44:53 entering Chaotic Outer Reshanta (`1796229893`).
- **Wind Breeze shop — solved:** a purchase = `8c 56 00 00 <goods u32> <count u32>` and `8f 56 <goods u32> <bought this week
  u32> <ms u64>` (the week's total: 1, then 12 after a batch of 11); opening the shop = `8e 56 00 00 <n u8> n × (<goods u32>
  <bought this week u32> <ms u64>)` (the 5 Soul Crystals bought at 15:52 listed as 5 at 15:53). Goods 1210 / 1209 = Odyle Energy
  (1210 rose to 12: the Server goal, 16; 1209 = the Character goal, 4: to confirm), 1172 = Soul Crystal.
- **Abyss / Nightmare shops — likely:** a purchase = `09 8c 00 06 <merchant u32> <n u8> n × (<goods u32> <count u32>)`; opening
  = `07 8c 00 00 <merchant u32> <n u8> n × (<goods u32> <bought this week u32>) <ms u64>`, only the goods bought this week (the
  Potential Stone appeared after its purchase; seen growing once). Merchant 989,489 (Abyss): 0x1ddce259 Potential Stone,
  0x1ddce245 Lesser Abyssal Manastone, 0x1ddce244 Lesser Abyssal Soulstone; merchant 989,491 (Nightmare): 0x1dec248f Soul Codex.
- **Morph — to confirm:** `87 8d` start / `8b 8d` result `00 00 01 <recipe u32> 50 05 <recipe u32> <qty u32> …`: after the
  week's first craft of 32070001 (Morph Odyle, server) a 1 in one u32, of 32070002 (character) a 1 in the next; `8f 8d` on opening
  the window: (recipe, count) pairs, 32070001 at 0 before the craft. One craft each: a week's total or the craft's own count?
- **Runs:** `2e 92 <event u32> <len u8> <name>` starts a run, `2d 92 <event u32> …` with state 3 ends it. Names: Nightmare
  `BossChallenge_MapEvent`; Ascension Trial `Dungeon_Awaken_*_MapEvent` (+ `_Sub_`); Shugo Festival `SF_*_D_MapEvent` (+
  `_Prepare_`; the season counter rose at the run's end, 16:06:17); Daily Dungeon `DungeonWave_*` / `Dungeon_Daily_*`.
- **Tickets left:** Nightmare = item 530716060 in the bag (`11 56` at login, `1b 56` on use: 10 left after the 15:55:51 run's
  `13 56`). Shugo keys: Randronirk holds 21 of 530116010 (the player's 21 keys), but the other player's 530116010 didn't move over
  a Shugo run: not sure. Ascension Trial: no item used in the run.
- **Chaotic Outer Reshanta:** entering map 23 the game sent `0c 61 00 01 0d 00 00 00 <ms u64 10,800,000> 03` = 3 h, the time
  left (the player: 3 h shown, the week's first entry) and `09 61 <u32 661>` (zero everywhere else: unknown).
- **Constraints:** passive capture only; new meter code in `missions.rs` (companion code), not A2Tools' files; per character
  played (`latest(profile)`, nothing owned between `11 56` and `33 36`); ticks as undoable progress (`app/progress.ts`), said by
  `tickedByGame`; tasks by seed name (ids differ in older saves); no invented times; game times never compared with `===`.
- **Decisions (2026-12-02):**
  - Tickets: show what is left and count the runs done this week (the player: "rimasti + run fatte").
  - Order: shops and runs first (+ Nightmare tickets left); Morph and Chaotic after their recordings.
  - Chaotic: the 3 h sent at entry is the time left (the player saw 3 h).
  - Purchases made while the companion was off: caught up when the shop is opened (its list holds the week's totals).
  - Shugo (the player, design round): a run moves the season quest; then a key (3 a day, at most 21 held, carried over, no expiry)
    redeems its rewards: "Shugo Keys" counts the keys used, not the runs. Goals: Daily Dungeon 14, Nightmare 14, Shugo 21, Ascension 3.

## Features to implement
Ordered: implement top to bottom.

- [ ] **F1. Shop purchases tick the Buy tasks** (M) — Wind Breeze (`8c 56` / `8f 56`, the list `8e 56`) and the Abyss / Nightmare
  merchants (`09 8c`, the list `07 8c`) → the matching Buy task's goal set to the week's total bought (never below the player's
  own count), by a goods table in `domain/missions.ts` next to `COMMAND_GOODS`.
  - Acceptance (EARS):
    - WHEN an item of the table is bought THE matching task goal SHALL show the week's total for the character played, undoable.
    - WHEN the shop's list is opened THE goals SHALL catch up to the totals it lists (purchases made with the companion off).
    - THE count SHALL never fall below what the player ticked, nor count one purchase twice (a resend, a restart).
    - IF a goods id is not in the table THEN nothing SHALL change.
  - Where: `src-tauri/meter/src/missions.rs` (+ snapshot types), `src/domain/missions.ts`, `src/app/missions.ts`.
  - Tests: cargo on the 15:49 and 15:53 frames (`8c 56`, `8f 56`, `8e 56`, `09 8c`, `07 8c`); npm "a Wind Breeze purchase sets
    the goal to the week's total", "the shop list catches up", "not below the player's count", "unknown goods ignored".
  - Depends on: none
- [ ] **F2. Runs counted** (M) — a run's end (`2d 92` state 3 for an event its `2e 92` named) counts on its weekly task: Nightmare
  → "Nightmare Tickets", `Dungeon_Awaken_` → "Ascension Trial", `DungeonWave_` / `Dungeon_Daily_` → "Daily Dungeon"
  (Shugo runs: the season quest, not a task); `_Sub_` / `_Prepare_` events never count; seed v7 goals where none: Daily Dungeon
  14, Nightmare Tickets 14, Shugo Keys 21, Ascension Trial 3.
  - Acceptance (EARS):
    - WHEN a run of those kinds ends THE matching task SHALL count one run for the character played, once, undoable.
    - IF a run is left before its end THEN nothing SHALL be counted.
    - THE week's count SHALL start again at the weekly reset (the app's own reset).
  - Where: `missions.rs` (`2e 92`, `2d 92`), `domain/missions.ts` (event name → task), `app/missions.ts`, `seed.ts` v7.
  - Tests: cargo "a run's start and end" (15:53 Nightmare, 15:59 Ascension, 16:00 Shugo, 16:23 Daily Dungeon frames); npm "each
    kind counts its task once", "Sub / Prepare events ignored", "a resent end counts once".
  - Depends on: none
- [ ] **F3. Tickets and keys left** (S) — the bag's 530716060 (Nightmare tickets) and 530116010 (Shugo keys, to confirm) shown
  as "N left" on their tasks; a drop of the keys' stack = keys used, counted on "Shugo Keys".
  - Acceptance (EARS): WHILE the meter has read the character's bag THE task SHALL show the tickets left; WHEN one is used THE
    number SHALL drop within one update; IF none was read THEN nothing SHALL be shown.
  - Where: `currencies.rs` (code kept) or `missions.rs`, `domain/missions.ts`, `TaskRow.svelte`.
  - Tests: cargo on the 15:53 `1b 56` (10 left); npm on keeping per name; browser check of the line.
  - Depends on: F2

## Deferred
- **D1. Morph crafts** (built 2026-12-02 after the 18:4x recordings) — tick "Odyle Energy" (Morph) Server / Character from `8b 8d` / `8f 8d` · Why later: one craft each can't
  tell a week's total from the craft's count · Revisit when: a recording with two crafts of the same Morph recipe (and the window
  reopened between them), with the counts the window shows.
- **D2. Chaotic Outer Reshanta time left** (built 2026-12-02: a countdown while inside, the player's rule) — "N h M m left" on its task from `0c 61` · Why later: one entry only (3 h, the
  week's first) · Revisit when: a recording entering map 23 again after some time spent there, with the time the game shows.
- **D3. Ascension Trial tickets left** · Why later: no item seen consumed by the run · Revisit when: a recording of one run
  with the tickets the game shows before and after.

## Open questions
- Wind Breeze goods 1209 = the Character goal of Odyle Energy (1210 = Server): confirm in game.
- The Abyss / Nightmare list (`07 8c`): the week's total (seen growing once).
- Soul Codex Reset (Nightmare Shop): its goods id (not bought in the recordings).
- Ascension Trial's and Shugo Festival's weekly targets for the task goals (Daily Dungeon 14, Nightmare 14 carried over).
- `09 61` (661 in map 23, 0 elsewhere): unknown.
