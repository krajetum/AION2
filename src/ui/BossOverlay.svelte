<script lang="ts">
  // The favourite field bosses window (index.html#bossfav, opened by src-tauri/src/meter.rs): one 96 px tile per favourite
  // alive or due within the lead from Settings, side by side, semi-transparent like the game's own boss marks. The main
  // window works the tiles out (domain/bosses.ts overlayBosses) and sends them when they change; this counts down by itself.
  // Grey skull + countdown = waiting to respawn; red skull + "Alive" = up, until a map read says otherwise. Drag it anywhere.
  import type { BossTile } from "../domain/bosses.ts";
  import { formatCountdown } from "../domain/time.ts";
  import { onBossTiles } from "../infra/meter.ts";
  import { HORNED_SKULL } from "./icons.ts";

  let tiles = $state<BossTile[]>([]);
  let now = $state(Date.now());
  $effect(() => {
    const stop = onBossTiles((t) => { tiles = t; });
    const clock = setInterval(() => { now = Date.now(); }, 1000);
    return () => { clearInterval(clock); stop.then((f) => f()); };
  });
  // A respawn time that went by while the window waits for new tiles: alive from then on.
  const alive = (t: BossTile) => t.up || t.timeMs <= now;
</script>

<div class="boss-ov" data-tauri-drag-region>
  {#each tiles as t (t.bossId)}{@const up = alive(t)}<div class="tile" class:up data-tauri-drag-region title="{t.name}{up ? ' · alive' : ''}">
    <span class="skull" data-tauri-drag-region>{@html HORNED_SKULL}</span>
    <span class="name" data-tauri-drag-region>{t.name}</span>
    <span class="time" data-tauri-drag-region>{up ? "Alive" : formatCountdown(t.timeMs - now).replace(/^00:/, "")}</span>
  </div>{:else}<p class="empty" data-tauri-drag-region>No favourite boss due</p>{/each}
</div>

<style>
  :global(body.overlay:has(.boss-ov) #app) { background: transparent; }
  .boss-ov { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px; min-height: 100dvh; align-content: flex-start; cursor: move; user-select: none; }
  .tile { width: 96px; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px 5px; border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--ground) calc(var(--ov-alpha, 90%) * .7), transparent);
    border: 1px solid color-mix(in srgb, var(--foreground) 12%, transparent); }
  .skull { display: grid; place-items: center; width: 40px; height: 40px; color: var(--muted-foreground); }
  .skull :global(svg) { width: 36px; height: 36px; filter: drop-shadow(0 1px 1px color-mix(in srgb, var(--background) 80%, transparent)); }
  .name { width: 100%; text-align: center; font-size: var(--fs-xs); font-weight: 600; line-height: 1.15; color: var(--foreground);
    overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .time { font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--muted-foreground); }
  .up { border-color: color-mix(in srgb, var(--destructive) 55%, transparent); }
  .up .skull { color: var(--destructive); }
  .up .skull :global(svg) { animation: alive 1.4s ease-in-out infinite alternate; }
  .up .time { color: var(--destructive); font-weight: 700; letter-spacing: .04em; }
  @keyframes alive {
    from { filter: drop-shadow(0 0 2px color-mix(in srgb, var(--destructive) 60%, transparent)); }
    to { filter: drop-shadow(0 0 7px var(--destructive)); }
  }
  @media (prefers-reduced-motion: reduce) { .up .skull :global(svg) { animation: none; } }
  .empty { margin: auto; padding: 8px; font-size: var(--fs-xs); color: var(--muted-foreground); }
</style>
