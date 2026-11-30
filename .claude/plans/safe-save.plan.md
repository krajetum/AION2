# Safe saves: data.json never lost when the app is closed mid-save

Status: ready for implementation · Type: bug · Planned: 2026-11-30

## Problem
After switching between beta and stable (an update closes the app) the player found the app reset: settings gone, the
static gone on his side (still listed on the Worker as an offline member under his old install id). 2026-11-30.

## Analysis
- **Today:** `src/infra/storage.ts` saves through tauri-plugin-store 2.5.0: `Store::save` = `fs::write(path, bytes)`
  (truncates, then writes: a kill mid-write leaves an empty or cut file); on load the plugin ignores a read or parse error
  (`let _ = store_inner.load()`), so `store.get("data")` is undefined → `defaultData()` (a new `install` id, no guild) →
  the next save writes the defaults over the old file. `src/infra/fights.ts` (fights.json, the DPS Log) the same way.
- **Root cause:** non-atomic writes + an unreadable file silently taken as "no save". The updater closing the app while
  it saves (updates on open, beta ↔ stable) is the likely trigger. Beta and stable share the identifier and data folder.
- **Constraints:** no new dependency (std only in Rust); the files keep their shape (`{ "data": … }`,
  `{ "fights", "format" }`, fights compact) so older versions and `telemetry.rs` still read them; layers unchanged.
- **Decisions (2026-11-30):** safe save + a backup of the last good file + an unreadable file restored from the backup,
  never overwritten with defaults; the DPS Log's file the same way. Static: the player gets Leader back from his officer
  (no Worker change).

## Features to implement
- [x] **F1. Atomic save with a backup, and a careful load** (M) — `src-tauri/src/savefile.rs`: `save_file(name, text)`
  writes `name.tmp`, syncs, keeps the current file as `name.bak`, renames the temp into place; `load_file(name)` returns
  the file if it parses as JSON, else (moved aside as `name.corrupt-<ms>`) the backup, else nothing. Only `data.json` and
  `fights.json`.
  - Acceptance (EARS):
    - WHEN a save is cut off before the rename THE previous file SHALL stay readable.
    - IF the file is empty or not JSON THEN the load SHALL return the backup and keep the bad file aside.
    - THE commands SHALL refuse any other file name.
  - Where: `src-tauri/src/savefile.rs`, `lib.rs`. Tests: `cargo test -p aion2-companion` savefile tests.
  - Depends on: none
- [ ] **F2. The app's save and DPS Log use it** (S) — `infra/storage.ts` and `infra/fights.ts` read and write through the
  commands instead of plugin-store (same file shapes).
  - Acceptance (EARS):
    - WHEN the app starts with a save written by plugin-store THE app SHALL load it unchanged.
    - IF no file and no backup can be read THEN the app SHALL start with defaults (first run).
  - Where: `src/infra/storage.ts`, `src/infra/fights.ts`. Tests: `npm run check`, `cargo build`; by hand in the desktop app.
  - Depends on: F1

## Deferred
- **D1. Daily backups restorable from Settings** · Why later: not asked · Revisit when: a loss the .bak can't cover.

## Open questions
None.
