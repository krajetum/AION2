# Debug tools for the real desktop app

Status: built · Type: feature · Planned: 2027-01-01

## Problem
Claude must be able to launch the real app (Vite + Rust) in debug, see what every window renders, drive it, and read
its console, network, calls to Rust and performance, to test changes the browser preview (`web-ui`) can't show.

## Analysis
- **Today:** `web-ui` (`.claude/launch.json`) shows the UI only, with a demo meter. `npm run tauri dev` uses the installed
  app's identifier (`src-tauri/tauri.conf.json`): same `data.json`, same single instance (`src-tauri/src/lib.rs:36`), the
  updater may install a release (`src/main.ts` `checkUpdate`), crowd data goes to the production Worker.
- **Gap:** no repeatable, safe way to launch the app and inspect it.
- **Proven by a spike (2027-01-01):** `tauri dev --config` with another identifier isolates the profile; the WebView2
  answers the DevTools protocol (CDP) when `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=…` is set.
  Screenshots, console, `invoke`, CPU profile, heap and frame times all read, main window and overlays, no app code changed.
- **Constraints:** no new dependency (Node 24 has `WebSocket` and `fetch`); no game automation: the tool drives only the
  companion's own webviews; the meter stays passive.
- **Decisions:** own profile always, empty by default, real data copied in only on request; meter data from the live game
  only; Rust side = process CPU, memory and IPC times; no separate design phase.

## Features to implement
Ordered: implement top to bottom.

- [x] **F1. Isolated launch** (S) — `node scripts/debug.mjs start [--copy|--keep]` and `stop`.
  - Acceptance (EARS):
    - WHEN started THE app SHALL run under `it.hobby.aion2companion.debug`, with the updater and the Worker unreachable
    - WHEN started without an option THE debug profile SHALL be empty; `--copy` copies `data.json` and `fights.json` in; `--keep` leaves it
    - IF data was copied or kept THEN THE tool SHALL turn off auto-update, beta updates, crash reports, sharing and the MCP server in it
    - IF a debug app already runs THEN THE tool SHALL refuse to start another
    - THE tool SHALL never write to the real profile, and `stop` SHALL end only the debug app
  - Where: `scripts/debug.mjs`
  - Tests: live: start each way, compare the real profile's files before and after
  - Depends on: none
- [x] **F2. See and drive every window** (M) — `windows`, `shot`, `eval`, `click`, `type`, `key`.
  - Acceptance (EARS):
    - WHEN `shot` runs THE tool SHALL save a PNG of the named window (default: main)
    - WHEN `click` is given a CSS selector or `text=…` THE tool SHALL send a real mouse click at its centre
    - IF the app, the window or the element is not there THEN THE tool SHALL say so and exit 1
  - Where: `scripts/debug.mjs`
  - Tests: live: open a page by click, type in a field, screenshot main and an overlay
  - Depends on: F1
- [x] **F3. Watch** (M) — `watch [seconds] [--reload]`: console, errors, network, IPC times, frames, CPU profile, heap, Rust process CPU and memory.
  - Acceptance (EARS):
    - WHEN it ends THE tool SHALL print a summary and save the `.cpuprofile`
    - THE Rust process and the WebView2 processes SHALL be reported apart
  - Where: `scripts/debug.mjs`
  - Tests: live: an `invoke` and a console error made during a watch show up in it
  - Depends on: F2
- [x] **F4. Docs** (S) — commands and limits in `CLAUDE.md`.
  - Depends on: F1-F3

## Deferred
- **D1. Replay a recording into the real app** — fights and overlays without the game · Why later: needs debug-only Rust code · Revisit when: a UI change needs a fight and the game is not running
- **D2. Function-level Rust profile** · Why later: external profiler, administrator rights · Revisit when: `watch` shows the Rust process using a lot of CPU

## Open questions
None.
