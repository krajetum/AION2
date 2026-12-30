<script lang="ts">
  // The Daevanion optimizer's effects (stats and skill levels the boards give), like NotMeter's three views:
  // All = tick what you want · Priorities = the ticked ones in order (1st counts most) · Required = a minimum of glyphs per effect.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import type { Effect } from "../../domain/daevanion.ts";
  import { statIcon } from "../icons.ts";

  let { effects, order, mins, onorder, onmins }: {
    effects: Effect[]; order: string[]; mins: Record<string, number>; onorder: (o: string[]) => void; onmins: (m: Record<string, number>) => void;
  } = $props();
  let view = $state<"all" | "priorities" | "required">("all");
  const byKey = $derived(new Map(effects.map((e) => [e.key, e])));
  const ticked = $derived(order.filter((k) => byKey.has(k)));
  const label = (e: Effect) => `${e.name}${e.pct ? " %" : ""}`;
  const toggle = (k: string, on: boolean) => onorder(on ? [...order.filter((x) => x !== k), k] : order.filter((x) => x !== k));
  function move(k: string, by: number) {
    const o = [...ticked], i = o.indexOf(k), j = i + by;
    if (i < 0 || j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    onorder([...o, ...order.filter((x) => !byKey.has(x))]);
  }
  const setMin = (k: string, n: number) => { const m = { ...mins }; if (n > 0) m[k] = n; else delete m[k]; onmins(m); };
</script>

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
      <ol class="max-h-80 overflow-y-auto text-sm">
        {#each ticked as k, i (k)}
          {@const e = byKey.get(k)!}
          <li class="flex items-center gap-2 py-0.5"><span class="w-5 text-xs text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>{label(e)}
            <span class="ml-auto flex gap-1"><Button size="xs" variant="outline" aria-label="Up" disabled={i === 0} onclick={() => move(k, -1)}>↑</Button>
              <Button size="xs" variant="outline" aria-label="Down" disabled={i === ticked.length - 1} onclick={() => move(k, 1)}>↓</Button></span></li>
        {/each}
      </ol>
      <p class="text-xs text-muted-foreground">Stats higher on the list carry more weight.</p>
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
