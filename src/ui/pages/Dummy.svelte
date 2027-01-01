<script lang="ts">
  // Combat › Training Dummy: runs on a training dummy, against the clock or to a damage goal, only your own damage
  // (the meter's dummy_run.rs cuts them exactly). Setup → live run → runs by group; open one (the DPS Log's view + notes),
  // tick two to compare (a summary table, then the DPS Log's skill compare and timelines). Runs: dummy-runs.json.
  import Intro from "$lib/components/app/Intro.svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import { Textarea } from "$lib/components/ui/textarea/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import Crosshair from "@lucide/svelte/icons/crosshair";
  import Empty from "../parts/Empty.svelte";
  import FightView from "../parts/FightView.svelte";
  import PlayerDetail from "../parts/PlayerDetail.svelte";
  import SkillChart from "../parts/SkillChart.svelte";
  import SkillCompare from "../parts/SkillCompare.svelte";
  import Timeline from "../parts/Timeline.svelte";
  import { classIcon } from "../classes.ts";
  import { hm } from "../format.ts";
  import { ui } from "../state.svelte.ts";
  import { deleteGroup, deleteRun, renameRun, setNotes } from "../../app/dummy.ts";
  import { goalChange, groupsOf, nextName, shardText, parseAmount, parseClock, runFrom, startGroup, summary, TIME_LIMITS, type DummyRun, type Goal, type SummaryRow } from "../../domain/dummy.ts";
  import { clock, short } from "../../domain/meter.ts";
  import { dummyArm, dummyCancel, dummySetGoal, dummyStop } from "../../infra/meter.ts";
  import { saveRuns } from "../../infra/dummy.ts";

  // ---- setup (page state; the limit and goal are remembered on this PC) ----
  const SETUP_KEY = "aion2-dummy-setup";
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SETUP_KEY) ?? "{}"); } catch { return {}; } })();
  let kind = $state<"time" | "damage">(saved.kind === "damage" ? "damage" : "time");
  let limit = $state<string>(typeof saved.limit === "string" ? saved.limit : "120000"); // a TIME_LIMITS value, "none" or "custom"
  let custom = $state<string>(typeof saved.custom === "string" ? saved.custom : "1:30");
  let damageText = $state<string>(typeof saved.damage === "string" ? saved.damage : "10M");
  let name = $state("");
  $effect(() => { try { localStorage.setItem(SETUP_KEY, JSON.stringify({ kind, limit, custom, damage: damageText })); } catch { /* not remembered */ } });

  const groups = $derived(groupsOf(ui.dummyRuns));
  // The group the next run joins: the newest, until "New group" or a group's "Continue" (ui.dummyGroup, which main.ts's
  // auto re-arm uses too); an armed run not started yet moves with it.
  const groupNow = $derived(ui.dummyGroup ?? groups[0]?.id ?? null);
  function setGroup(g: string) {
    ui.dummyGroup = g;
    const plan = ui.dummyPlan;
    if (plan && (!live || live.state === "armed")) ui.dummyPlan = { ...plan, group: g, name: nextName(ui.dummyRuns, g) };
  }
  const goal = $derived.by((): Goal | null => {
    if (kind === "damage") { const d = parseAmount(damageText); return d ? { kind: "damage", damage: d } : null; }
    if (limit === "custom") { const ms = parseClock(custom); return ms ? { kind: "time", limitMs: ms } : null; }
    return { kind: "time", limitMs: limit === "none" ? null : Number(limit) };
  });
  const live = $derived(ui.meter?.dummyRun && ui.dummyPlan && ui.meter.dummyRun.id === ui.dummyPlan.id ? ui.meter.dummyRun : undefined);
  const running = $derived(!!ui.dummyPlan && live?.state === "running");
  const armed = $derived(!!ui.dummyPlan && !running && (!live || live.state === "armed"));
  const connected = $derived(ui.meter?.status === "connected");
  const target = $derived(ui.meter?.fight.target?.isDummy ? ui.meter.fight.target.name : "");

  const status = $derived(!connected ? "The meter isn't connected to the game: runs need it."
    : !ui.meter?.profile ? "Waiting for your character: the meter learns who you are on the next loading screen (teleport, zone change)."
    : armed ? (ui.dummyAuto && ui.dummyRuns.length ? `${ui.dummyPlan?.name} armed: stop hitting for 2 s, then your next hit on a dummy starts it.` : `${ui.dummyPlan?.name} armed: your first hit on a training dummy starts it.`)
    : target ? `${target} targeted, ready for a run.` : "Target a training dummy to start.");

  function arm(g: string | null = groupNow) {
    if (!goal) return;
    const now = Date.now(), grp = g ?? startGroup(now);
    ui.dummyGroup = grp;
    ui.dummyPlan = { id: now, group: grp, goal, name: name.trim() || nextName(ui.dummyRuns, grp) };
    name = "";
    dummyArm(now, goal.kind, goal.kind === "time" ? goal.limitMs : null, goal.kind === "damage" ? goal.damage : null).catch((e) => console.warn("Run not armed", e));
  }
  // A goal changed on the setup while a run is armed: the meter takes it (no re-arm: that would reset a run that just
  // started); on each control's change, never per keystroke. main.ts re-arms the next run with the plan's goal.
  function applyGoal() {
    const p = goalChange(ui.dummyPlan, goal, live?.state);
    if (!p) return;
    // The plan takes the goal only once the meter did: a run that started in the last update keeps its own (its
    // timer, save and toast), and the setup, still showing the new goal, applies to the next arm.
    dummySetGoal(p.id, p.goal.kind, p.goal.kind === "time" ? p.goal.limitMs : null, p.goal.kind === "damage" ? p.goal.damage : null)
      .then((ok) => { if (ui.dummyPlan?.id === p.id) ui.dummyPlan = ok ? { ...p, nextGoal: undefined } : { ...ui.dummyPlan, nextGoal: p.goal }; })
      .catch((e) => console.warn("Goal not sent", e));
  }
  function cancel() { ui.dummyPlan = null; dummyCancel().catch(() => {}); }
  function setAuto(on: boolean) {
    ui.dummyAuto = on;
    try { localStorage.setItem("aion2-dummy-auto", on ? "1" : "0"); } catch { /* not remembered */ }
    if (on && !ui.dummyPlan && connected) arm();
  }
  // Auto-start on: a run is armed once the page is open and the meter connected (main.ts arms the next one when one
  // ends); once per visit, so Cancel stays cancelled.
  let autoTried = false;
  $effect(() => { if (!autoTried && ui.dummyAuto && !ui.dummyPlan && goal && connected) { autoTried = true; arm(); } });

  // The live timer to the ms, between the meter's updates (capped at the limit).
  let tick = $state(Date.now()), got = $state(Date.now());
  $effect(() => { if (live) got = Date.now(); void live?.elapsedMs; });
  $effect(() => {
    if (live?.state !== "running") return;
    let id = requestAnimationFrame(function f() { tick = Date.now(); id = requestAnimationFrame(f); });
    return () => cancelAnimationFrame(id);
  });
  const elapsed = $derived.by(() => {
    if (!live) return 0;
    const e = live.state === "running" ? live.elapsedMs + Math.max(0, tick - got) : live.elapsedMs;
    const lim = ui.dummyPlan?.goal.kind === "time" ? ui.dummyPlan.goal.limitMs : null;
    return lim != null ? Math.min(e, lim) : e;
  });
  const ms3 = (t: number) => `${clock(t)}.${String(Math.floor(t % 1000)).padStart(3, "0")}`;
  // The skills table follows the meter's updates (5 a second), not the timer's frames.
  const liveRow = $derived(live && ui.dummyPlan ? runFrom(live, { ...ui.dummyPlan, char: ui.meter?.profile?.name ?? "", job: ui.meter?.profile?.job ?? "", gearScore: null, combatPower: null, mapId: null }).rows[0] : undefined);

  // ---- runs ----
  let open = $state(""), picked = $state<string[]>([]);
  // Compare: its own view behind the Runs' button (two runs ticked); Back keeps the ticks. Fewer than two (one deleted) = the list.
  let view = $state<"list" | "compare">("list"), side = $state<"a" | "b">("b");
  $effect(() => { if (view === "compare" && pair.length < 2) view = "list"; });
  const f = $derived(open ? ui.dummyRuns.find((r) => r.id === open) : undefined);
  const pair = $derived(picked.map((id) => ui.dummyRuns.find((r) => r.id === id)).filter((r): r is DummyRun => !!r).sort((a, b) => a.endMs - b.endMs));
  const keep = (list: DummyRun[]) => { ui.dummyRuns = list; saveRuns(list).catch((e) => console.warn("Training Dummy runs not saved", e)); };
  const pick = (id: string) => { picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-2); };
  function removeRun(id: string) { keep(deleteRun(ui.dummyRuns, id)); picked = picked.filter((x) => x !== id); if (open === id) open = ""; }
  function removeGroup(id: string) {
    if (!confirmGroup || confirmGroup !== id) { confirmGroup = id; return; }
    const gone = new Set(ui.dummyRuns.filter((r) => r.group === id).map((r) => r.id));
    keep(deleteGroup(ui.dummyRuns, id)); picked = picked.filter((x) => !gone.has(x)); confirmGroup = null;
    if (ui.dummyGroup === id) ui.dummyGroup = null;
  }
  let confirmGroup = $state<string | null>(null);
  const when = (t: number) => `${new Date(t).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}, ${hm(t)}`;
  const goalText = (r: DummyRun) => (r.goal === "damage" ? `Goal ${short(r.damageGoal ?? 0)} damage` : r.limitMs ? `Limit ${clock(r.limitMs)}` : "No limit");
  const startOf = (r: DummyRun) => r.endMs - r.battleTimeMs;
  const val = (r: SummaryRow, v: number | null) => (v == null ? "—" : r.pct ? `${Math.round(v * 100)}%` : r.key === "duration" ? clock(v) : r.key === "casts" ? v.toFixed(1) : short(v));
  const diffText = (r: SummaryRow) => (r.diff == null || !r.diff ? "" : `${r.diff > 0 ? "+" : "−"}${val({ ...r }, Math.abs(r.diff))}`);
  const tone = (r: SummaryRow) => (r.better === "a" ? "text-[var(--ok-ink)]" : r.better === "b" ? "text-[var(--negative)]" : "text-muted-foreground");
