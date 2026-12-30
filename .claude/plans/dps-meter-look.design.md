# DPS meter: a new look for the overlay and the page: design

Status: built · Plan: dps-meter-look.plan.md · Designed: 2026-12-30

## Overview
The meter loop already knows "you dealt or took damage recently" (`Auto.fighting`); it goes into the emitted update as `fighting`.
A shared Svelte part, `TargetBlock`, draws the header line (In combat / Out of combat, time, Odyle) and the target row (red bar
behind the name, current / max, % left) from pure helpers in `domain/meter.ts`. The overlay uses it with its lock, Reset and Hide
buttons and new rows (class icon, name, CP, total, DPS/s, share over the class bar); the DPS page puts the same block on top and
CP next to names. The lock stays in this PC's localStorage, owned by the overlay window.

```mermaid
flowchart LR
  A[combat_activity.rs last_hit_ms] --> B[meter.rs loop: Auto.fighting]
  B --> C["emitted value + fighting"]
  C --> D[infra/meter.ts onMeter]
  D --> E[Overlay.svelte]
  D --> F[pages/Dps.svelte]
  E --> G[parts/TargetBlock.svelte]
  F --> G
  G --> H[domain/meter.ts hpLine / combatText / odyleText]
  E --> I[domain/meter.ts cpText]
  E <--> J[(localStorage aion2-overlay-locked)]
```

## Decisions
### ADR-1. Where the lock is kept
- Options: `AppData.settings.overlayLocked` (save file) · localStorage `aion2-overlay-locked`, written by the overlay window itself
- Chosen: localStorage — the button is in the overlay window, which has no save file (the theme already reaches overlays through localStorage); one PC's overlay place is not worth exporting
- Consequences: not in an export / import; a cleared WebView storage unlocks it (harmless)

### ADR-2. How "in combat" reaches the UI
- Options: a field in the engine's `Update` (crate `aion2-meter`) · added by `meter.rs` to the emitted JSON value
- Chosen: `meter.rs` — `fighting` is computed there (`Auto.fighting`, DPS idle seconds); the engine and A2Tools' files stay untouched
- Consequences: `MeterUpdate.fighting?` optional (older shapes, the browser demo sets it)

### ADR-3. Number format
- Options: the player's locale ("119.700", as the reference) · the app's `en-US` (`ui/format.ts` `num`: "119,700")
- Chosen: `en-US`, as every other number in the app (UI in English)
- Consequences: differs from the reference picture's dots

## Data model
- `MeterUpdate.fighting?: boolean` — sent by `meter.rs` each update; absent = not fighting · no migration (not saved)
- localStorage `aion2-overlay-locked` = "1" when locked · nothing in `AppData`, export or the Worker

## Features

