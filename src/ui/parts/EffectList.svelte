<script lang="ts">
  // The Daevanion optimizer's effects (stats and skill levels the boards give), like NotMeter's three views:
  // All = tick what you want · Priorities = the ticked ones in order (1st counts most) · Required = a minimum of glyphs per effect.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import GripVertical from "@lucide/svelte/icons/grip-vertical";
  import type { Effect } from "../../domain/daevanion.ts";
  import { moveTo } from "../../domain/order.ts";
  import { statIcon } from "../icons.ts";

  let { effects, order, mins, onorder, onmins }: {
    effects: Effect[]; order: string[]; mins: Record<string, number>; onorder: (o: string[]) => void; onmins: (m: Record<string, number>) => void;
  } = $props();
  let view = $state<"all" | "priorities" | "required">("all");
  const byKey = $derived(new Map(effects.map((e) => [e.key, e])));
  const ticked = $derived(order.filter((k) => byKey.has(k)));
  const label = (e: Effect) => `${e.name}${e.pct ? " %" : ""}`;
  const toggle = (k: string, on: boolean) => onorder(on ? [...order.filter((x) => x !== k), k] : order.filter((x) => x !== k));
  // Priorities: drag a row by its grip (at once); a line shows where it lands; Esc or a drop outside the list = no change.
  let dragFrom = $state<number | null>(null), dragOver = $state<number | null>(null);
  let list = $state<HTMLElement | null>(null);
  const rowAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest("[data-prio-row]") as HTMLElement | null;
    return el ? Number(el.dataset.prioRow) : null;
  };
  function grab(e: PointerEvent, i: number) {
    if (e.button !== 0 || ticked.length < 2) return;
    e.preventDefault();
    dragFrom = dragOver = i;
  }
  function drag(e: PointerEvent) {
    if (dragFrom == null) return;
    e.preventDefault();
    dragOver = rowAt(e.clientX, e.clientY);
    // The list scrolls (max-h-80): near its top or bottom edge, scroll it.
    const r = list?.getBoundingClientRect();
    if (list && r) list.scrollTop += e.clientY < r.top + 24 ? -12 : e.clientY > r.bottom - 24 ? 12 : 0;
  }
  function drop(e: PointerEvent) {
    if (dragFrom == null) return;
    const from = dragFrom, to = rowAt(e.clientX, e.clientY);
    dragFrom = dragOver = null;
    if (to != null && to !== from) onorder([...moveTo(ticked, from, to), ...order.filter((x) => !byKey.has(x))]);
  }
  const cancel = () => { dragFrom = dragOver = null; };
  const setMin = (k: string, n: number) => { const m = { ...mins }; if (n > 0) m[k] = n; else delete m[k]; onmins(m); };
</script>

<svelte:window onpointermove={drag} onpointerup={drop} onpointercancel={cancel} onkeydown={(e) => { if (e.key === "Escape") cancel(); }} />

<div class="flex flex-col gap-2">
  <ToggleGroup.Root type="single" variant="outline" size="sm" value={view} onValueChange={(v) => { if (v) view = v as typeof view; }}>
    <ToggleGroup.Item value="all">All</ToggleGroup.Item>
    <ToggleGroup.Item value="priorities">Priorities</ToggleGroup.Item>
    <ToggleGroup.Item value="required">Required glyphs</ToggleGroup.Item>
  </ToggleGroup.Root>
  {#if view === "all"}
    <div class="flex gap-2">
      <Button size="xs" variant="outline" onclick={() => onorder([...ticked, ...effects.map((e) => e.key).filter((k) => !ticked.includes(k))])}>Select all</Button>
      <Button size="xs" variant="outline" onclick={() => onorder([])}>Clear all</Button>
    </div>
    <ul class="max-h-80 overflow-y-auto text-sm">
      {#each effects as e (e.key)}
        {@const I = statIcon(e.name)}
        <li><label class="flex items-center gap-2 py-0.5"><Checkbox checked={ticked.includes(e.key)} onCheckedChange={(on) => toggle(e.key, on)} />
          <I class="size-3.5 text-muted-foreground" />{label(e)}<span class="ml-auto text-xs text-muted-foreground tabular-nums">×{e.count}</span></label></li>
      {/each}
    </ul>
  {:else if view === "priorities"}
    {#if ticked.length}
      <ol bind:this={list} class={["max-h-80 overflow-y-auto text-sm", dragFrom != null && "cursor-grabbing select-none"]}>
        {#each ticked as k, i (k)}
          {@const e = byKey.get(k)!}
          <li data-prio-row={i} class={["flex items-center gap-2 rounded-sm py-0.5", dragFrom === i && "bg-muted opacity-60",
            dragFrom != null && dragOver === i && (i < dragFrom ? "shadow-[inset_0_2px_0_var(--primary)]" : i > dragFrom && "shadow-[inset_0_-2px_0_var(--primary)]")]}>
            <button type="button" data-slot="grip" aria-label="Drag to reorder {label(e)}" onpointerdown={(ev) => grab(ev, i)}
              class={["flex size-5 touch-none items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground", ticked.length > 1 ? "cursor-grab" : "cursor-default opacity-40"]}><GripVertical class="size-3.5" /></button>
            <span class="w-5 text-xs text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>{label(e)}</li>
        {/each}
      </ol>
      <p class="text-xs text-muted-foreground">Drag a stat by its grip. Stats higher on the list carry more weight.</p>
    {:else}<p class="text-xs text-muted-foreground">Tick stats in All first.</p>{/if}
  {:else}
    <ul class="max-h-80 overflow-y-auto text-sm">
      {#each effects as e (e.key)}
        <li class="flex items-center gap-2 py-0.5">{label(e)}
          <NativeSelect class="ml-auto h-7" aria-label="Minimum {label(e)}" value={mins[e.key] ?? 0} onchange={(ev) => setMin(e.key, Number(ev.currentTarget.value))}>
            {#each Array.from({ length: e.count + 1 }, (_, n) => n) as n}<NativeSelectOption value={n}>{n ? `×${n}` : "—"}</NativeSelectOption>{/each}
          </NativeSelect></li>
      {/each}
    </ul>
    <p class="text-xs text-muted-foreground">Set a minimum of glyphs with the same effect. Owned glyphs count too.</p>
  {/if}
</div>
