<script lang="ts">
  import Intro from "$lib/components/app/Intro.svelte";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import Empty from "../parts/Empty.svelte";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { Badge } from "$lib/components/ui/badge/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import { mapLabel } from "../../domain/arena.ts";
  import { fightText, personalBests, you, yourDps, type FightRecord } from "../../domain/fights.ts";
  import { classColor, clock, hpText, short } from "../../domain/meter.ts";
  import FightView from "../parts/FightView.svelte";
  import SkillCompare from "../parts/SkillCompare.svelte";
  import Timeline from "../parts/Timeline.svelte";
  import { saveFights } from "../../infra/fights.ts";
  import { hm } from "../format.ts";
  import { showStatus } from "../overlays.ts";
  import { ui } from "../state.svelte.ts";

  let boss = $state(""), char = $state(""), open = $state(""), picked = $state<string[]>([]);
  const bossNames = $derived([...new Set(ui.fights.map((f) => f.boss))].sort());
  const chars = $derived([...new Set(ui.fights.map((f) => f.char).filter(Boolean))].sort());
  const list = $derived(ui.fights.filter((f) => (!boss || f.boss === boss) && (!char || f.char === char)));
  const bests = $derived(Object.entries(personalBests(list)).sort(([a], [b]) => a.localeCompare(b)));
  // The two fights to compare, older first.
  const pair = $derived(picked.map((id) => ui.fights.find((f) => f.id === id)).filter((f): f is FightRecord => !!f).sort((a, b) => a.endMs - b.endMs));

  const when = (t: number) => `${new Date(t).toLocaleDateString([], { day: "2-digit", month: "short" })} ${hm(t)}`;
  const where = (f: FightRecord) => (f.mapId == null ? "" : mapLabel(ui.data.arena.maps, f.mapId));
  // Your DPS on a boss over time, oldest first, as a polyline in an 80 × 20 box.
  function spark(name: string) {
    const v = list.filter((f) => f.boss === name).map(yourDps).reverse();
    if (v.length < 2) return "";
    const max = Math.max(...v) || 1;
    return v.map((y, i) => `${((i / (v.length - 1)) * 80).toFixed(1)},${(19 - (y / max) * 18).toFixed(1)}`).join(" ");
  }
  function pick(id: string) {
    picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-2);
  }
  function remove(id: string) {
    ui.fights = ui.fights.filter((f) => f.id !== id);
    picked = picked.filter((x) => x !== id);
    if (open === id) open = "";
    saveFights(ui.fights).catch((e) => console.warn("DPS Log not saved", e));
  }
  // Personal bests folded away or not, remembered on this PC.
  const BESTS_KEY = "aion2-dpslog-bests-open";
  let bestsOpen = $state((() => { try { return localStorage.getItem(BESTS_KEY) !== "0"; } catch { return true; } })());
  function foldBests() {
    bestsOpen = !bestsOpen;
    try { localStorage.setItem(BESTS_KEY, bestsOpen ? "1" : "0"); } catch { /* private window: not remembered */ }
  }
  // The boss's HP at the end: "killed", "12% HP left", or for fights from before it only killed or not.
  const hp = (f: FightRecord) => hpText(f.hpLeft) || (f.killed ? "killed" : "not killed");
  const copy = (f: FightRecord) => navigator.clipboard.writeText(fightText(f)).then(() => showStatus("Fight copied"), () => showStatus("Copy failed"));

  // ---- one fight, opened ----
  const f = $derived(open ? ui.fights.find((x) => x.id === open) : undefined);
  const best = $derived(f ? personalBests(ui.fights)[f.boss]?.dps?.id === f.id : false);
  function openFight(id: string) { open = id; }
</script>

