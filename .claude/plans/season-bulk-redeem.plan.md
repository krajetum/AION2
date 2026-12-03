# Season quests: "Collect All Rewards" isn't counted

Status: built · Type: bug · Planned: 2026-12-03

## Problem
The player redeems season quest steps with the game's "Collect All Rewards" (one per tab); the Season page keeps the old steps and "Ready"
(screenshots 2026-12-03 16:31 and 21:21: Abyss, Nightmare, Transcendence, Challenge).

## Analysis
- **Today:** `src-tauri/meter/src/missions.rs` reads `86 56 00 00 <mission u32> 01` (one step redeemed, +1) and `84 56` counters; nothing else.
- **Root cause (recording 2026-12-03 21:19, `aion2-packets-1796329182.txt`):** "Collect All Rewards" sends no `86 56` and no `84 56`
  for the cards: one `8a 56` per tab, body
  `00 00 04 <tab u32> 00 01 <tab u32> 00 <n u8> n × (<mission u32> <steps redeemed u8>)` (15 + 5n bytes),
  `<tab>` = 24020(T+1)11 (240200111 Abyss, 240200311 Transcendence, 240200411 Nightmare, 240200511 Challenge),
  `<steps>` = the card's steps redeemed now (absolute, not +1; the game's window shows the next step, "5/10" = 4 redeemed):
  Challenge 244210900 → 10 (Shooting 2 → 10), 244211000 → 4 (Baptism 2 → 4), 244211100 → 2, 244211700 → 1 (Festival 0 → 1);
  Nightmare 243210700 → 1 (Friends With a Story); Transcendence 242211200 → 1 (Time to Go Home); Abyss 240211500 → 1, 240211600 → 1.
- **Second recording (2026-12-03 21:40, `aion2-packets-1796330442.txt`):** Challenge 244211000 → 5 (Baptism, was 4), 244211700 → 2
  (Festival, was 1): the value is the absolute count, not the number collected now. Abyss 240211200, 240211300, 240211700 → 1
  (three step-1 cards collected; which names isn't settled: Dominator likely 240211700).
- **Ids the recording settles** (the game's windows before / after, the player's screenshots):
  - 244211100 = Pride of Asmodae (2 redeemed; the app showed it as "Extraordinary Deeds 13/1 Ready"), not Extraordinary Deeds.
  - 242211200 = Time to Go Home (confirmed).
  - {240211500, 240211600} = {Down to the Last One, Land Grabs} (both got 1; order not known): Argo is not 240211500.
- **Constraints:** passive capture only; `missions.rs` is ours (not A2Tools'); fixture-based test like the others.
- **Decisions:** the player sent the recording to fix it (2026-12-03).

## Features to implement
- [x] **F1. Read `8a 56`** (S) — each entry sets that card's steps to the value sent (absolute), owned like the other season counters.
  - Acceptance (EARS):
    - WHEN the game sends `8a 56` THE meter SHALL set each listed season card's steps redeemed to the value sent.
    - IF the body's length isn't 15 + 5n THEN THE meter SHALL ignore it.
    - THE value SHALL stay as the game's next `84 56` / `83 56` says (later counters win).
  - Where: `src-tauri/meter/src/missions.rs` (+ the fixture `missions_frames.hex` or a hand-written frame from the recording)
  - Tests: `cargo test -p aion2-meter` "collect all sets each card's steps" (the four Challenge entries of the recording).
- [x] **F2. Ids** (S) — `season-missions.json`: Pride of Asmodae 244211100 and Daeva of Extraordinary Deeds 244211500, both confirmed
  (the 21:40 collect-all set 244211500 to 2: 3 bosses against steps of 1/3/5). The Abyss ids stay as they were (to confirm).
  - Tests: `src/domain/season.test.ts` "ids from the collect-all recordings (2026-12-03)".

## Deferred
None.

## Open questions
- The Abyss weekly ids: collect-alls set 240211500 + 240211600 (21:19) and 240211200 + 240211300 + 240211700 (21:40) to 1;
  which card each is needs the Abyss window before a collect-all.