### F1. "In combat" in the meter's update
**Interfaces**
```rust
// meter.rs, in the loop: the tuple also returns a.fighting; before emitting
let v = with_fighting(serde_json::to_value(&u).unwrap_or_default(), fighting_now(last_hit, now, idle), connected);
/// The emitted value with "fighting": false while not connected to the game (`last_hit_ms` outlives the game).
fn with_fighting(v: serde_json::Value, fighting: bool, connected: bool) -> serde_json::Value;
/// Your last hit within the idle seconds; with idle 0 (never reset) a fixed `COMBAT_TEXT_MS` 15 s, so the text doesn't stay on forever.
fn fighting_now(last_hit: u64, now: u64, idle: Duration) -> bool;
```
```ts
// domain/meter.ts
export interface MeterUpdate { /* … */ fighting?: boolean } // you dealt or took damage within the DPS idle seconds (meter.rs Auto.fighting)
export function combatText(fighting: boolean | undefined): "In combat" | "Out of combat";
export function headText(u: MeterUpdate | undefined): string; // STATUS_TEXT while not connected (no capture, waiting for the game…), else combatText
```
**Errors & edge cases:** no capture / no game → false (`with_fighting`, not connected) · DPS idle 0 → 15 s for the text only (the squares keep their rule) · the first update (`meter_start`'s return) has no field → "Out of combat" until the next emit (≤ 3 s), accepted · the emitted value changes when `fighting` flips, so the 3 s resend rule still holds · demo: `fighting: !paused`; its Odyle owner becomes "Demo Alt" (the demo profile) so `odyleFor` shows it
**Tests:**
- THE update SHALL carry `fighting`; not connected = false; idle 0 = 15 s → `src-tauri/src/meter.rs` tests "with_fighting adds the flag, false when not connected", "fighting_now: idle seconds, 15 s with idle 0" (`cargo test` in `src-tauri/`, the app crate)
- the text → `src/domain/meter.test.ts` "combatText"

**Tasks**
- [x] **T1.1** `MeterUpdate.fighting?`, `combatText` (test first), demo sends `fighting: !paused` and its Odyle owner = the demo profile — files: `src/domain/meter.ts`, `meter.test.ts`, `src/infra/meter.ts` — proves: "combatText"
- [x] **T1.2** `with_fighting` / `fighting_now` (tests first) and the loop emits through them (the lock block returns `a.fighting`'s inputs with `step`, no Win32 call under `auto`) — files: `src-tauri/src/meter.rs` — proves: the two Rust tests + `cargo build`

### F2. The overlay's new look
**Interfaces**
```ts
// domain/meter.ts
export interface HpLine { left: number; text: string; pct: string } // 0..1, "25,893 / 119,700" (≥ 1,000,000: short, "38.20M / 40.00M"), "21.6%"
export function hpLine(t: Target): HpLine | null;          // built on hpLeft (null without a max HP), current = left × max
export function cpText(cp: number): string | null;         // "265.8K"; 0 / unknown = null; the UI puts it after a small CP icon with the title "Combat power" (not mistaken for damage)
export function odyleText(o: Odyle | null): string | null; // "60 (+785)"
```
```svelte
<!-- ui/parts/TargetBlock.svelte -->
<script lang="ts">
  let { target, head, timeMs, odyle, drag, actions }: { target: Target | null; head: string /* headText, or "Ended hh:mm" */;
    timeMs: number; odyle: Odyle | null; drag: boolean /* data-tauri-drag-region on its non-button parts */; actions?: Snippet } = $props();
</script>
```
Overlay: `TargetBlock` with `head = headText(u)`, `odyle = odyleFor(u, u.profile?.name) ?? null`, `drag = !locked` (Tauri drags only from the element clicked: every non-button part carries it), `actions` = lock (aria-pressed), Reset, Hide;
rows = `.bar-row` (app.css: `--p`, `--cls`, `.heal` / `.taken`) + the overlay's grid: class icon, name, CP icon + `cpText`, total `short(value)`, `short(perSec)/s`, share %; below ~300 px wide (container query) the total column hides; an empty target name = "Unknown target".
**Errors & edge cases:** not connected → the header says the status (`STATUS_TEXT`) instead of combat · no target → the target row hidden, header still shows · a target with max HP 0 → name only, no bar · CP 0 (others) → no CP · Odyle null → nothing · healing / taken views: totals = heal / taken of the view (`viewRows`), CP still shown · locked: Edit overlays still moves it (`EditFrame`'s own drag) · long names ellipsised
**Tests:**
- header / row texts → `meter.test.ts` "hpLine (big HP short)", "cpText", "odyleText", "headText: status while not connected"
- layout, lock, views → browser check of `index.html#overlay` with the demo fight (lock toggles, drag attribute gone, kept after reload)

**Tasks**
- [x] **T2.1** `hpLine`, `cpText`, `odyleText`, `headText` (tests first) — files: `src/domain/meter.ts`, `meter.test.ts` — proves: the three tests
- [x] **T2.2** `parts/TargetBlock.svelte` (styles in the component; red bar = `--destructive` mixed, the HP width animated) — files: `src/ui/parts/TargetBlock.svelte` — proves: svelte-check
- [x] **T2.3** `Overlay.svelte` on `TargetBlock` + `.bar-row` rows + lock (localStorage); only the DPS overlay's own rules (`.ov-rows*`, `.ov-view`, `.hpline`, `.bar.hp`) leave `style.css` (`.ov-head` stays: `EventsOverlay.svelte` uses it; `@property --p`, `body.overlay`, `.cls-icon` stay global); component styles on `--fs-*` and colour tokens (`design.test.ts`) — files: `src/ui/Overlay.svelte`, `src/style.css` — proves: browser check `#overlay`

### F3. The page's target block and CP
**Interfaces:** `Dps.svelte` replaces its `h2` (name, Boss badge, clock) and the `<Progress>` with `<TargetBlock target={…} head={past ? "Ended " + hm(endMs) : headText(u)} timeMs={…} odyle={odyleFor(u, u.profile?.name) ?? null} drag={false} />` (the Boss badge moves into the block when `isBoss`); the Boss HP stat tile stays; the table's existing `CP {short(r.combatPower)}` becomes the CP icon + `cpText`.
**Errors & edge cases:** a recent fight picked ("Showing") → its target and time, "Ended hh:mm" instead of the combat text · no fight → block with "Out of combat" and no target row
**Tests:** browser check of the DPS page with the demo fight

**Tasks**
- [x] **T3.1** `Dps.svelte`: `TargetBlock` in place of the `h2` + clock row and the `Progress`, CP icon + `cpText` in place of "CP …" — files: `src/ui/pages/Dps.svelte` — proves: browser check
- [x] **T3.2** CLAUDE.md lines for the overlay, `TargetBlock`, `fighting`, the lock — files: `CLAUDE.md`

## Risks
- The emitted value now changes when `fighting` flips → at most one extra event per flip (fine at 200 ms)
- A legacy `style.css` rule still styling the overlay after the move → check `#overlay` in the browser; `design.test.ts` keeps old classes out

## Build changes
- 2026-12-30 · T2.2: `TargetBlock` also takes `fighting` (the red "In combat" colour; `head` stays the text, which can be a status or "Ended …").

- 2026-12-30 · code review: one `data-tauri-drag-region="deep"` on the block (Tauri 2.12.4's drag.js: icons drag too, buttons still click) instead of one per part; the header's text ellipsises and Odyle hides under 320 px so the buttons stay on screen; fixed-width number columns so totals line up; class colours only in the damage view; `--card` for the backgrounds; `.cls-icon` (no user left) removed from style.css; the demo wallet owned by "Demo Alt" too; `meter_start`'s answer no longer overwrites a newer event.

## Review (2026-12-30, subagent)
Fixed in this file: `.ov-head` kept (shared with the events overlay); a `drag` prop for the lock; `fighting` false while not connected and 15 s with idle 0, with Rust tests; `odyleFor` (the played character's Odyle); F3's real removals; the status text kept in the header; "Ended" for a past fight; CP icon, short HP over a million, a narrow-width rule; `hpLine` on `hpLeft`; `.bar-row` reused; demo `fighting: !paused`.

## Plan changes
- The lock is kept in localStorage `aion2-overlay-locked`, not `settings.overlayLocked` (ADR-1) (the player, 2026-12-30)
- Numbers in the app's `en-US` format, not the player's locale (ADR-3) (the player, 2026-12-30)

## Open questions
None.
