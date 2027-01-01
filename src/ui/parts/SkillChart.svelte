<script lang="ts" module>
  // One colour per skill for the session: the live run, its saved copy and both sides of a compare agree.
  const COLORS = new Map<string, string>();
</script>

<script lang="ts">
  // A Training Dummy run's skills second by second, as the DPS meter's chart: a line per skill (the top 8 + "Other" as
  // the meter sends them) and their sum, the total DPS, as the dashed line over the see-through area (2027-01-01, the player's wish), Smooth (5 s) or Average (damage so far over seconds so far), remembered.
  // An older run (one total line) draws that line alone, no Total DPS area (it would be the same).
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import FightChart from "$lib/components/charts/FightChart.svelte";
  import { keepOrder, skillLines } from "../../domain/timeline.ts";

  let { series, height = 240 }: { series: Record<string, number[]>; height?: number } = $props();

  const KEY = "aion2-dummy-chart";
  let mode = $state<"smooth" | "average">((() => { try { return localStorage.getItem(KEY) === "average" ? "average" : "smooth"; } catch { return "smooth"; } })());
  function setMode(v: string) {
    if (v !== "smooth" && v !== "average") return;
    mode = v;
    try { localStorage.setItem(KEY, v); } catch { /* not remembered */ }
  }
  // Lines keep their places while the ranks move (a new order would remake the plot each swap).
  let order: string[] = [];
  const lines = $derived.by(() => {
    order = keepOrder(order, Object.keys(series));
    return skillLines(Object.fromEntries(order.map((n) => [n, series[n]])), COLORS);
  });
</script>

<div class="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
  <span>Damage per second by skill</span><span class="grow"></span>
  <ToggleGroup.Root type="single" variant="outline" size="sm" value={mode} onValueChange={setMode}>
    <ToggleGroup.Item value="smooth">Smooth</ToggleGroup.Item><ToggleGroup.Item value="average">Average</ToggleGroup.Item></ToggleGroup.Root>
</div>
{#if lines.length}<FightChart party={lines.length > 1} partyLabel="Total DPS" {mode} {lines} {height} label="Damage per second by skill" />{/if}
<p class="hint mt-1">{mode === "average" ? "Average: each skill's damage so far over the seconds so far." : "Smooth: each second over the last 5 s."}
  A skill's direct hits and DoT ticks are one line; the grey area is your total.</p>
