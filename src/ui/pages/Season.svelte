<script lang="ts">
  // Season quests as the game counts them (the meter's counters, kept per character name): the game's five tabs, weekly and
  // season quests, each with its value, steps redeemed and the next step's rewards; totals of coins and AP (no trophies: the player's call).
  import { Badge } from "$lib/components/ui/badge/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import Panel from "$lib/components/app/Panel.svelte";
  import UnderlineTabs from "$lib/components/app/UnderlineTabs.svelte";
  import { SEASON } from "../../config.ts";
  import { setCardCounted } from "../../app/season.ts";
  import { SEASON_TABS, taskText, valueText, type Cadence, type CardState, type SeasonTab, type Sum } from "../../domain/season.ts";
  import { pickWallet } from "../../domain/wallet.ts";
  import { act } from "../actions.ts";
  import { num } from "../format.ts";
  import Kpi from "../parts/Kpi.svelte";
  import { keptFor, seasonView } from "../season.ts";
  import { ui } from "../state.svelte.ts";

  const name = $derived(ui.data.characters.find((c) => c.id === ui.charId)?.name);
  const minute = $derived(Math.floor(ui.now / 60_000));
  const src = $derived(keptFor(ui.data, name, ui.meter));
  const view = $derived.by(() => { void minute; return seasonView(src.kept, Date.now()); });
  const t = $derived(view.totals);
  const live = $derived(!src.demo && !!name && ui.meter?.profile?.name?.trim().toLowerCase() === name.trim().toLowerCase() && !!ui.meter?.missions?.season);
  const coinsNow = $derived(name ? pickWallet(ui.data.wallets, name, undefined)?.wallet.values["930100019"] : undefined);
  const end = new Date(SEASON.end + "T00:00").toLocaleDateString("en-GB", { dateStyle: "medium" });
  const exact = $derived(view.file ? Object.keys(view.file.exactTotals).length > 0 : false);

  let tab = $state<SeasonTab>("Abyss");
  let cadence = $state<Cadence>("weekly");
  const isFull = (s: (typeof view.states)[number]) => "steps" in s.card && s.done >= s.card.steps.length;
  // Each tab: Ready badge + "done/total" quests of the cadence picked (Weekly / Season) under its name.
  const tabs = $derived(SEASON_TABS.map((x) => {
    const mine = view.states.filter((s) => s.card.tab === x && s.card.cadence === cadence);
    return [x, x, undefined, view.states.filter((s) => s.card.tab === x && s.ready).length || "", `${mine.filter(isFull).length}/${mine.length}`] as const;
  }));
  const rows = $derived(view.states.filter((s) => s.card.tab === tab && s.card.cadence === cadence));

  const rewards = (x: Sum) => [x.coins && `${num(x.coins)} coins`, x.ap && `${num(x.ap)} AP`].filter(Boolean).join(" · ") || "–";
  function title(s: CardState) {
    return "name" in s.card ? s.card.name : `${s.card.tab} · ${s.card.cadence === "season" ? "Season" : "Weekly"} · quest ${s.card.position}`;
  }
  function progress(s: CardState) {
    if (!("steps" in s.card)) return valueText(s.card, s.value);
    const next = s.card.steps[Math.min(s.done, s.card.steps.length - 1)];
    return `${valueText(s.card, s.value)} / ${valueText(s.card, next.target)}`;
  }
</script>

