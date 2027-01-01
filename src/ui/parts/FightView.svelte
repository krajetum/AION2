<script lang="ts">
  // One fight opened, as the meter had it at the end (the DPS Log's view, shared with Training Dummy runs):
  // header, totals, then Damage / Healing / Damage taken / Deaths / Timeline / Your skills.
  import type { Snippet } from "svelte";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import StatTile from "$lib/components/app/StatTile.svelte";
  import UnderlineTabs from "$lib/components/app/UnderlineTabs.svelte";
  import FightChart from "$lib/components/charts/FightChart.svelte";
  import Empty from "./Empty.svelte";
  import PlayerDetail from "./PlayerDetail.svelte";
  import SkillChart from "./SkillChart.svelte";
  import Timeline from "./Timeline.svelte";
  import { classIcon } from "../classes.ts";
  import { you, type FightRecord } from "../../domain/fights.ts";
  import { activeText, classColor, clock, displayName, short, skillIconUrl, viewRows, type MeterView } from "../../domain/meter.ts";
  import { phases, windowTotals } from "../../domain/timeline.ts";

  // `skillChart` (Training Dummy runs: you alone): the Damage tab's chart is the run's skills as lines over the total (SkillChart), no
  // party numbers, no Healing / Taken / Deaths, no phases or dragged window.
  let { f, back, onback, title, sub, durationSub, actions, notes, skillChart = false }: {
    f: FightRecord; back: string; onback: () => void;
    title?: string; sub: string; durationSub: string; // the heading (default the boss), the line under it, the Duration tile's note
    actions?: Snippet; notes?: Snippet; // buttons right of the heading; a block under it
    skillChart?: boolean;
  } = $props();
  let who = $state<number | null>(null);

  type Tab = MeterView | "deaths" | "timeline" | "skills";
  let tab = $state<Tab>("damage");
  const me = $derived(f ? you(f) : undefined);
  const secs = $derived(Math.max(1, (f?.battleTimeMs ?? 0) / 1000));
  const totals = $derived.by(() => {
    const r = f?.rows ?? [];
    const sum = (k: (x: (typeof r)[number]) => number) => r.reduce((a, x) => a + k(x), 0);
    return { damage: sum((x) => x.damage), heal: sum((x) => x.heal), taken: sum((x) => x.damageTaken), deaths: sum((x) => x.deaths ?? 0) };
  });
  const tabs = $derived([
    ["damage", "Damage"], ...(skillChart ? [] : [["healing", "Healing"], ["taken", "Damage taken"], ["deaths", "Deaths"]]),
    ...(f?.timeline ? [["timeline", "Timeline"]] : []), ...(me?.skills.length ? [["skills", "Your skills"]] : []),
  ] as [Tab, string][]);
  const rows = $derived(f && (tab === "damage" || tab === "healing" || tab === "taken") ? viewRows({ ...f, target: null, targetMode: "" }, tab) : []);
  const deaths = $derived(f ? f.rows.flatMap((r) => (r.deathTimes ?? []).map((ms, i) => ({ r, ms, back: r.reviveTimes?.[i] }))).sort((a, b) => a.ms - b.ms) : []);
  const best = $derived(me ? [...me.skills].sort((a, b) => b.damage - a.damage)[0] : undefined);
  const chartLines = $derived(!skillChart && f?.series ? [...f.rows].sort((p, q) => q.damage - p.damage).filter((r) => f.series?.[displayName(r)])
    .map((r, i) => ({ name: displayName(r), values: f.series![displayName(r)], color: classColor(r.job) || `--chart-${(i % 5) + 1}` })) : []);
  // A window of the fight dragged on the chart (or a phase clicked): the damage table over those seconds only.
  let range = $state<[number, number] | null>(null);
  const fightPhases = $derived(!skillChart && f?.series && f.hp ? phases(f.hp, f.series, me && displayName(me)) : []);
  const windowRows = $derived.by(() => {
    if (!f?.series || !range) return [];
    const t = windowTotals(f.series, range[0], range[1]), total = t.reduce((a, x) => a + x.damage, 0), secs = range[1] - range[0];
    return t.map((x) => ({ ...x, row: f.rows.find((r) => displayName(r) === x.name), perSec: x.damage / secs, share: (x.damage / total) * 100 }));
  });
  const span = (a: number, b: number) => `${clock(a * 1000)} – ${clock(b * 1000)}`;

