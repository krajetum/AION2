<script lang="ts">
  // The Daevanion guide (index.html#dvguide, the optimizer's "Show in game"): the shown board's suggested glyphs as yellow numbered
  // squares on its grid, to lay over the game's own board. Clicks inside go through to the game (meter.rs: WS_EX_TRANSPARENT, the
  // pointer watch); the faint border is all grips: dragged at once = resize from that edge or corner, held still HOLD_MS then dragged =
  // move (ui/guide.ts). Never takes the focus.
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import type { DvGuide } from "../domain/daevanion.ts";
  import { onDvGuide } from "../infra/meter.ts";
  import { isDesktop } from "../infra/system.ts";
  import { GUIDE_BORDER, gripAt, HOLD_MS, pressOutcome, type Grip } from "./guide.ts";

  let g = $state<DvGuide | null>(null);
  $effect(() => { let off: (() => void) | undefined; void onDvGuide((x) => { g = x; }).then((f) => { off = f; }); return () => off?.(); });

  // A press on the border: resize if dragged at once, move once held still, nothing for a short click.
  let press: { grip: Grip; x: number; y: number; at: number; timer: ReturnType<typeof setTimeout> } | null = null;
  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    const grip = gripAt(e.clientX, e.clientY, innerWidth, innerHeight, GUIDE_BORDER);
    if (!grip) return;
    const at = performance.now();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); // a fast drag that leaves the window still counts
    press = { grip, x: e.clientX, y: e.clientY, at, timer: setTimeout(() => decide(at, 0), HOLD_MS + 5) };
  }
  function move(e: PointerEvent) {
    if (press) decide(press.at, Math.hypot(e.clientX - press.x, e.clientY - press.y));
  }
  function decide(at: number, moved: number) {
    if (!press || press.at !== at) return;
    const what = pressOutcome(performance.now() - at, moved);
    if (what === "wait") return;
    const grip = press.grip;
    clearTimeout(press.timer);
    press = null;
    if (!isDesktop()) return;
    const w = getCurrentWindow();
    void (what === "move" ? w.startDragging() : w.startResizeDragging(grip)).catch(() => {});
  }
  function up() { if (press) { clearTimeout(press.timer); press = null; } }
  const cursor = (e: PointerEvent) => {
    const grip = gripAt(e.clientX, e.clientY, innerWidth, innerHeight, GUIDE_BORDER);
    (e.currentTarget as HTMLElement).style.cursor = !grip ? "" : grip === "North" || grip === "South" ? "ns-resize"
      : grip === "East" || grip === "West" ? "ew-resize" : grip === "NorthWest" || grip === "SouthEast" ? "nwse-resize" : "nesw-resize";
  };
</script>

<div class="dvg" style:--band="{GUIDE_BORDER}px" role="presentation" onpointerdown={down} onpointermove={(e) => { cursor(e); move(e); }} onpointerup={up} onpointercancel={up}>
  {#if g && g.rows && g.cols}
    <div class="dvg-grid" style:grid-template-rows="repeat({g.rows}, 1fr)" style:grid-template-columns="repeat({g.cols}, 1fr)">
      {#each g.squares as s (s.r + "," + s.c)}<span class="dvg-sq" style:grid-row={s.r + 1} style:grid-column={s.c + 1}><b>{s.n}</b></span>{/each}
    </div>
  {/if}
</div>

<style>
  /* Only the squares over the game: no panel behind (overrides style.css's body.overlay #app). */
  :global(body.overlay #app:has(.dvg)) { padding: 0; background: transparent; border-radius: 0; }
  .dvg { position: fixed; inset: 0; border: var(--band) solid color-mix(in srgb, var(--gold) 22%, transparent); border-radius: 6px; user-select: none; }
  .dvg-grid { position: absolute; inset: 0; display: grid; }
  .dvg-sq { position: relative; margin: 8%; border: 2px solid var(--gold); border-radius: 6px; box-shadow: 0 0 6px color-mix(in srgb, var(--gold) 60%, transparent); }
  .dvg-sq b { position: absolute; top: -9px; left: -9px; min-width: 18px; height: 18px; padding: 0 3px; border-radius: 9px; display: grid; place-items: center;
    background: var(--gold); color: var(--background); font-size: var(--fs-xs); font-weight: 700; line-height: 1; }
</style>
