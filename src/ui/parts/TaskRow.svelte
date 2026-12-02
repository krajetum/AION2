<script lang="ts">
  import { triggerLabel } from "../../domain/triggers.ts";
  import { setCount, setDone, stepCount } from "../../app/progress.ts";
  import { odyleFor } from "../../domain/meter.ts";
  import { isDone } from "../../domain/tasks.ts";
  import type { Task } from "../../domain/types.ts";
  import { act, commit, track } from "../actions.ts";
  import { react } from "../overlays.ts";
  import { ui } from "../state.svelte.ts";
  import { Badge } from "$lib/components/ui/badge/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { Progress } from "$lib/components/ui/progress/index.js";
  import Fold from "$lib/components/app/Fold.svelte";
  import { RESET_CONFIG } from "../../config.ts";
  import { ATTEMPT_TASKS, CHAOTIC, chaoticLeft, DUTY_TASK, itemName, KINA_CAP, KINA_TASK, kinaToday } from "../../domain/missions.ts";
  import { lastBoundary } from "../../domain/time.ts";
  import { num, PRIO, PRIO_CLASS } from "../format.ts";

  let { t, hint = "" }: { t: Task; hint?: string } = $props();

  const p = $derived(ui.data.progress[ui.charId]?.[t.id]);
  const done = $derived(isDone(t, p));
  const count = (i: number) => p?.counts?.[i] ?? 0;
  // Odyle tasks: the energy the game last sent for this character (a hint, never a tick).
  const odyle = $derived(t.name.includes("Odyle Energy")
    ? odyleFor(ui.meter, ui.data.characters.find((c) => c.id === ui.charId)?.name) : undefined);

  let box = $state<HTMLButtonElement | null>(null);
  function toggle(checked: boolean) {
    // A tick lands: the box pops once (with the sound of the "Task checked" channel).
    if (checked && box && !matchMedia("(prefers-reduced-motion: reduce)").matches) box.animate([{ transform: "scale(1)" }, { transform: "scale(1.3)" }, { transform: "scale(1)" }], 220);
    act(() => {
      track(t.id, () => setDone(ui.data, ui.charId, t.id, checked));
      if (checked) react(ui.data.settings);
    });
  }
  // Ticked by the game (domain/missions.ts): today's mob Kina toward the cap, and what the redeemed duties gave by week.
  const me = $derived(ui.data.characters.find((c) => c.id === ui.charId)?.name ?? "");
  const kina = $derived(t.id === KINA_TASK ? kinaToday(ui.data.missionMarks[me], ui.now) : null);
  // Attempts left as the game last said them for this character (`0c 61`): "4 (+16) left", Chaotic's time left.
  const left = $derived.by(() => {
    if (t.cadence !== "weekly") return null;
    const content = Object.entries(ATTEMPT_TASKS).find(([, n]) => n === t.name)?.[0];
    const a = content ? ui.data.missionMarks[me]?.attempts?.[content] : undefined;
    if (!a) return null;
    // Chaotic: counting down while you are in it (main.ts chaoticClock), else the time left as kept.
    const live = Number(content) === CHAOTIC && ui.chaotic?.name === me;
    const ms = Number(content) === CHAOTIC ? chaoticLeft(a, live ? ui.chaotic!.since : null, ui.now) : null;
    if (live && ms !== null) return { text: `${Math.floor(ms / 3_600_000)} h ${String(Math.floor(ms / 60_000) % 60).padStart(2, "0")} m ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")} s left · counting`, at: a.atMs };
    const text = a.msLeft !== undefined ? `${Math.floor(a.msLeft / 3_600_000)} h ${Math.floor(a.msLeft / 60_000) % 60} m left`
      : a.base !== undefined ? `${a.base}${a.bonus ? ` (+${a.bonus})` : ""} left` : null;
    // Numbers from before today's reset may have changed since (a refill, the week): their day is said.
    const old = a.atMs < lastBoundary("daily", ui.now, RESET_CONFIG);
    return text ? { text: old ? `${text} · seen ${new Date(a.atMs).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : text, at: a.atMs } : null;
  });
  const weeks = $derived(t.id === DUTY_TASK ? ui.data.dutyRewards[me] ?? [] : []);
  const thisWeek = $derived(lastBoundary("weekly", ui.now, RESET_CONFIG));
  const weekName = (ms: number) => ms >= thisWeek ? "This week" : `Week of ${new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
  const step = (i: number, dir: 1 | -1) => act(() => track(t.id, () => stepCount(ui.data, ui.charId, t.id, i, dir)));
</script>

<div class="flex flex-wrap items-center gap-3 border-b py-2.5 last:border-0">
  <label class="flex min-w-0 flex-[1_1_240px] cursor-pointer items-center gap-3">
    <Checkbox bind:ref={box} checked={done} onCheckedChange={toggle} />
    <span class="flex min-w-0 flex-col"><span class="font-medium break-words transition-colors {done ? 'text-hps' : ''}">{t.name}{#if t.priority}<Badge variant="outline" class="ml-2 {PRIO_CLASS[t.priority - 1]}">{PRIO[t.priority - 1]}</Badge>{/if}{#if done}<Badge variant="secondary" class="ml-2 text-hps">Done</Badge>{/if}</span>
      {#if t.note}<small class="text-xs text-muted-foreground">{t.note}</small>{/if}{#if t.triggers?.length}<small class="text-xs text-muted-foreground">Auto: {t.triggers.map((x) => triggerLabel(x, ui.data.arena.maps)).join(" · ")}</small>{/if}{#if hint}<small class="text-xs text-muted-foreground">{hint}</small>{/if}{#if odyle}<small class="text-xs text-muted-foreground">In game: {odyle.basic} basic · {odyle.charged} charged</small>{/if}{#if left}<small class="text-xs text-muted-foreground" title="As the game last said it: {new Date(left.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}">In game: {left.text}</small>{/if}</span></label>
  {#if t.goals?.length}<div class="flex flex-wrap gap-3">{#each t.goals as g, i}{@const v = count(i)}{@const name = g.label ?? t.name}<div class="flex flex-col gap-1.5 text-xs {v >= g.target ? 'text-hps' : 'text-muted-foreground'}">
      {#if g.priority}<Badge variant="outline" class="h-4 self-start px-1.5 text-[10px] {PRIO_CLASS[g.priority - 1]}">{PRIO[g.priority - 1]}</Badge>{/if}
      <div class="inline-flex h-8 items-center rounded-md border bg-secondary">{#if g.label}<span class="pl-2.5 pr-1">{g.label}</span>{/if}
        <Button variant="ghost" size="icon-sm" aria-label="Decrease {name}" onclick={() => step(i, -1)}>−</Button>
        <input data-slot="stepper-input" class="h-full w-12 bg-transparent text-right text-sm text-foreground tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          type="number" inputmode="numeric" min="0" max={g.target} step={g.step ?? 1} value={v} aria-label={name}
          onchange={(e) => commit(e, (x) => track(t.id, () => setCount(ui.data, ui.charId, t.id, i, +x)), () => count(i))}>
        <span class="pr-1 pl-1 tabular-nums">/ {g.target}</span>
        <Button variant="ghost" size="icon-sm" aria-label="Increase {name}" onclick={() => step(i, 1)}>+</Button></div>
      <Progress value={Math.min(100, (v / g.target) * 100)} class="h-1 {v >= g.target ? '[&>[data-slot=progress-indicator]]:bg-hps' : ''}" /></div>{/each}</div>{/if}
  {#if kina != null}<div class="flex w-56 flex-col gap-1.5 text-xs {kina >= KINA_CAP ? 'text-hps' : 'text-muted-foreground'}" title="Bound Kina from mobs today, as the game counts it toward the daily cap (not the Abyss, not dungeons)">
      <span class="tabular-nums"><span class="text-sm text-foreground">{num(kina)}</span> / {num(KINA_CAP)} Kina from mobs</span>
      <Progress value={Math.min(100, (kina / KINA_CAP) * 100)} class="h-1.5 {kina >= KINA_CAP ? '[&>[data-slot=progress-indicator]]:bg-hps' : ''}" /></div>{/if}
  {#if weeks.length}<div class="basis-full">
      <Fold title="Rewards from duties and commands" note={weeks[0].weekMs >= thisWeek ? `this week: ${weeks[0].duties} duties · ${weeks[0].commands} commands` : "none this week"}>
        {#each weeks as w (w.weekMs)}<div class="mt-2 first:mt-0">
            <div class="text-xs font-medium text-muted-foreground">{weekName(w.weekMs)} · {w.duties} duties · {w.commands} commands</div>
            <div class="mt-1 grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-4 text-sm">
              {#each Object.entries(w.gains).sort((a, b) => b[1] - a[1]) as [code, n] (code)}<div class="flex justify-between gap-2 border-b border-border/40 py-0.5"><span class="truncate">{itemName(code)}</span><span class="tabular-nums">{num(n)}</span></div>{/each}</div></div>{/each}
      </Fold></div>{/if}</div>
