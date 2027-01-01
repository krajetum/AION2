<script lang="ts">
  import { Button } from "$lib/components/ui/button/index.js";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Lock from "@lucide/svelte/icons/lock";
  import LockOpen from "@lucide/svelte/icons/lock-open";
  import Gem from "@lucide/svelte/icons/gem";
  // The overlay window (index.html#overlay, opened by src-tauri/src/meter.rs): a compact, always-on-top view of the current fight.
  // TargetBlock on top (combat line, time, Odyle, the target's red HP bar), then one row per player: class icon, name, CP, total,
  // per second and share over the class-coloured bar (`.bar-row`). Moved by dragging the header unless locked; the lock is this
  // PC's (localStorage, the overlay's own: it has no save file). Edit overlays moves it either way (EditFrame). Never takes the focus.
  import { keepWho, classColor, cpText, displayName, headText, odyleFor, short, viewRows, type MeterUpdate } from "../domain/meter.ts";
  import { meterOverlayHide, meterReset, onMeter } from "../infra/meter.ts";
  import { classIcon } from "./classes.ts";
  import { ICON } from "./icons.ts";
  import TargetBlock from "./parts/TargetBlock.svelte";

  const LOCK_KEY = "aion2-overlay-locked";
  let u = $state<MeterUpdate | undefined>();
  $effect(() => onMeter((x) => { u = x; }));
  let locked = $state((() => { try { return localStorage.getItem(LOCK_KEY) === "1"; } catch { return false; } })());
  function toggleLock() {
    locked = !locked;
    try { if (locked) localStorage.setItem(LOCK_KEY, "1"); else localStorage.removeItem(LOCK_KEY); } catch { /* not kept */ }
  }

  const f = $derived(u?.fight && keepWho(u.fight, u.who)); // the DPS page's filter, as the meter echoes it
  const rows = $derived(f ? viewRows(f, u!.view) : []);
  const top = $derived(rows[0]?.perSec || 1);
</script>

<TargetBlock target={f?.target ?? null} head={headText(u)} fighting={!!u?.fighting && u.status === "connected"} timeMs={f?.battleTimeMs ?? 0}
  odyle={odyleFor(u, u?.profile?.name) ?? null} drag={!locked}>
  {#snippet actions()}
    <Button variant="ghost" size="icon-xs" aria-pressed={locked} aria-label="Lock the overlay in place"
      title={locked ? "Locked: click to move it again" : "Lock it in place"} onclick={toggleLock}>{#if locked}<Lock />{:else}<LockOpen />{/if}</Button>
    <Button variant="ghost" size="icon-xs" aria-label="Reset" title="Reset" onclick={() => meterReset()}><RotateCcw /></Button>
    <Button variant="ghost" size="icon-xs" aria-label="Hide until the next fight" title="Hide until the next fight" onclick={() => meterOverlayHide()}><ICON.close /></Button>
  {/snippet}
</TargetBlock>
{#if u && u.view !== "damage"}<small class="ov-view">{u.view === "healing" ? "Healing" : "Damage taken"}</small>{/if}
<ol class="ov-rows">{#each rows as { row: r, value, perSec, share } (r.id)}
  {@const cp = cpText(r.combatPower)}
  <li class="bar-row" class:you={r.isYou} class:heal={u?.view === "healing"} class:taken={u?.view === "taken"}
    style:--p={String(Math.min(1, perSec / top))} style:--cls={u?.view === "damage" ? classColor(r.job) || null : null}>
    <span class="name">{#if classIcon(r.job)}<img src={classIcon(r.job)} alt="" width="16" height="17">{/if}<span class="who">{displayName(r)}</span>{#if cp}<span class="cp num" title="Combat power"><Gem aria-hidden="true" />{cp}</span>{/if}</span>
    <span class="num total">{short(value)}</span><span class="num">{short(perSec)}/s</span><span class="num dim">{share.toFixed(0)}%</span>
  </li>
{/each}</ol>

<style>
  .ov-view { display: block; margin: 4px 0 0; color: var(--faint-foreground); font-size: var(--fs-xs); }
  .ov-rows { list-style: none; margin: 4px 0 0; padding: 0; container-type: inline-size; }
  .ov-rows li { display: grid; grid-template-columns: minmax(0, 1fr) 6ch 8ch 4ch; align-items: center; gap: 10px; min-height: 28px;
    padding: 2px 8px; margin-bottom: 2px; border-radius: var(--r-sm); background-color: color-mix(in srgb, var(--card) var(--ov-alpha, 90%), transparent);
    transition: --p 400ms linear; }
  .ov-rows li.you { box-shadow: inset 2px 0 0 var(--gold); }
  .ov-rows li.you .who { color: var(--gold); font-weight: 600; }
  .name { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .name img { width: 16px; height: 17px; flex: none; object-fit: contain; }
  .who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cp { display: inline-flex; align-items: center; gap: 2px; flex: none; color: var(--chart-2); font-size: var(--fs-xs); }
  .cp :global(svg) { width: 11px; height: 11px; }
  .ov-rows .num { text-align: right; white-space: nowrap; }
  .total { color: var(--muted-foreground); }
  .dim { color: var(--faint-foreground); text-align: right; }
  @container (width < 300px) { .ov-rows li { grid-template-columns: minmax(0, 1fr) 8ch 4ch; } .total { display: none; } }
</style>
