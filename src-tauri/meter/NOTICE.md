# aion2-meter: origin and changes

This crate is the DPS meter core of AION 2 Companion. Most of it is taken from
**A2Tools DPS Meter** by taengu, licensed under the GNU General Public License v3.0:

- Repository: https://github.com/taengu/a2tools-dps-meter
- Commit: `e6d4f6bec042fd44fbb0a4c9c3bd3519f78f634f` (2026-10-21), plus upstream fixes taken since:
  `7a0ad04` (2026-10-22, "Parser: a hit into a shield is its value; a DoT tick into one counts", whole commit).
- License: GPL-3.0 (see `LICENSE` at the root of this repository)

Like A2Tools, it only reads a copy of the game's network traffic through Npcap (Windows)
or libpcap (Linux). It never reads or writes the game's memory or files, injects nothing
and sends nothing to the game or anywhere else.

## Files taken from A2Tools (`src-tauri/src/…` there)

`src/capture/`, `src/combat/`, `src/entity/`, `src/i18n/`, `src/clock.rs`, and the data in
`data/` (from `src/data/` there).

## Changes made for the companion (2026-10-21)

1. `capture/evidence_slice.rs` removed (A2Tools' fight upload feature); its `mod` line removed from `capture/mod.rs`.
2. The `desktop` and `online` cargo features are one feature here, `live`.
3. `combat/capture_dispatcher.rs`: the calls to A2Tools' packet log (`logging::logger::log_packet`) and
   share ring buffer (`share::ring::record`) are removed. Nothing is logged to disk or kept for upload.
4. `include_str!` paths to `data/` adjusted to this crate's layout. Tests: data paths adjusted, and the
   tests that looped over every language table loop over English only (the only names shipped here).
5. `supporters.rs` replaced by an empty stub (A2Tools downloads a supporter roster; the companion downloads nothing).
6. `platform/` cut down to what capture needs: which libpcap to load, the game-window check and whether it is in front
   (adapted from A2Tools' `platform/win32`, `platform/linux`, `platform/procfs.rs`). No Npcap installer.
   The window checks skip the app's own windows (their title is never read: that sends them a message and
   waits for the UI thread, which hung the app, 2026-10-24).
7. Data: English skill and NPC names only (`data/i18n/{skills,npcs}/en.json`); `servers.json` not included.
   `data/i18n/abnormals/en.json` (English buff names, the `SkillAbnormal` table) taken unchanged from upstream commit
   `b21b10c` (2026-11-21, v2.1.4) for the companion's buff uptimes (`src/buffs.rs`).
   `data/abnormals.json` updated from the same commit (adds `hidden`, the buffs the game never shows).
   `data/i18n/npcs/en.json` taken unchanged from upstream commit `e5e1d63` (2026-11-19): 5,643 more NPCs, among them
   Eternal Ludra Easy / Hard (2301038 / 2300290, maps 600081 / 600083) and their mini-bosses, which the older table lacked,
   so those fights were never bosses (2026-12-04, merged 2027-01-01).
   `skill_icons.json` added later (2026-10-21) for the skill icons; `snapshot.rs::skill_icon` follows A2Tools'
   `public/src/js/skillIcons.js` to name the icon on NCSOFT's CDN.
8. `combat/data_storage.rs` (2026-10-21): player-on-player hits, which the meter counts as party healing,
   are also recorded in a `pvp_ledger` (`PvpHits`, `note_pvp`, called first in `append_damage`'s
   friendly-action branch), with accessors `pvp_players`, `take_pvp_ledger` and `current_map_id`, and a
   test. What the meter counts is unchanged. The arena log reads them (`src/arena.rs`, `src/engine.rs`).
   Later: `pvp_ledger()`, a read-only copy for the kill history (`src/kills.rs`).
9. `capture/pcap_capturer.rs` (2026-10-24): `dropped()`, the count of packets thrown away because the parser
   fell behind, so the companion can say when its numbers miss some.
10. `combat/dps_calculator.rs` (2026-10-25): `world_boss_rows` (you, your party and Others from the HP lost) also
   applies to the Abyss's open-world bosses (`abyss_bosses.rs`), which the field-boss list leaves out; a test
   for it (`an_abyss_world_boss_shows_others_too`).
11. `capture/stream_processor.rs` (2026-10-26): `scan_embedded_bundles_for_identity` also hands each frame of
   a bundle inside another packet to `crate::tap::embedded` (the pet collection and the packet recorder).
12. `capture/stream_assembler.rs`, `combat/capture_dispatcher.rs` (2026-10-26): once the port is locked, each
   segment goes through `process_segment` with its TCP sequence number, which puts the segments back in
   stream order first (`capture/tcp_order.rs`, companion code): retransmissions read once, out-of-order
   segments wait for the missing one, at most 1 s. Before, they were appended as captured.
13. `combat/capture_dispatcher.rs` (2026-11-01): once the port is locked, every data segment of the game connection (both
    directions) also goes to the companion's `netstats::segment` (packet loss from TCP resends); nothing else changes.
14. `capture/pcap_capturer.rs` (2026-11-06): every TCP segment read also goes to the companion's `recorder::segment`,
    which keeps it only while a recording asks for the game's other connections; meanwhile `capture_filters` is all IPv4 TCP
    (the recorder keeps the game's own connections, the dispatcher only the game's stream). `platform/*` `window_detector`:
    `game_connections` (Windows: the game process's TCP connections from Windows' connection table; elsewhere none).
15. `combat/data_storage.rs`, `combat/dps_calculator.rs`, `entity/details_context.rs` (2026-11-10): casts per skill.
    `apply_damage` counts a direct hit as a new cast (`SkillCombatData::cast_count`) when the actor's last hit of that skill
    on any target was more than `CAST_GAP_MS` (400 ms) before (`Inner::last_skill_hit`, cleared on flush); the details
    sum it into `DetailSkillEntry::casts` (serde default 0). Nothing else changes.
16. `combat/data_storage.rs` (2026-12-17): `append_damage` hands every damage packet to the companion's `combat_activity::hit` (your hits and hits on you, for the skill squares' "in combat only"); nothing else changes.
17. `combat/data_storage.rs` (2027-01-01): while a Training Dummy run is armed or going (`dummy_run::is_active`), `append_damage` hands each hostile damage packet to the companion's `dummy_run::hit` (actor resolved to a summon's owner, its own time, crit and hit kinds), before the dummy DoT hold; and `dummy_ids` (new, read-only) lists the entities known as training dummies. Nothing else changes.
18. `entity/damage_packet.rs`, `capture/stream_processor.rs` (2027-01-01): the `04 38` record's whole switch value is kept on the packet (`set_switch_value`, `shard()` = bit 0x10: a Power Shard was used, the player's recording of 2027-01-01); `data_storage.rs`'s Training Dummy hook passes it on (`dummy_run::Hit.shard`). Nothing else reads it; parsing is unchanged.

