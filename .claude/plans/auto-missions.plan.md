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

## Features to implement
- [ ] **F1. Duties redeemed tick the daily task** (M) — meter: read `1c 8d` (redeemed today) and `0f 8d` / `10 8d`; app: the duty
  task's count = the game's redeemed-today count for the played character (never lower than the player's own ticks).
  - Acceptance (EARS):
    - WHEN a duty is redeemed in game THE duty task SHALL count it for the played character, saved and undoable.
    - THE count SHALL follow the game's own number (no double count after a restart or a resend of the board).
    - IF the meter is off or the board is never sent THEN the task SHALL stay as the player ticks it.
  - Tests: `cargo test` on this recording's frames; `npm test` on the count → task rule.
  - Depends on: none
- [ ] **F2. Season missions** — after the recording (Open questions).

## Deferred
- **D1. A duties panel** (today's board with progress and rewards) · Why later: the player wants the ×5 task only · Revisit when: a name table exists.

## Open questions
- Season missions: a recording advancing a weekly and a seasonal mission step and redeeming one in the Season window, with times.
- When the game sends `1c 8d` without opening the board (login?) — not needed for F1 (redeems always resend it).
