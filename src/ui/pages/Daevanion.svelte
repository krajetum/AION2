<script lang="ts">
  import type { Found } from "../../domain/armory.ts";
  import { effectsOf, optimize, type NodeRef, type OptBoard } from "../../domain/daevanion.ts";
  import CharacterPicker from "../parts/CharacterPicker.svelte";
  import DaevanionGrid from "../parts/DaevanionGrid.svelte";
  import EffectList from "../parts/EffectList.svelte";
  import { CharacterSheet } from "../parts/sheet.svelte.ts";

  let open = $state<Found | null>(null), sheet = $state<CharacterSheet | null>(null);
  function pick(c: Found) { sheet?.dispose(); open = c; sheet = new CharacterSheet(c); sheet.load({ gear: false }); }
  const boards = $derived<OptBoard[]>((sheet?.profile?.boards ?? []).map((b) => ({ name: b.name, nodes: sheet!.boards[b.id]?.nodes ?? [] })).filter((b) => b.nodes.length));
  const effects = $derived(effectsOf(boards.slice(0, 1)));
  let order = $state<string[] | null>(null), mins = $state<Record<string, number>>({});
  let marks = $state<{ require: NodeRef[]; avoid: NodeRef[] }>({ require: [], avoid: [] });
  const r = $derived(boards[0] ? optimize({ boards: boards.slice(0, 1), points: 12, order: order ?? effects.map((e) => e.key), mins, require: marks.require, avoid: marks.avoid, connect: true }) : null);
</script>

<CharacterPicker current={open} onopen={pick} />
{#if boards[0] && r}
  <div class="mt-3 grid grid-cols-[260px_1fr] gap-4">
    <EffectList {effects} order={order ?? effects.map((e) => e.key)} {mins} onorder={(o) => { order = o; }} onmins={(m) => { mins = m; }} />
    <DaevanionGrid board={boards[0]} steps={r.steps} {marks} onmark={(ref) => { marks = { ...marks, avoid: [...marks.avoid, ref] }; }} />
  </div>
{/if}