## Written for the companion

`src/engine.rs` (starts the pipeline the way A2Tools' `app.rs` does; boss timers, Odyle energy, profile),
`src/snapshot.rs` (the DPS tab's view of an update), `src/arena.rs` (arena matches from the PvP ledger),
`src/recorder.rs` (packet recorder for diagnostics), `src/position.rs` (your position from map loads,
teleports and your own buffs), `src/cubes.rs` (hidden cubes in view and opened), `src/kills.rs` (your PvP kills and deaths, with
`DataStorage::pvp_ledger`, a read-only copy of the companion's PvP ledger),
`src/souls.rs` (your mob kills that gave soul points, and where the mob died),
`src/abyss_bosses.rs` (the Abyss's open-world bosses, for the Others row),
`src/pets.rs` (your pet collection, sent on entering the world), `src/genus.rs` (your Genus Insight lines, at the end of the same record), `src/gather.rs` (your gathering), `src/currencies.rs` (your currencies from the inventory), `src/roster.rs` (the arena's line-up), `src/cooldowns.rs` (your skills' cooldowns from your casts), `src/buff_timers.rs` (your timed buffs on now, from the abnormal records), `src/combat_activity.rs` (when you last dealt or took damage), `src/dummy_run.rs` (Training Dummy runs),
`src/capture/boss_map.rs` (the field bosses on a map you open: up, respawn time, an up boss's position), `src/capture/field_bosses.rs` (the field bosses by NPC code and world-map id),
`src/tap.rs` (all of them on A2Tools' frame tap), `src/capture/tcp_order.rs` (TCP segments in stream order), `src/netstats.rs` (packet loss),
`src/lib.rs`, `examples/smoke.rs`. Same license (GPL-3.0).

## Game data

Skill and NPC names are NCSOFT's, from the game client, as collected by A2Tools.
AION is a trademark of NCSOFT Corporation. This project is not affiliated with NCSOFT.
