<script lang="ts">
  // A Training Dummy run's skills second by second (`training-dummy-fixes.design.md`): solid stacked bands, the top 8
  // skills + "Other" as the meter sends them, Smooth (5 s) or Average (damage so far over seconds so far), remembered.
  // An older run (one total line) draws as one band.
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import FightChart from "$lib/components/charts/FightChart.svelte";
  import { skillLines } from "../../domain/timeline.ts";

  let { series, height = 240 }: { series: Record<string, number[]>; height?: number } = $props();

  const KEY = "aion2-dummy-chart";
  let mode = $state<"smooth" | "average">((() => { try { return localStorage.getItem(KEY) === "average" ? "average" : "smooth"; } catch { return "smooth"; } })());
  function setMode(v: string) {
    if (v !== "smooth" && v !== "average") return;
    mode = v;
    try { localStorage.setItem(KEY, v); } catch { /* not remembered */ }
  }
  const lines = $derived(skillLines(series));
</script>

<div class="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
  <span>Damage per second by skill</span><span class="grow"></span>
  <ToggleGroup.Root type="single" variant="outline" size="sm" value={mode} onValueChange={setMode}>
    <ToggleGroup.Item value="smooth">Smooth</ToggleGroup.Item><ToggleGroup.Item value="average">Average</ToggleGroup.Item></ToggleGroup.Root>
</div>
{#if lines.length}<FightChart stacked {mode} {lines} {height} label="Damage per second by skill" />{/if}
<p class="hint mt-1">{mode === "average" ? "Average: each skill's damage so far over the seconds so far." : "Smooth: each second over the last 5 s."}
  A skill's direct hits and DoT ticks are one band.</p>
