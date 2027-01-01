<script lang="ts">
  // The hit-quality columns (bosses and training dummies): Perfect, Double hit, Multi-hit, Back, Front, as % of direct hits.
  // `head` = the header cells; else one row's cells ("—" when the meter sent no counts: DoTs, older fights).
  import * as Table from "$lib/components/ui/table/index.js";
  import { hitRates, pctText, type HitCounts } from "../../domain/meter.ts";

  let { q = undefined, head = false }: { q?: HitCounts | null; head?: boolean } = $props();
  const r = $derived(hitRates(q));
  const COLS = [["perfect", "Perfect", "Perfect hits"], ["double", "Double", "Double hits"], ["multi", "Multi-hit", "Hits that were multi-hits"],
    ["back", "Back", "Hits from behind"], ["front", "Front", "Hits from the front"]] as const;
</script>

{#each COLS as [k, label, title] (k)}
  {#if head}<Table.Head class="text-right text-muted-foreground" {title}>{label}</Table.Head>
  {:else}<Table.Cell class="text-right tabular-nums">{pctText(r?.[k])}</Table.Cell>{/if}
{/each}