</script>

<Button variant="ghost" size="sm" class="-ml-2 mb-2 text-muted-foreground" onclick={onback}><ArrowLeft />{back}</Button>
<div class="mb-4 flex flex-wrap items-center gap-3">
  {#if me && classIcon(me.job)}<img class="size-9 object-contain" src={classIcon(me.job)} alt={me.job}>{/if}
  <div class="min-w-0">
    <h2 class="m-0 text-xl font-semibold">{title ?? f.boss}</h2>
    <div class="text-sm text-muted-foreground">{sub}</div>
  </div>
  <span class="grow"></span>
  {@render actions?.()}
</div>
{@render notes?.()}

<Card.Root class="mb-3 gap-0 py-0">
  <div class="grid grid-cols-2 md:grid-cols-5 md:divide-x">
    {#if skillChart && me}
    <StatTile label="Duration" value={clock(f.battleTimeMs)} sub={durationSub} />
    <StatTile label="DPS" tone="dps" active={tab === "damage"} value={short(me.dps)} sub="{short(me.damage)} damage" />
    <StatTile label="Crit" value="{Math.round((me.critRate ?? 0) * 100)}%" sub="{me.hits ?? 0} hits" />
    <StatTile label="Casts" value={String(me.skills.reduce((a, x) => a + (x.dot ? 0 : (x.casts ?? 0)), 0))} sub="{me.skills.length} skills" />
    <StatTile label="Best skill" value={best?.name ?? "—"} sub={best ? `${Math.round((best.damage / Math.max(1, me.damage)) * 100)}% of the damage` : ""} />
    {:else}
    <StatTile label="Duration" value={clock(f.battleTimeMs)} sub={durationSub} />
    <StatTile label="Party DPS" tone="dps" active={tab === "damage"} value={short(totals.damage / secs)} sub="{short(totals.damage)} damage" />
    <StatTile label="Party HPS" tone="hps" active={tab === "healing"} value={short(totals.heal / secs)} sub="{short(totals.heal)} healed" />
    <StatTile label="Taken DPS" tone="taken" active={tab === "taken"} value={short(totals.taken / secs)} sub="{short(totals.taken)} taken" />
    <StatTile label="Deaths" active={tab === "deaths"} value={String(totals.deaths)} sub={me ? `You: ${short(me.dps)}/s` : ""} />
    {/if}
  </div>
</Card.Root>

<Card.Root class="gap-3 pt-2 pb-3">
  <div class="px-4"><UnderlineTabs label="Show" items={tabs} value={tab} onchange={(v: Tab) => { tab = v; who = null; }} /></div>

  {#if tab === "damage" && skillChart && f.series}<div class="px-4"><SkillChart series={f.series} /></div>
  {:else if tab === "damage" && chartLines.length}<div class="px-4"><FightChart party hp={f.hp} lines={chartLines} {range} onrange={(r) => { range = r; who = null; }}
    deaths={deaths.map((d) => ({ t: d.ms / 1000, name: displayName(d.r) }))} />
    <p class="hint mt-1">Drag across the chart to see the damage in those seconds only; double click for the whole fight.</p></div>

    {#if fightPhases.length > 1}<div class="px-2"><Table.Root>
      <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="text-muted-foreground">Boss HP</Table.Head>
        <Table.Head class="text-muted-foreground">Time</Table.Head><Table.Head class="text-right text-muted-foreground">Took</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Party DPS</Table.Head><Table.Head class="text-right text-muted-foreground">Your DPS</Table.Head></Table.Row></Table.Header>
      <Table.Body>{#each fightPhases as p (p.from)}{@const on = range?.[0] === p.from && range?.[1] === p.to}
        <Table.Row class="cursor-pointer {on ? 'bg-muted/60' : ''}" tabindex={0} aria-pressed={on} onclick={() => { range = on ? null : [p.from, p.to]; who = null; }}>
          <Table.Cell class="tabular-nums">{p.hpFrom}% → {p.hpTo}%</Table.Cell><Table.Cell class="tabular-nums text-muted-foreground">{span(p.from, p.to)}</Table.Cell>
          <Table.Cell class="text-right tabular-nums">{p.to - p.from} s</Table.Cell><Table.Cell class="text-right tabular-nums">{short(p.party)}</Table.Cell>
          <Table.Cell class="text-right font-semibold tabular-nums">{me ? short(p.you) : "—"}</Table.Cell></Table.Row>{/each}</Table.Body></Table.Root></div>{/if}
  {/if}

  {#if tab === "damage" && range}
    <div class="flex items-center gap-2 px-4 text-sm"><span class="font-medium tabular-nums">{span(range[0], range[1])}</span>
      <span class="text-muted-foreground">({range[1] - range[0]} s, the chart's {windowRows.length} biggest players)</span><span class="grow"></span>
      <Button variant="ghost" size="sm" onclick={() => { range = null; }}>Whole fight</Button></div>
    {#if windowRows.length}<div class="px-2"><Table.Root>
      <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="text-muted-foreground">Player</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Damage</Table.Head><Table.Head class="text-right text-muted-foreground">DPS</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Share</Table.Head></Table.Row></Table.Header>
      <Table.Body>{#each windowRows as x (x.name)}{@const r = x.row}
        <Table.Row class="bar-row border-0" style="--p: {Math.min(1, x.share / 100)}; {r && classColor(r.job) ? `--cls: ${classColor(r.job)}` : ''}">
          <Table.Cell><span class="flex items-center gap-2">{#if r && classIcon(r.job)}<img class="size-5 object-contain" src={classIcon(r.job)} alt={r.job} title={r.job}>{:else}<span class="size-5"></span>{/if}
            <span class="font-medium {r?.isYou ? 'text-primary' : ''}">{x.name}</span></span></Table.Cell>
          <Table.Cell class="text-right tabular-nums">{short(x.damage)}</Table.Cell><Table.Cell class="text-right font-semibold tabular-nums">{short(x.perSec)}</Table.Cell>
          <Table.Cell class="text-right tabular-nums">{x.share.toFixed(1)}%</Table.Cell></Table.Row>{/each}</Table.Body></Table.Root></div>
    {:else}<div class="px-4"><Empty>No damage in those seconds.</Empty></div>{/if}

  {:else if tab === "damage" || tab === "healing" || tab === "taken"}
    {#if rows.length}<div class="px-2"><Table.Root>
      <Table.Header><Table.Row class="hover:bg-transparent">
        <Table.Head class="w-8"></Table.Head><Table.Head class="text-muted-foreground">Player</Table.Head>
        <Table.Head class="text-right text-muted-foreground">{tab === "healing" ? "Healing" : tab === "taken" ? "Taken" : "Damage"}</Table.Head>
        <Table.Head class="text-right text-muted-foreground">{tab === "healing" ? "HPS" : tab === "taken" ? "Taken/s" : "DPS"}</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Share</Table.Head>
        {#if tab === "damage"}<Table.Head class="text-right" title="How much of the fight the player spent hitting the boss (a gap of more than 2 s between hits is time not hitting)">Active</Table.Head><Table.Head class="text-right text-muted-foreground">Crit</Table.Head><Table.Head class="text-right text-muted-foreground">Hits</Table.Head>{/if}
      </Table.Row></Table.Header>
      <Table.Body>{#each rows as { row: r, value, perSec, share } (r.id)}
        <Table.Row class="bar-row cursor-pointer border-0 {tab === 'healing' ? 'heal' : tab === 'taken' ? 'taken' : ''}"
          style="--p: {Math.min(1, share / 100)}; {classColor(r.job) && tab === 'damage' ? `--cls: ${classColor(r.job)}` : ''}"
          tabindex={0} aria-expanded={who === r.id} onclick={() => { who = who === r.id ? null : r.id; }}>
          <Table.Cell class="w-8 text-muted-foreground"><ChevronRight class="size-4 transition-transform {who === r.id ? 'rotate-90' : ''}" /></Table.Cell>
          <Table.Cell><span class="flex items-center gap-2">{#if classIcon(r.job)}<img class="size-5 object-contain" src={classIcon(r.job)} alt={r.job} title={r.job}>{:else}<span class="size-5"></span>{/if}
            <span class="font-medium {r.isYou ? 'text-primary' : ''}">{displayName(r)}</span></span></Table.Cell>
          <Table.Cell class="text-right tabular-nums">{short(value)}</Table.Cell>
          <Table.Cell class="text-right font-semibold tabular-nums">{short(perSec)}</Table.Cell>
          <Table.Cell class="text-right tabular-nums">{share.toFixed(1)}%</Table.Cell>
          {#if tab === "damage"}<Table.Cell class="text-right">{activeText(r, f.battleTimeMs)}</Table.Cell><Table.Cell class="text-right tabular-nums">{r.critRate != null ? Math.round(r.critRate * 100) + "%" : "–"}</Table.Cell>
            <Table.Cell class="text-right tabular-nums">{r.hits ?? "–"}</Table.Cell>{/if}
        </Table.Row>
        {#if who === r.id}<Table.Row class="hover:bg-transparent"><Table.Cell colspan={8} class="bg-muted/40 p-3 whitespace-normal"><PlayerDetail row={r} ms={f.battleTimeMs}
          noSkills="No skill breakdown: fights from before this version kept only your own skills." /></Table.Cell></Table.Row>{/if}
      {/each}</Table.Body></Table.Root></div>
      <p class="hint px-4">Click a player for their stats, every skill (damage, hits, crit) and their buffs with uptime, scrolls and food included.</p>
    {:else}<div class="px-4"><Empty>{tab === "healing" ? "No healing in this fight." : tab === "taken" ? "No damage taken kept for this fight." : "No damage kept for this fight."}</Empty></div>{/if}

  {:else if tab === "deaths"}
    {#if deaths.length}<div class="px-2"><Table.Root>
      <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="text-muted-foreground">Time</Table.Head><Table.Head class="text-muted-foreground">Player</Table.Head>
        <Table.Head class="text-right text-muted-foreground">Dead for</Table.Head></Table.Row></Table.Header>
      <Table.Body>{#each deaths as d}<Table.Row>
        <Table.Cell class="tabular-nums text-taken">{clock(d.ms)}</Table.Cell>
        <Table.Cell><span class="flex items-center gap-2">{#if classIcon(d.r.job)}<img class="size-5 object-contain" src={classIcon(d.r.job)} alt={d.r.job}>{/if}{displayName(d.r)}</span></Table.Cell>
        <Table.Cell class="text-right tabular-nums">{d.back != null ? `${Math.round((d.back - d.ms) / 1000)} s` : `${Math.round((f.battleTimeMs - d.ms) / 1000)} s, not revived`}</Table.Cell></Table.Row>{/each}</Table.Body></Table.Root></div>
    {:else}<div class="px-4"><Empty>No deaths kept for this fight.</Empty></div>{/if}

  {:else if tab === "timeline" && f.timeline}<div class="px-4"><Timeline runs={[{ label: "", t: f.timeline }]} /></div>

  {:else if tab === "skills" && me}<div class="px-2"><Table.Root>
    <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="text-muted-foreground">Skill</Table.Head><Table.Head class="text-right text-muted-foreground">Damage</Table.Head>
      <Table.Head class="text-right text-muted-foreground">Share</Table.Head><Table.Head class="text-right text-muted-foreground">Hits</Table.Head>
      <Table.Head class="text-right text-muted-foreground">Used</Table.Head><Table.Head class="text-right text-muted-foreground">Crit</Table.Head></Table.Row></Table.Header>
    <Table.Body>{#each me.skills as s, i (i)}<Table.Row class="bar-row border-0" style="--p: {s.share}; {classColor(me.job) ? `--cls: ${classColor(me.job)}` : ''}">
      <Table.Cell><span class="flex items-center gap-2">{#if s.icon}<img class="size-5 rounded" src={skillIconUrl(s.icon)} alt="" loading="lazy">{:else}<span class="size-5 rounded bg-secondary"></span>{/if}{s.name}{#if s.dot}<span class="text-xs text-muted-foreground">DoT</span>{/if}</span></Table.Cell>
      <Table.Cell class="text-right tabular-nums">{short(s.damage)}</Table.Cell><Table.Cell class="text-right tabular-nums">{(s.share * 100).toFixed(1)}%</Table.Cell>
      <Table.Cell class="text-right tabular-nums">{s.hits}</Table.Cell><Table.Cell class="text-right tabular-nums">{s.dot || s.casts == null ? "–" : s.casts}</Table.Cell>
      <Table.Cell class="text-right tabular-nums">{s.dot ? "–" : Math.round(s.critRate * 100) + "%"}</Table.Cell></Table.Row>{/each}</Table.Body></Table.Root></div>
  {/if}
</Card.Root>
