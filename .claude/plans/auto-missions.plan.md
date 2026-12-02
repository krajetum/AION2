# Duties and season missions ticked by the game

Status: F1-F4 built; F5-F7 designed (F6 built separately, PR #211) · Design: auto-missions.design.md · Type: feature · Planned: 2026-12-02

## Problem
The player wants the companion to tick the daily duties and the season (weekly / seasonal) missions by itself when they are
done in game, saved like a manual tick. Missions and their rewards change now and then, so nothing may hang on a hand-kept list
where the game itself says it.

## Analysis
- **Today:** duties = the daily task "Duty Quests (Energy/Tickets)" (target 5, `src/domain/seed.ts:14`), ticked by hand; season
  missions = `src/domain/season.ts` (fixed `SEASONAL` / `WEEKLY` lists from the player's sheet, steps ticked by hand) and the
  weekly "Season Quests" tasks (`seed.ts`); auto-tracking exists only for map / boss / arena / PvP events (`triggers.ts`).
  The meter reads no quest or mission record.
- **Recording 2026-12-02 12:13:03 (`aion2-packets-1796209983.txt`), 5 duties accepted, 2 done and redeemed:**
  - `11 8d` accept: duty id u32 (2302010, 2302146, 2302124, 2302140, 2302113), `02`, instance u64 (429-433), then 5 rewards:
    item code u32, amount varint, `00`, chance u32 (1e8 = 100%: 100 / 50 / 33 / 25 / 10%), 4 zero bytes (930100001 = bound Kina:
    8,000 / 30,000 / 80,000 on the first). `20 8d`: `01`, a board slot u32 (1880…), duty id, instance (sent with it).
  - `10 8d` progress: instance u32, `00`, state u8 (2 active, 3 done), objective u8, count u32: 433 counted 1 → 20 (12:16:05-12:16:27),
    then state 3; 429 1/1 state 3 at 12:17:22 (a map event, `2e 92` "DaevaHunter_D1_1_MapEvent").
  - `0f 8d` redeem: `00 00`, instance u32, `02`… (429 at 12:17:17, 433 at 12:17:20).
  - `1c 8d` the whole board (on opening it, each accept and each redeem): accepted u32, redeemed today u32 (0 → 1 → 2), entry count
    u8 (20), then per duty: slot u32, duty id u32, instance u64 (0 = not taken), state u8 (1 available, 2 accepted, 3 done,
    4 redeemed), the 5 rewards; at the end the next refresh time twice (ms, 2026-12-03 08:00 UTC).
  - Names: only numbers (duty ids, item codes); no name table found yet.
  - Possibly season counters: `24 e3` with ids 20044 / 20048 / 20049 rising by 60 while killing mobs (to check).
- **Constraints:** passive capture only; new meter code in its own module (`src-tauri/meter`, not A2Tools' files); per character
  (`charFor`); a tick = normal undoable progress (`autoTick`); times from the game never compared with `===`.
- **Decisions (2026-12-02):** the duty task counts a duty when it is **redeemed** (state 4); shown as today: the daily task with its
  ×5 (no separate panel); season missions in the same plan, after a recording of them.
- **Duty vs commands (the player, 2026-12-02):** both show purple in game. Duties = at most 5 redeemed a day (the recording's board).
  Commands = Abyss and non-Abyss, bought from a merchant with a weekly purchase limit, never expire (can be stacked and done any
  time): what counts is the **purchase**, on the weekly tasks "Abyss Command Stones (Abyss Command Merchant)" / "Command Algard
  Quest Scroll (Command Merchant)" (`seed.ts:48-49`, to confirm). Next recording: 2 Abyss + 2 non-Abyss commands bought, then done.
- **Kina bar (the player, 2026-12-02):** every map but Abyss / dungeons / PvP; at 1M a toast and the task ticked. Order: the
  Abyss commands recording, then build F1-F4 and test them in beta; season missions after.
- **Duty rewards (the player, 2026-12-02):** kept per character and week (this + the last 4), shown under the Duty task. At each
  redeem the game sends the bag's changed stacks with the `0f 8d` (`1b 56`, new amounts): 2nd redeem = +1,000 of 930100023 and
  +2,500 Abyss Points (AP not in the duty's reward list: a fixed reward); 1st = 503700033 ×1 and bound Kina. Gains = new − last
  known amount, so the meter must know the amount before (login inventory `11 56`).

- **Recording 2026-12-02 12:30:49 (`aion2-packets-1796211049.txt`), commands:** one purchase at 12:31:08: `03 8c` (merchant
  buy, `fd99e30d` ×2) and the bag gains item 532360075 ×2 (the command scroll, `1b 56`; bound Kina paid); merchant windows `41 e2`
  / `43 e2` (ids 33172 and 26771). Scroll used (`13 56`) → `11 8d` accept like a duty but with the scroll's code where a duty has 0
  (instances 434, 435: one numbering with the duties); rerolls `14 8d` (count 1-3, a new command id each, bound Kina each);
  progress `10 8d` 435: 1 → 25, state 3 at 12:33:19; redeem `0f 8d` at 12:33:24. With each redeem a `84 56` counter: 400100300
  for duties (135 → 136), 400100400 for commands (161): a duty and a command can be told apart at the redeem too.

- **Season missions (recordings 2026-12-02 13:55:23 `1796216123` Nightmare run + 4 redeems, 13:58:54 `1796216334` 10 Abyss mobs,
  with before/after screenshots):**
  - `84 56` a counter: `<n u8>` then n × (`id u32`, `value u32` absolute, `ms u64`, `steps done u8`). 10 mobs: 240211100 (weekly
    Purify Reshanta) 1 → 10 (screen 0/200 → 10/200), 240111200 (season Wandering Wraith) 4,885 → 4,894 steps done 1 (screen
    Step 2/3), 240111500 (Coins to Make Me Shine) 301,530 steps done 2 (screen 301,530, Step 3/4). Other counters ride along
    (411…, 820…, 920…: not missions).
  - `83 56` at login: the whole table, `<count varint>` (c0 12) then 17-byte entries as above (~2,370, ids 100…3615 million).
  - `86 56` a redeem: `00 00 <mission id u32> 01`; with it `84 56` 220000100 = the week's season trophies (90 → 280 → 610 → 810, the
    window's bar) and the coin item 930100019 in `1b 56`.
  - Ids `24 T C NN 00`: T tab (0 Abyss, 1 Arena, 2 Transcendence, 3 Nightmare, 4 Challenge), C 1 season / 2 weekly, NN = the card's
    order in the window (Abyss season 2401110-1117 = Peering … Artifact Assault; Nightmare weekly 2432108 Collecting Dream (600),
    2432109 3 Minutes, 2432110 Buster, 2432111 Eternal Rest; Nightmare season 2431108-1114). Arena / Challenge to confirm.
  - No names, targets or rewards in the traffic; none found online. Whether the next season reuses the ids: unknown.
- **Decisions (2026-12-02, season):** cards named by tab + position ("Abyss · Season · card 3"), value and steps from the game,
  nothing to type (a name only if the player adds one); shown on the Season page (weekly / season like the game); one more
  recording advancing an Arena or Challenge mission before planning F5.
- **Recording 14:16:36 (`1796217396`, an arena match lost, 14:22):** 241210800 (weekly Steady Efforts, participate 3) 0 → 1 at
  303 s, 241210900 (Me, Beyond Myself, win 1) stays 0: the scheme holds on Arena; Arena season 2411114-1118 (5 cards), Challenge
  in the login table (season 2441112-1118, weekly 2442108-1117). Weekly cards' NN starts at 08 on Arena and Nightmare.
- **Season totals (the player, 14:22):** season points (trophies), coins, AP and items (sync stones, abyss stones …) of doing every
  weekly and season card: separate and together; from the season's start / from now to its end (weeks left) / done so far,
  updated each week; replaces today's Season page and the weekly "Season Quests" tasks; the other weekly tasks stay.
  Rewards come from the player's screenshots per season, transcribed into a bundled file (nothing typed in the app).
- **Weekly priorities (the player, 14:22):** a Must / Recommended / Optional tag per task and per goal: Odyle craft (16 per server,
  4 per character) and buy (same) must; Abyss commands Grey / Green must, Blue recommended, Gold optional; soul crystals 1,000,
  Soul Codex ×3, Lesser Abyssal Manastone / Soulstone ×50, Dimensional Merit Chests, Silver Medal optional; Potential Stone ×2
  must, more optional. To automate later, each after its recording: Daily Dungeon 14 a week, Ludra kill 1, 3 h in Outer Reshanta,
  Corroded Decontamination Facility (`weekly-corroded-event`, already a task), Odyle craft / buy, the purchases, Substance Morph.
  Order: the Season page first, then the weekly tasks in groups.
- **Decisions (2026-12-02 15:15):** the "Season Quests" weekly tasks removed; a season without data shows cards by position;
  weekly totals count every week left with all steps; rewards = trophies, coins and AP only (items left out); numbers checked by the player.

## Features to implement
- [ ] **F1. Duties redeemed tick the daily task** (M) — meter: read `1c 8d` (redeemed today) and `0f 8d` / `10 8d`; app: the duty
  task's count = the game's redeemed-today count for the played character (never lower than the player's own ticks).
  - Acceptance (EARS):
    - WHEN a duty is redeemed in game THE duty task SHALL count it for the played character, saved and undoable.
    - THE count SHALL follow the game's own number (no double count after a restart or a resend of the board).
    - IF the meter is off or the board is never sent THEN the task SHALL stay as the player ticks it.
  - Tests: `cargo test` on this recording's frames; `npm test` on the count → task rule.
  - Depends on: none
- [ ] **F2. Duty rewards per week** (M) — every redeem's gains per character and week, this + the last 4, under the Duty task.
  - Acceptance (EARS): WHEN a duty or command is redeemed THE app SHALL add what it gave (currencies as the bag changed, listed
    items) to that character's week, once; THE app SHALL keep this week and the last 4.
  - Depends on: F1
- [ ] **F3. Commands bought** (S) — a command scroll bought steps its weekly task: Abyss (`weekly-30`) Grey / Green / Blue / Gold, 5
  each a week; non-Abyss (`weekly-31`) 12 a week (the player, 2026-12-02). Recording 12:54:05: one purchase of the 4 Abyss rarities.
  - Acceptance (EARS): WHEN a command scroll is bought with the companion running THE matching goal SHALL step by the count bought;
    purchases while it was off SHALL stay to the player (the merchant sends no "bought this week").
  - Depends on: F1
- [ ] **F4. Open-world Kina bar** (S) — the game's daily mob-Kina counter `a6 ff` (rises with field kills, none in the Abyss) as a
  bar on "Pet/Kina Farm" (`daily-2`) toward 1,000,000; at the cap a toast "Kina cap reached" and the task ticked.
  - Acceptance (EARS): WHILE in game THE bar SHALL show the game's count for the character played; WHEN it reaches 1,000,000 THE
    app SHALL toast once and tick the task; AFTER the game's daily refresh THE bar SHALL start from 0.
  - Depends on: F1
- [ ] **F5a. Season mission counters from the meter** (M) — `missions.rs` (companion code): the login table `83 56`, live counters
  `84 56` (n × id, value, ms, steps done) and redeems `86 56`, kept only for ids 240,000,000-249,999,999 and 220,000,100 (the week's
  trophies), tagged with the profile like the board; snapshot field `season`.
  - Acceptance (EARS):
    - WHEN the character enters the world THE meter SHALL send every season mission's value and steps done from the login table.
    - WHEN a counter changes in game THE meter SHALL send its new value within one update.
    - WHEN a mission is redeemed THE meter SHALL send the redeem (mission id, time), once.
  - Tests: cargo on the recorded frames (13:55 login table, 13:58 10-mob counters, 13:55 redeems, 14:16 arena counter).
  - Depends on: none
- [ ] **F5b. Season 1 data bundled** (S) — `src/assets/season-missions.json` from `season1-rewards.md`: per tab (Abyss, Arena,
  Transcendence, Nightmare, Challenge) × Weekly / Season × card in window order: name, steps (target, trophies, coins, AP); each card's own 9-digit id (design ADR-8: weekly cards are not
  in id order); "K" values as shown, the sheet's exact totals where they differ (the file says which).
  - Acceptance (EARS): THE app SHALL map each counter id to its card by tab, cadence and position; IF an id has no card in the data
    THEN THE card SHALL show by position ("Abyss · Season · card 3") with the game's value and steps, outside the totals.
  - Tests: npm test "every card's id and steps from the data", "an unknown id by position".
  - Depends on: none
- [ ] **F5c. The Season page from the game** (L) — replaces today's page (`season.ts` lists, steps ticked by hand): the game's 5 tabs,
  Weekly / Season, each card with its value / target, step n/m, collected or ready to collect; per character (the selected one,
  saved per character name like the wallets, so it shows out of game too). Totals of trophies, Season Oath Coins and AP, weekly and
  season apart and together: whole season (season steps + the weekly sum × the season's weeks), done (redeemed), still possible
  (season steps not redeemed + this week's weekly steps not redeemed + the weekly sum × the weeks left after this one, to
  `SEASON.end` in `config.ts`, TO VERIFY).
  - Acceptance (EARS):
    - WHILE in game THE page SHALL show each card's value and steps as the game sends them, without ticks by hand.
    - WHEN a mission is redeemed THE totals "done" SHALL grow by its step's rewards and "still possible" shrink by them.
    - WHEN the weekly reset passes THE weekly cards SHALL start again and "still possible" lose one week.
    - IF the meter never saw the character THEN THE page SHALL say so (the last data kept, with its time).
  - Tests: npm test on the totals (season, done, still possible; a week passing; a redeem), on keeping per character; browser check
    with a demo season in the demo meter (labelled).
  - Depends on: F5a, F5b
- [ ] **F5d. The old season tracking removed** (S) — the weekly "Season Quests" tasks (seed) removed from saves once (seed patch),
  today's Season page's lists and hand ticks (`season.ts` SEASONAL / WEEKLY, `SeasonProgress`) replaced; the other weekly tasks stay.
  - Acceptance (EARS): WHEN an older save loads THE "Season Quests" tasks SHALL be removed once and the other weekly tasks kept.
  - Tests: npm test "seed v6 removes Season Quests, keeps the rest".
  - Depends on: F5c

- [ ] **F6. Follow the played character** (S) — a tick under the sidebar's Character select (the player, 2026-12-02 14:29: "Add"
  then "Switch" by hand each time is annoying; ticks already go to the played character, only the view stays): when on, the view
  switches to the character the game says you play (`App.svelte` `detected`, today offered only); a setting saved in `settings`.
  - Acceptance (EARS):
    - WHILE the tick is on WHEN the meter's profile names a character in the list THE app SHALL show that character's tasks.
    - WHILE the tick is on WHEN the played character is not in the list THE app SHALL offer "Add" as today (never adds silently).
    - WHILE the tick is off THE app SHALL offer "Switch" as today.
  - Where: `domain/types.ts` / `save-file.ts` (setting, default off), `ui/App.svelte` (tick + effect).
  - Tests: an `npm test` case on the setting's default / normalize; browser check of the tick and the switch with the demo meter.
  - Depends on: none

- [ ] **F7. Weekly priorities** (S) — a Must / Recommended / Optional tag per weekly task and per goal (the player's list in Analysis),
  optional ones dimmed; set in Edit tasks; the seed's defaults from that list.
  - Acceptance (EARS): THE weekly list SHALL show each task's and goal's tag; WHEN the player changes a tag THE app SHALL keep it.
  - Tests: npm test on the seed defaults and the saved tag; browser check of the badges.
  - Depends on: none

## Deferred
- **D1. A duties panel** (today's board with progress and rewards) · Why later: the player wants the ×5 task only · Revisit when: a name table exists.

## Open questions
- Commands: how a purchase shows (a merchant buy, an item, a board like the duties'), the weekly limit per kind.
- Whether season 2 reuses the id scheme and bases (`24 T C NN 00`): checked after the change (a login recording + screenshots).
- Whether a redeem changes a counter's "steps done" in a later `84 56` or only at the next login (13:55: only `86 56` came).
- `SEASON.end` (config.ts, TO VERIFY): the season's last day for "still possible".
- When the game sends `1c 8d` without opening the board (login?) — not needed for F1 (redeems always resend it).
