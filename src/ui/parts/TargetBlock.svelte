<script lang="ts">
  // The DPS meter's header block (overlay and DPS Meter page): in combat / out of combat (or the meter's status, or "Ended …"),
  // the fight's time, Odyle energy, the caller's buttons; under it the target's row: its name over a red bar as wide as its HP
  // left, "current / max" and the % left. `drag` = the overlay's move handle: data-tauri-drag-region="deep" on the block, so a
  // press anywhere in it (icons too) moves the window; its buttons still click (Tauri's drag.js: clickables block the drag).
  import type { Snippet } from "svelte";
  import Swords from "@lucide/svelte/icons/swords";
  import Skull from "@lucide/svelte/icons/skull";
  import { clock, hpLine, odyleText, type Odyle, type Target } from "../../domain/meter.ts";

  let { target, head, fighting, timeMs, odyle, drag, actions }: {
    target: Target | null; head: string; fighting: boolean; timeMs: number; odyle: Odyle | null | undefined; drag: boolean; actions?: Snippet;
  } = $props();

  const hp = $derived(target ? hpLine(target) : null);
  const ody = $derived(odyleText(odyle));
</script>

<div class="tb" data-tauri-drag-region={drag ? "deep" : undefined}>
  <div class="tb-head">
    <span class="tb-state" class:on={fighting}><Swords aria-hidden="true" /><span class="tb-text">{head}</span></span>
    <b class="tb-time num">{clock(timeMs)}</b>
    <span class="tb-gap"></span>
    {#if ody}<span class="tb-odyle num" title="Odyle energy: basic (+charged)">◆ {ody}</span>{/if}
    {#if actions}<span class="tb-actions">{@render actions()}</span>{/if}
  </div>
  {#if target}
    <div class="tb-target" style:--hp={String(hp?.left ?? 1)}>
      <span class="tb-name">{#if target.isBoss}<Skull aria-hidden="true" />{/if}{target.name || "Unknown target"}</span>
      {#if hp}<span class="tb-hp num">{hp.text}</span><b class="tb-pct num">{hp.pct}</b>{/if}
    </div>
  {/if}
</div>

<style>
  .tb { display: flex; flex-direction: column; gap: 4px; user-select: none; container-type: inline-size; }
  .tb-head { display: flex; align-items: center; gap: 10px; min-height: 30px; padding: 0 8px; border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--card) var(--ov-alpha, 90%), transparent); }
  .tb-state { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; color: var(--muted-foreground); font-size: var(--fs-sm); white-space: nowrap; }
  .tb-text { overflow: hidden; text-overflow: ellipsis; }
  .tb-state :global(svg) { width: 14px; height: 14px; flex: none; }
  .tb-state.on { color: var(--destructive); font-weight: 600; }
  .tb-time { flex: none; font-size: var(--fs-md); }
  .tb-gap { flex: 1; align-self: stretch; }
  .tb-odyle { color: var(--muted-foreground); font-size: var(--fs-sm); white-space: nowrap; }
  .tb-actions { display: inline-flex; flex: none; gap: 2px; }
  .tb-target { display: flex; align-items: center; gap: 10px; min-height: 30px; padding: 0 8px; border-radius: var(--r-sm);
    border: 1px solid color-mix(in srgb, var(--destructive) 55%, transparent);
    background: linear-gradient(90deg, color-mix(in srgb, var(--destructive) 45%, transparent) calc(var(--hp) * 100%),
      color-mix(in srgb, var(--card) var(--ov-alpha, 90%), transparent) 0);
    transition: --hp 400ms linear; }
  .tb-name { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 6px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tb-name :global(svg) { width: 14px; height: 14px; flex: none; color: var(--destructive); }
  .tb-hp { font-size: var(--fs-sm); white-space: nowrap; }
  .tb-pct { font-size: var(--fs-md); white-space: nowrap; }
  @container (width < 320px) { .tb-odyle { display: none; } }
  @property --hp { syntax: "<number>"; inherits: true; initial-value: 1; }
</style>