{#if f}
  <!-- One fight, as the meter had it at the end. -->
  {#key f.id}<FightView {f} back="DPS Log" onback={() => { open = ""; }} durationSub={hp(f)}
    sub="{when(f.endMs)}{where(f) ? ` · ${where(f)}` : ""}{f.char ? ` · ${f.char}` : ""}{best ? " · Personal best" : ""}">
    {#snippet actions()}
      <Button variant="outline" size="sm" onclick={() => copy(f)}>Copy for chat</Button>
      <Button variant="ghost" size="sm" class="text-destructive" onclick={() => remove(f.id)}>Delete</Button>
    {/snippet}
  </FightView>{/key}

{:else}
<Intro><p>Every boss fight of at least 10 s is kept when the meter resets it (idle, Reset, or a new target).
  Skill breakdowns are kept for you only. Tick two fights to compare them. Open a fight for the party's damage second by second,
  deaths, and your DPS timeline: the best 10 s, the opener, and the seconds you dealt no damage.</p></Intro>

{#if !ui.fights.length}<Empty>No fight yet. Keep the companion open while you fight a boss.</Empty>
{:else}
  <div class="my-3 flex flex-wrap items-center gap-2 text-sm">
    <span class="text-muted-foreground">Boss</span>
    <NativeSelect size="sm" bind:value={boss}><NativeSelectOption value="">All bosses</NativeSelectOption>{#each bossNames as b}<NativeSelectOption value={b}>{b}</NativeSelectOption>{/each}</NativeSelect>
    {#if chars.length > 1}<span class="ml-2 text-muted-foreground">Character</span>
      <NativeSelect size="sm" bind:value={char}><NativeSelectOption value="">All</NativeSelectOption>{#each chars as c}<NativeSelectOption value={c}>{c}</NativeSelectOption>{/each}</NativeSelect>{/if}
  </div>

  {#if pair.length === 2}{@const [a, b] = pair}<SkillCompare {a} {b} title="{a.boss === b.boss ? a.boss : `${a.boss} vs ${b.boss}`}: {when(a.endMs)} → {when(b.endMs)}"
    onclear={() => { picked = []; }} />
    {#if a.timeline && b.timeline}<Timeline runs={[{ label: "Before", t: a.timeline }, { label: "After", t: b.timeline }]} />{/if}{/if}

  <Card.Root class="mb-3 gap-2 pb-3">
    <Card.Header><Card.Title><button type="button" data-slot="fold" class="inline-flex items-center gap-1.5" aria-expanded={bestsOpen} aria-controls="dpslog-bests" onclick={foldBests}>
      <ChevronRight class="size-4 transition-transform {bestsOpen ? 'rotate-90' : ''}" />Personal bests <span class="text-sm font-normal text-muted-foreground">{bests.length}</span></button></Card.Title></Card.Header>
    {#if bestsOpen}<div class="px-2" id="dpslog-bests"><Table.Root>
      <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="text-muted-foreground">Boss</Table.Head><Table.Head class="text-right text-muted-foreground">Fights</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Kills</Table.Head><Table.Head class="text-right text-muted-foreground">Best DPS</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Fastest kill</Table.Head><Table.Head class="text-muted-foreground">Trend</Table.Head></Table.Row></Table.Header>
      <Table.Body>{#each bests as [name, b] (name)}{@const line = spark(name)}<Table.Row>
        <Table.Cell class="font-medium">{name}</Table.Cell><Table.Cell class="text-right tabular-nums">{b.fights}</Table.Cell><Table.Cell class="text-right tabular-nums">{b.kills}</Table.Cell>
        <Table.Cell class="text-right tabular-nums">{#if b.dps}<button type="button" data-slot="link" class="hover:underline" onclick={() => openFight(b.dps!.id)}>{short(yourDps(b.dps))}/s</button> <span class="text-xs text-muted-foreground">{when(b.dps.endMs)}</span>{:else}—{/if}</Table.Cell>
        <Table.Cell class="text-right tabular-nums">{#if b.fastest}<button type="button" data-slot="link" class="hover:underline" onclick={() => openFight(b.fastest!.id)}>{clock(b.fastest.battleTimeMs)}</button> <span class="text-xs text-muted-foreground">{when(b.fastest.endMs)}</span>{:else}—{/if}</Table.Cell>
        <Table.Cell>{#if line}<svg class="spark" viewBox="0 0 80 20" width="80" height="20" aria-label="Your DPS over time"><polyline points={line} /></svg>{/if}</Table.Cell></Table.Row>{/each}</Table.Body>
    </Table.Root></div>{/if}
  </Card.Root>

  <Card.Root class="gap-2 pb-3">
    <Card.Header><Card.Title>Fights <span class="ml-1 text-sm font-normal text-muted-foreground">{list.length}</span></Card.Title></Card.Header>
    <div class="px-2"><Table.Root>
      <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="w-8"></Table.Head><Table.Head class="text-muted-foreground">When</Table.Head>
        <Table.Head class="text-muted-foreground">Boss</Table.Head><Table.Head class="text-right text-muted-foreground">Time</Table.Head><Table.Head class="text-right">Boss HP</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Your DPS</Table.Head><Table.Head class="text-right text-muted-foreground">Party</Table.Head></Table.Row></Table.Header>
      <Table.Body>{#each list as x (x.id)}{@const mine = you(x)}
        <Table.Row class="bar-row cursor-pointer border-0" style="--p: {mine ? mine.share / 100 : 0}; {mine && classColor(mine.job) ? `--cls: ${classColor(mine.job)}` : ''}"
          tabindex={0} aria-expanded={false} onclick={() => openFight(x.id)}>
          <Table.Cell class="w-8"><Checkbox aria-label="Compare" checked={picked.includes(x.id)} onclick={(e) => { e.stopPropagation(); pick(x.id); }} /></Table.Cell>
          <Table.Cell class="tabular-nums text-muted-foreground">{when(x.endMs)}</Table.Cell>
          <Table.Cell><span class="font-medium">{x.boss}</span> {#if x.killed}<Badge variant="secondary" class="ml-1 text-hps">Killed</Badge>{/if}
            <span class="ml-1 text-xs text-muted-foreground">{[where(x), x.char].filter(Boolean).join(" · ")}</span></Table.Cell>
          <Table.Cell class="text-right tabular-nums">{clock(x.battleTimeMs)}</Table.Cell><Table.Cell class="text-right {x.killed ? 'text-hps' : 'text-muted-foreground'}">{hp(x)}</Table.Cell>
          <Table.Cell class="text-right font-semibold tabular-nums">{mine ? `${short(mine.dps)}/s` : "—"}</Table.Cell>
          <Table.Cell class="text-right tabular-nums">{x.rows.length}</Table.Cell></Table.Row>
      {/each}</Table.Body></Table.Root></div>
  </Card.Root>
{/if}
{/if}

<style>
  .spark polyline { fill: none; stroke: var(--primary); stroke-width: 1.5; }
</style>
