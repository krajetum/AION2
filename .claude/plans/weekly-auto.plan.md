# Weekly tasks ticked by the game

Status: analysis (recordings in, interview not started) · Type: feature · Planned: 2026-12-02

## Problem
The player wants the weekly tasks outside the Season window ticked by the game too: purchases (Wind Breeze, Abyss and Nightmare
shops), Morph crafts, Nightmare runs, Ascension Trial, Shugo Festival, Daily Dungeon, Outer Reshanta time, Ludra / Corroded kills.

## Analysis
- **Recordings 2026-12-02 (the player's notes):** 15:49:08 `1796222948` Morph Odyle (server 1/16, then character 1/4) and Wind
  Breeze purchases; 15:53:22 `1796223202` Potential Stone, manastone, soulstone, a Nightmare run (15:54:57-15:56:04, a ticket used),
  Soul Codex 15:57; 15:59:10 `1796223550` Ascension Trial (15:59-16:01, a ticket) and Shugo Festival (16:01-16:06, a key; the PC
  crashed before the end; the two files sent are the same recording).
- **Morph craft:** `87 8d` start / `8b 8d` result, recipe id u32 after `00 00 01`: 32070001 = Morph Odyle per server, 32070002 =
  per character (15:49:30 / 15:49:36); `8f 8d` (1,210 bytes) on opening the Morph window: the recipes with counts (to decode: this
  week's crafts per recipe, so crafts made while the companion was off may be read there).
- **Wind Breeze shop:** `8c 56` a purchase `00 00 <goods u32> <count u32>`; `8f 56` `<goods u32> <bought this week u32> <ms>` (the
  week's total: 1 then 12 after a batch of 11); `8e 56` on opening the shop: every goods with this week's total. Goods 1210 / 1209 =
  Odyle Energy (the player: 1 per server, 1 per character, then the full batch), 1172 = Soul Crystal (5).
- **Abyss / Nightmare shops:** `09 8c` a purchase `00 06 <merchant u32> <n> (<goods u32> <count u32>)×n`: merchant 989,489
  (0x0f1b31) goods 0x1ddce259 = Potential Stone (15:53:33), 0x1ddce245 = Lesser Abyssal Manastone (15:54:04, the player: bought first),
  0x1ddce244 = Soulstone (15:54:06); merchant 989,491 (0x0f1b33) goods 0x1dec248f = Soul Codex (15:57:22). `07 8c` on opening:
  the merchant's goods with counts (to decode: this week's total?). The command merchants used `03 8c` (part 1).
- **Instanced content:** each run starts with `2e 92` naming its map event and ends with `2d 92` state 3: Nightmare
  "BossChallenge_MapEvent" (15:54:57 → 15:56:04, `13 56` a ticket used 15:55:51), Ascension Trial
  "Dungeon_Awaken_001_04_MapEvent" (15:59:30 → 16:01:25), Shugo Festival "SF_Masquerade_01_D_MapEvent" (16:03:01, end not
  recorded). Remaining tickets / keys: not found yet (item counts or a counter; the `44x` counters at login look like achievements).
- **Daily Dungeon (recording 16:23:17 `1796224997`, two different runs, 14 a week):** "DungeonWave_0001_MapEvent" (+ its
  "_Sub_") 16:23:59 → `2d 92` state 3 16:24:57, "Dungeon_Daily_0002_MapEvent" 16:25:39 → state 3 16:26:08: the variants have
  two name families (`DungeonWave_`, `Dungeon_Daily_`); no `13 56` item use seen (entries, not tickets).
- **Already in the app:** dungeon map ids (600000-699999) and Outer Reshanta (23) for Daily Dungeon / time spent; boss kills from the
  DPS meter for Ludra and Corroded (the player: "take them from the DPS meter when we kill it").

## Open questions
- Shugo Festival's end: another player's run (16:00:10 `1796223610`) starts "SF_TrapBoard_01_D_MapEvent" at 16:03:00 (a
  different board from the player's Masquerade) and goes back to the world with a login at 16:06:28, no `2d 92` state 3 seen: a run
  may count at its start (a key is used then), to confirm with the key count.
- `8f 8d`, `8e 56`, `07 8c` lists: which field is this week's count (an opening with known counts).
- Ticket / key counts left (Nightmare 14 a week carried over, 2 a day; Shugo keys 21, 3 a day; Ascension Trial).
