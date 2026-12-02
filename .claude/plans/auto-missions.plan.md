# Duties and season missions ticked by the game

Status: draft (duties analysed; season missions waiting for a recording) · Type: feature · Planned: 2026-12-02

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

## Features to implement
- [ ] **F1. Duties redeemed tick the daily task** (M) — meter: read `1c 8d` (redeemed today) and `0f 8d` / `10 8d`; app: the duty
  task's count = the game's redeemed-today count for the played character (never lower than the player's own ticks).
  - Acceptance (EARS):
    - WHEN a duty is redeemed in game THE duty task SHALL count it for the played character, saved and undoable.
    - THE count SHALL follow the game's own number (no double count after a restart or a resend of the board).
    - IF the meter is off or the board is never sent THEN the task SHALL stay as the player ticks it.
  - Tests: `cargo test` on this recording's frames; `npm test` on the count → task rule.
  - Depends on: none
- [ ] **F2. Duty rewards per week** (M) — every redeem's gains (item code, amount) per character and week, this + the last 4,
  under the Duty task; names where known (currencies, recipes.json), else the code.
- [ ] **F3. Commands bought** — after the commands recording.
- [ ] **F4. Open-world Kina bar** (M) — the daily task "Pet/Kina Farm": a bar of bound Kina farmed from mobs today, toward the
  1,000,000 daily cap, per character; counted = bound Kina gains (930100001, `currencies.rs` like `ap_gains`, with the map) tied
  to a kill of yours (as `takeApGains`' mobs), on every map except the Abyss (20, 23), dungeons (600000-699999) and PvP
  (Battlefield 62, arenas); since the daily reset. At the cap: a toast "Kina cap reached" and the task ticks itself.
  - Recording 12:30:49: kills gave +303, +106, +60, +254 bound Kina, each `1b 56` right after the kill.
- [ ] **F5. Season missions** — after the season recording (not in this round: the player tests F1-F4 in beta first).

## Deferred
- **D1. A duties panel** (today's board with progress and rewards) · Why later: the player wants the ×5 task only · Revisit when: a name table exists.

## Open questions
- Commands: how a purchase shows (a merchant buy, an item, a board like the duties'), the weekly limit per kind.
- Season missions: a recording advancing a weekly and a seasonal mission step and redeeming one in the Season window, with times.
- When the game sends `1c 8d` without opening the board (login?) — not needed for F1 (redeems always resend it).