</script>

{#if f}
  {#key f.id}<FightView {f} skillChart back="Training Dummy" onback={() => { open = ""; }} title={f.name} durationSub={goalText(f)}
    sub="{when(startOf(f))} · {f.boss}{f.char ? ` · ${f.char}` : ''}">
    {#snippet actions()}
      <Input class="h-8 w-48" aria-label="Run name" value={f.name} onchange={(e) => keep(renameRun(ui.dummyRuns, f.id, e.currentTarget.value))} />
      <Button variant="ghost" size="sm" class="text-destructive" onclick={() => removeRun(f.id)}>Delete</Button>
    {/snippet}
    {#snippet notes()}
      {@const shards = shardText(f)}{#if shards}<p class="m-0 mb-2 text-sm"><span class="text-muted-foreground">Power Shards:</span> {shards}</p>{/if}
      <Textarea class="mb-3" rows={2} placeholder="Notes, like what you changed for this run" value={f.notes}
        onchange={(e) => keep(setNotes(ui.dummyRuns, f.id, e.currentTarget.value))} />
    {/snippet}
  </FightView>{/key}
{:else if view === "compare" && pair.length === 2}{@const [a, b] = pair}
  <Button variant="ghost" size="sm" class="-ml-2 mb-2 text-muted-foreground" onclick={() => { view = "list"; }}><ArrowLeft />Training Dummy</Button>
    <Card.Root class="mb-3 gap-2 pb-3">
      <Card.Header><Card.Title>{a.name} vs {b.name}</Card.Title></Card.Header>
      <div class="px-2"><Table.Root>
        <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head></Table.Head><Table.Head class="text-right">{a.name}</Table.Head>
          <Table.Head class="text-right">{b.name}</Table.Head><Table.Head class="w-24 text-right">Δ</Table.Head></Table.Row></Table.Header>
        <Table.Body>{#each summary(a, b) as r (r.key)}<Table.Row><Table.Cell class="text-muted-foreground">{r.label}</Table.Cell>
          <Table.Cell class="text-right tabular-nums">{val(r, r.a)}</Table.Cell><Table.Cell class="text-right tabular-nums">{val(r, r.b)}</Table.Cell>
          <Table.Cell class="text-right tabular-nums {tone(r)}">{diffText(r)}</Table.Cell></Table.Row>{/each}
          <Table.Row><Table.Cell class="text-muted-foreground">Power Shards</Table.Cell><Table.Cell class="text-right">{shardText(a) ?? "—"}</Table.Cell>
            <Table.Cell class="text-right">{shardText(b) ?? "—"}</Table.Cell><Table.Cell></Table.Cell></Table.Row></Table.Body>
      </Table.Root></div>
      <p class="hint m-0 px-4">Δ = {a.name} minus {b.name}: green where {a.name} is better. The game doesn't send how much a Power Shard adds:
        to see it, compare a run with a shard against one without.</p>
    </Card.Root>
    <Card.Root class="mb-3 gap-2 pb-3">
      <Card.Header><Card.Title>Your DPS over the run</Card.Title></Card.Header>
      <div class="px-4">{#if a.timeline && b.timeline}<Timeline runs={[{ label: a.name, t: a.timeline }, { label: b.name, t: b.timeline }]} />{/if}</div>
    </Card.Root>
    <Card.Root class="mb-3 gap-2 pb-3">
      <div class="flex items-center gap-2 px-4"><b>Skills of</b>
        <ToggleGroup.Root type="single" variant="outline" size="sm" value={side} onValueChange={(v) => { if (v === "a" || v === "b") side = v; }}>
          <ToggleGroup.Item value="a">{a.name}</ToggleGroup.Item><ToggleGroup.Item value="b">{b.name}</ToggleGroup.Item></ToggleGroup.Root></div>
      {@const s = side === "a" ? a : b}
      <div class="px-4">{#if s.series}{#key s.id}<SkillChart series={s.series} />{/key}{/if}</div>
    </Card.Root>
    <SkillCompare {a} {b} labelA={a.name} labelB={b.name} title="{a.name} → {b.name}" onclear={() => { picked = []; }} />
{:else}
  <Intro><p>A run starts with your first hit on a training dummy and stops exactly at the time limit (hits after it don't count),
    or at the hit that reaches your damage goal. Only your own damage counts, on any dummy. Tick two runs to compare them.</p></Intro>

  {#if running && ui.dummyPlan && live}
    <Card.Root class="mb-3 gap-3 py-4">
      <div class="flex flex-wrap items-center gap-4 px-4">
        <span class={["size-2.5 rounded-full", live?.state === "running" ? "animate-pulse bg-[var(--negative)]" : "bg-muted-foreground"]}></span>
        <b>{ui.dummyPlan.name}</b>
        <span class="text-2xl font-semibold tabular-nums">{ms3(elapsed)}</span>
        <span class="tabular-nums text-muted-foreground">{short(live.damage / Math.max(1, live.elapsedMs / 1000))} DPS · {short(live.damage)} damage{#if live.shards?.length}{" · "}{live.shards.map((s) => `${s.name} ×${s.used}`).join(", ")}{/if}</span>
        <span class="grow"></span>
        <Button size="sm" onclick={() => dummyStop().catch(() => {})}>Stop and save</Button>
        <Button size="sm" variant="outline" onclick={cancel}>Cancel</Button>
      </div>
      {#if live.skillSeries?.length}<div class="px-4"><SkillChart series={Object.fromEntries(live.skillSeries.map((x) => [x.name, x.values]))} height={200} /></div>{/if}
      {#if liveRow}<div class="px-4"><PlayerDetail row={liveRow} ms={Math.max(1, live.elapsedMs)} noSkills="No hits yet." /></div>{/if}
    </Card.Root>
  {:else}
    <Card.Root class="mb-3 gap-3 py-4">
      <div class="flex items-center gap-2 px-4 text-sm {target || armed ? 'text-primary' : 'text-muted-foreground'}"><Crosshair class="size-4" />
        {status}
        {#if armed}<span class="grow"></span><Button size="sm" variant="outline" onclick={cancel}>Cancel</Button>{/if}</div>
      <div class="flex flex-wrap items-end gap-3 px-4">
        <label class="flex flex-col gap-1 text-xs text-muted-foreground">Name
          <Input class="h-9 w-56" placeholder={groupNow ? nextName(ui.dummyRuns, groupNow) : "Run 1"} bind:value={name} /></label>
        <div class="flex flex-col gap-1 text-xs text-muted-foreground">Goal
          <ToggleGroup.Root type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => { if (v) { kind = v as typeof kind; applyGoal(); } }}>
            <ToggleGroup.Item value="time">Time</ToggleGroup.Item><ToggleGroup.Item value="damage">Damage</ToggleGroup.Item></ToggleGroup.Root></div>
        {#if kind === "time"}
          <div class="flex flex-col gap-1 text-xs text-muted-foreground">Time limit
            <ToggleGroup.Root type="single" variant="outline" size="sm" value={limit} onValueChange={(v) => { if (v) { limit = v; applyGoal(); } }}>
              {#each TIME_LIMITS as l}<ToggleGroup.Item value={l == null ? "none" : String(l)}>{l == null ? "None" : clock(l)}</ToggleGroup.Item>{/each}
              <ToggleGroup.Item value="custom">Custom</ToggleGroup.Item></ToggleGroup.Root></div>
          {#if limit === "custom"}<label class="flex flex-col gap-1 text-xs text-muted-foreground">m:ss
            <Input class="h-9 w-24" bind:value={custom} onchange={applyGoal} aria-invalid={!parseClock(custom)} /></label>{/if}
        {:else}
          <label class="flex flex-col gap-1 text-xs text-muted-foreground">Damage goal
            <Input class="h-9 w-32" bind:value={damageText} onchange={applyGoal} placeholder="10M" aria-invalid={!parseAmount(damageText)} /></label>
        {/if}
        <Button disabled={!goal || !connected} onclick={() => arm()}>{armed ? "Arm again" : "Start run"}</Button>
        <Button variant="outline" onclick={() => setGroup(startGroup(Date.now()))}>New group</Button>
      </div>
      <label class="flex items-center gap-2 px-4 text-sm"><Switch checked={ui.dummyAuto} onCheckedChange={setAuto} />Start a run with your first hit on a dummy</label>
      <p class="hint m-0 px-4">{groupNow && ui.dummyRuns.some((r) => r.group === groupNow) ? `The next run joins the group from ${when(Number(groupNow))}.` : "The next run starts a new group."}</p>
    </Card.Root>
  {/if}

  <div class="mb-2 flex items-center gap-2"><h3 class="m-0 text-base font-semibold">Runs</h3><span class="text-xs text-muted-foreground">Tick two runs to compare them.</span>
    <span class="grow"></span><Button size="sm" variant={pair.length === 2 ? "default" : "outline"} disabled={pair.length !== 2} onclick={() => { view = "compare"; }}>Compare ({pair.length}/2)</Button></div>
  {#if !groups.length}<Empty>No run yet. Start one and hit a training dummy.</Empty>
  {:else}
    {#each groups as g (g.id)}
      <div class="mt-3 mb-1 flex items-center gap-2 text-sm"><b>Group from {when(g.startMs)}</b><span class="text-xs text-muted-foreground">{g.runs.length} runs</span><span class="grow"></span>
        <Button variant="ghost" size="sm" onclick={() => setGroup(g.id)} disabled={groupNow === g.id}>{groupNow === g.id ? "Next runs go here" : "Continue"}</Button>
        <Button variant="ghost" size="sm" class="text-destructive" onclick={() => removeGroup(g.id)}>{confirmGroup === g.id ? "Delete the group?" : "Delete group"}</Button></div>
      <Card.Root class="gap-0 py-1"><div class="px-2"><Table.Root>
        <Table.Header><Table.Row class="hover:bg-transparent"><Table.Head class="w-8"></Table.Head><Table.Head class="w-10"></Table.Head><Table.Head>Name</Table.Head>
          <Table.Head>Character</Table.Head><Table.Head class="text-right">Goal</Table.Head><Table.Head class="text-right">Duration</Table.Head><Table.Head class="text-right">DPS</Table.Head></Table.Row></Table.Header>
        <Table.Body>{#each g.runs as r, i (r.id)}{@const me = r.rows[0]}
          <Table.Row class="cursor-pointer" tabindex={0} onclick={() => { open = r.id; }} onkeydown={(e) => { if (e.key === "Enter") open = r.id; }}>
            <Table.Cell><span role="presentation" onclick={(e) => e.stopPropagation()}><Checkbox aria-label="Compare {r.name}" checked={picked.includes(r.id)} onCheckedChange={() => pick(r.id)} /></span></Table.Cell>
            <Table.Cell class="text-muted-foreground tabular-nums">#{i + 1}</Table.Cell>
            <Table.Cell class="font-medium">{r.name}{#if r.notes}<span class="ml-2 text-xs font-normal text-muted-foreground">{r.notes.slice(0, 60)}</span>{/if}</Table.Cell>
            <Table.Cell><span class="inline-flex items-center gap-1.5">{#if me && classIcon(me.job)}<img class="size-4 object-contain" src={classIcon(me.job)} alt={me.job}>{/if}{r.char || "—"}</span></Table.Cell>
            <Table.Cell class="text-right text-xs text-muted-foreground">{goalText(r)}</Table.Cell>
            <Table.Cell class="text-right tabular-nums">{clock(r.battleTimeMs)}</Table.Cell>
            <Table.Cell class="text-right font-semibold tabular-nums">{me ? short(me.dps) : "—"}</Table.Cell></Table.Row>{/each}</Table.Body>
      </Table.Root></div></Card.Root>
    {/each}
  {/if}
{/if}