{#snippet sum3(label: string, x: Sum, sub = "")}<Table.Cell class="whitespace-normal">{label}{#if sub}<small class="block text-xs text-muted-foreground">{sub}</small>{/if}</Table.Cell>
  <Table.Cell class="text-right tabular-nums">{num(x.coins)}</Table.Cell><Table.Cell class="text-right tabular-nums">{num(x.ap)}</Table.Cell>{/snippet}

<p class="hint mb-3">
  {#if src.demo}<Badge variant="secondary">Demo</Badge> Counters of the browser preview's demo meter, not saved.
  {:else if live}Live from the game for {name}.
  {:else if src.kept}Last seen in game {new Date(src.kept.atMs).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}: what the game said then.
  {:else}Nothing from the game for {name ?? "this character"} yet: play it with the companion running and the season missions fill in by themselves.{/if}
  {SEASON.name} ends {end} · {view.weeksAfter} weekly {view.weeksAfter === 1 ? "reset" : "resets"} left.
</p>

<div class="mb-3 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
  <Kpi label="Coins still possible" value={num(t.all.left.coins)} sub="{num(t.all.leftCounted.coins)} counted only" cls="hero" />
  <Kpi label="Coins now" value={coinsNow != null ? num(coinsNow) : "–"} sub={coinsNow != null ? "Season Oath Coins in the bag" : "read at your next login"} />
  <Kpi label="Coins redeemed" value={num(t.all.done.coins)} sub="season quests + this week's weekly ones" />
  <Kpi label="AP still possible" value={num(t.all.left.ap)} sub="{num(t.all.done.ap)} redeemed" />
</div>

<Panel title="Totals" count="whole season · redeemed · still possible">
  <Table.Root>
    <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head></Table.Head><Table.Head class="text-right">Coins</Table.Head><Table.Head class="text-right">AP</Table.Head></Table.Row></Table.Header>
    <Table.Body>
      <Table.Row>{@render sum3("Season quests (Season tab): whole season", t.season.whole, "every step of the one-time quests, weekly ones not included")}</Table.Row>
      <Table.Row>{@render sum3("Season quests: redeemed", t.season.done)}</Table.Row>
      <Table.Row>{@render sum3("Season quests: still possible", t.season.left)}</Table.Row>
      <Table.Row>{@render sum3("Weekly season quests: whole season", t.weekly.whole, `every weekly step × ${view.weeksTotal} weeks`)}</Table.Row>
      <Table.Row>{@render sum3("Weekly season quests: redeemed this week", t.weekly.done)}</Table.Row>
      <Table.Row>{@render sum3("Weekly season quests: still possible", t.weekly.left, `this week + ${view.weeksAfter} more ${view.weeksAfter === 1 ? "week" : "weeks"}`)}</Table.Row>
    </Table.Body>
    <Table.Footer>
      <Table.Row>{@render sum3("All: whole season", t.all.whole, "season + weekly season quests")}</Table.Row>
      <Table.Row>{@render sum3("All: still possible", t.all.left)}</Table.Row>
      <Table.Row>{@render sum3("All: still possible, counted only", t.all.leftCounted, "quests with Counted on")}</Table.Row>
    </Table.Footer>
  </Table.Root>
  <p class="hint">Redeemed weeks before this one aren't known (the game keeps only this week's).{#if exact}{" "}Whole totals use the exact coins and AP where the window rounds them ("1.0K").{/if}</p>
</Panel>

<div class="mb-3 flex flex-wrap items-end justify-between gap-3">
  <div class="min-w-0 flex-1"><UnderlineTabs label="Season tab" items={tabs} value={tab} onchange={(v) => (tab = v)} /></div>
  <ToggleGroup.Root type="single" variant="outline" size="sm" aria-label="Weekly or season" value={cadence} onValueChange={(v) => v && (cadence = v as Cadence)}>
    <ToggleGroup.Item value="weekly">Weekly</ToggleGroup.Item><ToggleGroup.Item value="season">Season</ToggleGroup.Item>
  </ToggleGroup.Root>
</div>

<Panel title="{tab} · {cadence === 'weekly' ? 'Weekly' : 'Season'}" count="{rows.filter(isFull).length}/{rows.length} done">
  {#if rows.length}<Table.Root>
    <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head>Mission</Table.Head><Table.Head>Progress</Table.Head><Table.Head>Steps</Table.Head>
      <Table.Head>Next step</Table.Head><Table.Head class="w-px text-center">Counted</Table.Head></Table.Row></Table.Header>
    <Table.Body>{#each rows as s (s.card.id)}{@const steps = "steps" in s.card ? s.card.steps : null}{@const full = !!steps && s.done >= steps.length}
      <Table.Row class="{full ? '[&_.font-medium]:text-hps' : ''} {s.counted || !steps ? '' : 'opacity-50'}">
        <Table.Cell class="whitespace-normal"><span class="font-medium" title="Quest id {s.card.id}">{title(s)}</span>
          {#if s.ready}<Badge class="ml-1">Ready</Badge>{/if}
          {#if "confirmed" in s.card && !s.card.confirmed}<Badge variant="outline" class="ml-1 text-muted-foreground" title="Placed by the window's order: it moves to its card once the game counts it">to confirm</Badge>{/if}
          {@const task = taskText(s.card, s.done)}{#if task || !steps}<small class="block text-xs text-muted-foreground">{task ?? ""}{#if !steps}not in the {SEASON.name} data: outside the totals{/if}</small>{/if}</Table.Cell>
        <Table.Cell class="tabular-nums">{progress(s)}</Table.Cell>
        <Table.Cell>{#if steps}<span class="inline-flex flex-wrap items-center gap-[3px]" aria-label="{s.done} of {steps.length} steps redeemed">
          {#each steps as st, k}<span class="size-3 rounded-sm border {k < s.done ? 'border-primary bg-primary' : k === s.done && s.ready ? 'border-primary bg-primary/30' : 'border-input'}" title="Step {k + 1}: {valueText(s.card, st.target)} · {rewards(st)}"></span>{/each}
          <span class="ml-1.5 text-xs text-muted-foreground tabular-nums">{s.done}/{steps.length}</span></span>{:else}<span class="text-muted-foreground tabular-nums">{s.done}</span>{/if}</Table.Cell>
        <Table.Cell class="text-sm">{steps && !full ? rewards(steps[s.done]) : "–"}</Table.Cell>
        <Table.Cell class="text-center">{#if steps && name && !src.demo}<Switch checked={s.counted} aria-label="Count {title(s)}" onCheckedChange={(v) => act(() => setCardCounted(ui.data, name, s.card.id, v))} />{/if}</Table.Cell>
      </Table.Row>{/each}</Table.Body></Table.Root>
  {:else}<p class="hint">No quests here.</p>{/if}
</Panel>
