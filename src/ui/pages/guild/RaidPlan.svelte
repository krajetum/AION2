<script lang="ts">
  import { Button, buttonVariants } from "$lib/components/ui/button/index.js";
  import * as Calendar from "$lib/components/ui/calendar/index.js";
  import * as Popover from "$lib/components/ui/popover/index.js";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import { parseDate } from "@internationalized/date";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import Panel from "$lib/components/app/Panel.svelte";
  // Raid plan: each member paints the hours they are free (every week, or only one week); with view.raidsummary,
  // everyone's hours added up: how many are free each hour, who, which classes, and each day's best stretch.
  import { Input } from "$lib/components/ui/input/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { cancelCallup, createCallup, getAvailability, saveAvailability, saveGuest, testCallup } from "../../../app/guild.ts";
  import { CLASSES } from "../../../domain/mascot.ts";
  import { refreshGuild } from "../../actions.ts";
  import { can, type GuildLink, type GuildView } from "../../../domain/guild.ts";
  import {
    bestDays, blockOf, callupFor, dayWindow, DEFAULT_WINDOW, hourKind, classesOf, emptyWeek, freeBySlot, hourLabel, setDay, setRange,
    slotOf, slotStart, withClasses, weekTag, addWeeks, PLAN_WEEKS, NO_CLASS, type Availability, type MemberAvailability, type Week,
    VIEW_BLOCKED, VIEW_DAYS as DAYS, VIEW_DAY_NAMES as DAY_NAMES, RESET_DAY, isPickableReset, ownView, resetLines, resetWeekOf, resetWeekOfDate, viewHours, viewPost, viewSlotNow, viewUsual,
  } from "../../../domain/raidplan.ts";
  import { RAID_PLAN } from "../../../config.ts";
  import { officialProfile } from "../../../infra/armory.ts";
  import { ui } from "../../state.svelte.ts";
  import { gs, run, say } from "./run.svelte.ts";

  let { g, view }: { g: GuildLink; view: GuildView } = $props();
  const summary = $derived(can(view, g, "view.raidsummary"));

  // ---- What the Worker has ----
  let mine = $state<Availability | null>(null);
  let members = $state<MemberAvailability[] | null>(null);
  let guests = $state<MemberAvailability[]>([]);
  let loaded = $state(false), loadError = $state("");
  async function load() {
    try {
      const r = await getAvailability(ui.data);
      mine = r.mine; members = r.members; guests = r.guests; loadError = "";
    } catch (e) { loadError = say(e); }
    loaded = true;
  }
  $effect(() => { void load(); });

  // ---- The week shown: picked in the calendar, this one to 3 weeks ahead (server time; issue #234) ----
  const thisWeek = $derived(resetWeekOf(ui.now));
  let week = $state(resetWeekOf(ui.now));
  let picking = $state(false);
  // The week rolled over while the page was open: the week shown can't be a past one.
  $effect(() => { if (week < thisWeek) week = thisWeek; });
  /** A day picked: its week. Unsaved hours of the week shown would be dropped (the draft resets): asked first. */
  const pickDay = (d: string) => {
    const w = resetWeekOfDate(d);
    picking = false;
    if (w === week || (dirty && !confirm(`Your hours for ${weekLabel(week)} aren't saved. Show ${weekLabel(w)} and drop them?`))) return;
    week = w; picked = null;
  };
  const dateOf = (day: number) => new Date(Date.parse(week + "T12:00:00Z") + day * 86_400_000);
  const shortDate = (d: Date) => d.toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });
  const weekLabel = (w: string) => `${shortDate(new Date(Date.parse(w + "T12:00:00Z")))} – ${shortDate(new Date(Date.parse(w + "T12:00:00Z") + 6 * 86_400_000))}`;
  const nowSlot = $derived(viewSlotNow(week, ui.now));
  // The resets on each day of the week shown: a red line at the weekly one (Wednesday), a thin amber one at the daily ones.
  const lines = $derived(resetLines(week));
  const lineIn = (day: number, h: number) => { const l = lines[day]; return l && l.at >= h && l.at < h + 1 ? l : null; };
  /** The plan's zone in the reader's words, e.g. "CET" (the grid is the same for the whole guild). */
  const zoneName = $derived(new Intl.DateTimeFormat([], { timeZone: RAID_PLAN.timeZone, timeZoneName: "short" }).formatToParts(slotStart(week, 84)).find((p) => p.type === "timeZoneName")?.value ?? RAID_PLAN.timeZone);
  /** Thursday 12:00 server time isn't 12:00 on this PC: say so. */
  const localDiffers = $derived(new Date(slotStart(week, slotOf(3, 12))).getHours() !== 12);

  // ---- My hours: a draft of the week shown, saved as the usual week ("Repeat every week") or for that week only ----
  let tab = $state<"mine" | "guild">("mine");
  let repeat = $state(true);
  let draft = $state<Week>(emptyWeek());
  let dirty = $state(false);
  const own = $derived(ownView(mine, week));
  /** Start from what counts for the week shown; "Repeat every week" starts off when it has its own hours. */
  function reset() {
    repeat = !own;
    draft = viewHours(mine, week);
    dirty = false;
  }
  $effect(() => { void week; void mine; reset(); });
  const change = (w: Week) => { draft = w; dirty = true; };

  // Painting: press on an hour, drag over others: they all take the first one's new value.
  let painting = $state<boolean | null>(null);
  function paintStart(slot: number, e: PointerEvent) {
    if (blockOf(slot, VIEW_BLOCKED) || e.button !== 0) return;
    painting = !draft[slot];
    paint(slot);
  }
  function paint(slot: number) {
    if (painting === null || blockOf(slot, VIEW_BLOCKED) || draft[slot] === painting) return;
    const w = [...draft]; w[slot] = painting; change(w);
  }

  /** Keyboard: Enter or Space flips the hour (the pointer paints instead). */
  function toggleKey(slot: number, e: KeyboardEvent) {
    if ((e.key !== "Enter" && e.key !== " ") || blockOf(slot, VIEW_BLOCKED)) return;
    e.preventDefault();
    const w = [...draft]; w[slot] = !w[slot]; change(w);
  }

  // A range typed in: "Friday from 18 to 23, free".
  let rDay = $state(0), rFrom = $state(18), rTo = $state(23), rFree = $state(true);
  const applyRange = () => change(setRange(draft, rDay, rFrom, rTo, rFree, VIEW_BLOCKED));
  const dayFull = (day: number) => [...Array(24).keys()].every((h) => draft[slotOf(day, h)] || blockOf(slotOf(day, h), VIEW_BLOCKED));

  const save = () => run(async () => {
    await saveAvailability(ui.data, viewPost(mine, week, draft, repeat));
    await load();
  }, repeat ? "Saved for every week" : `Saved for the week of ${weekLabel(week)}`);
  const backToEvery = () => run(async () => {
    await saveAvailability(ui.data, viewPost(mine, week, viewUsual(mine), true));
    await load();
  }, `The week of ${weekLabel(week)} follows your usual hours again`);
  const hoursCount = $derived(draft.filter(Boolean).length);
  /** Every week's hours, to colour what "only this week" changes. */
  const usual = $derived(viewUsual(mine));
  const kind = (s: number) => hourKind(draft[s], usual[s], !repeat);

  // ---- Everyone ----
  // A member who joined by typing a name has no class on their card: ask their official profile on their own server
  // (desktop app only; one lookup per name, cached by infra/armory.ts). Server not known: no guess (another player
  // of the same name on the guild's server would give the wrong class).
  let found = $state<Record<string, string>>({});
  const asked = new Set<string>();
  $effect(() => {
    for (const m of members ?? []) {
      if (m.className || m.serverId === null || asked.has(m.name)) continue;
      asked.add(m.name);
      officialProfile(m.name, m.serverId).then((p) => { if (p?.className) found[m.name] = p.className; }).catch(() => {});
    }
  });
  const everyone = $derived(members ? [...withClasses(members, found), ...guests] : null);
  const bySlot = $derived(everyone ? freeBySlot(everyone, week, viewHours) : []);
  const most = $derived(Math.max(1, ...bySlot.map((w) => w.length)));
  const days = $derived(everyone ? bestDays(everyone, week, viewHours) : []);
  let picked = $state<number | null>(null);
  const pickedWho = $derived(picked === null ? [] : bySlot[picked] ?? []);
  const notMarked = $derived(Math.max(0, view.memberCount - (members?.length ?? 0)));
  // Every day can be called (officers, manage.callups), even with nobody free: the hours are picked per day, who is
  // free for all of them is listed (guests too). Posted now, 3 h and 1 h before.
  const plans = $derived(can(view, g, "manage.callups"));
  /** The call-ups planned on a day of the week shown (times on this PC's clock, as the Worker's come back). */
  const plannedOn = (day: number) => {
    const from = slotStart(week, slotOf(day, 0)), to = slotStart(week, slotOf(day, 0)) + 24 * 3_600_000;
    return view.callups.filter((c) => c.atMs >= from - 5 * 60_000 && c.atMs < to);
  };
  // The hours picked per day: a planned call-up's, else the day's best stretch, else the evening.
  let picks = $state<Record<string, { from: number; to: number }>>({});
  const windowOf = (day: number) => {
    const k = `${week}:${day}`;
    if (picks[k]) return picks[k];
    const p = plannedOn(day)[0];
    if (p) { const h = Math.round((p.atMs - slotStart(week, slotOf(day, 0))) / 3_600_000); return { from: h, to: Math.min(24, h + 2) }; }
    const best = days.find((d) => d.day === day);
    return best ? { from: best.from, to: best.to } : DEFAULT_WINDOW;
  };
  const setWindow = (day: number, from: number, to: number) => { picks[`${week}:${day}`] = { from, to: Math.max(from + 1, to) }; };
  const dayRows = $derived([0, 1, 2, 3, 4, 5, 6].map((day) => { const w = windowOf(day); return dayWindow(bySlot, day, w.from, w.to); }));
  const makeCallup = (d: (typeof dayRows)[number]) => {
    const c = callupFor(d, week, Date.now(), undefined, DAY_NAMES);
    if (!c) return;
    if (!confirm(`Call the raid for ${range(d)} with @everyone?\nPosted to Discord now, then 3 h and 1 h before.\n\n${c.message}`)) return;
    void run(() => createCallup(ui.data, c).then(() => refreshGuild(false)), "Call-up made: posted to Discord within a minute");
  };
  /** The toggle switched off: the call-up cancelled (no more reminders) and "Raid cancelled" posted with its ping. */
  const cancelIt = (when: string, id: string) => {
    if (!confirm(`Cancel the raid of ${when}?\nNo more reminders; "Raid cancelled" is posted to Discord with @everyone.`)) return;
    void run(async () => {
      const ok = await cancelCallup(ui.data, id, true);
      await refreshGuild(false);
      if (ok === false) throw new Error("Call-up cancelled, but Discord refused the \"Raid cancelled\" post: check the webhook");
    }, view.hasWebhook ? "Raid cancelled: posted to Discord" : "Raid cancelled (no Discord webhook: nothing posted)");
  };
  const testIt = (d: (typeof dayRows)[number]) => {
    const c = callupFor(d, week, Date.now(), undefined, DAY_NAMES);
    if (!c || !confirm(`Post a TEST of this call-up to Discord now, with @everyone?\nIt pings everyone in the channel; nothing is planned.`)) return;
    void run(() => testCallup(ui.data, c), "Test posted to Discord with @everyone (nothing planned)");
  };
  const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  // ---- Guests: players outside the static an officer adds (a stand-in while someone is away) ----
  let gName = $state(""), gClass = $state(""), gDays = $state<boolean[]>(Array(7).fill(false)), gFrom = $state(20), gTo = $state(23);
  let gRepeat = $state(false);
  let editing = $state<string | null>(null);
  const guestDays = (m: MemberAvailability) => DAYS.filter((_, day) => viewHours(m, week).slice(day * 24, day * 24 + 24).some(Boolean));
  function editGuest(m: MemberAvailability) {
    editing = m.name; gName = m.name; gClass = m.className;
    const h = viewHours(m, week);
    gDays = DAYS.map((_, day) => h.slice(day * 24, day * 24 + 24).some(Boolean));
    const any = h.findIndex(Boolean);
    if (any >= 0) { const day = Math.floor(any / 24); gFrom = any % 24; let t = gFrom; while (t < 24 && h[slotOf(day, t)]) t++; gTo = t; }
    gRepeat = !ownView(m, week);
  }
  function clearGuest() { editing = null; gName = ""; gClass = ""; gDays = Array(7).fill(false); gFrom = 20; gTo = 23; }
  const guestWeek = () => gDays.reduce((w, on, day) => (on ? setRange(w, day, gFrom, gTo, true, VIEW_BLOCKED) : w), emptyWeek());
  const saveGuestNow = () => {
    const name = gName.trim();
    if (!name) return;
    if (members?.some((m) => m.name.toLowerCase() === name.toLowerCase())) { void run(async () => { throw new Error(`${name} is in the static: they mark their own hours`); }, ""); return; }
    const w = guestWeek();
    void run(async () => {
      if (editing && editing !== name) await saveGuest(ui.data, { name: editing, remove: true });
      // The guest's hours as stored, under the name saved now (a rename starts a new guest: nothing of theirs to keep or clear).
      const guest = guests.find((m) => m.name === name) ?? null;
      await saveGuest(ui.data, { name, className: gClass, ...viewPost(guest, week, w, gRepeat) });
      await load();
      clearGuest();
    }, gRepeat ? `${name} added for every week` : `${name} added for the week of ${weekLabel(week)}`);
  };
  const removeGuest = (name: string) => {
    if (!confirm(`Remove ${name} from the raid plan?`)) return;
    void run(async () => { await saveGuest(ui.data, { name, remove: true }); await load(); if (editing === name) clearGuest(); }, `${name} removed`);
  };
  const range = (d: { day: number; from: number; to: number }) => `${DAY_NAMES[d.day]} ${dateOf(d.day).getUTCDate()}, ${hourLabel(d.from)}–${hourLabel(d.to)}`;
</script>

<!-- The week shown, picked in a calendar: in the left column (My hours) or the header (Everyone). -->
{#snippet weekPicker(full: boolean)}
  <Popover.Root bind:open={picking}>
    <Popover.Trigger class={buttonVariants({ variant: "outline", size: full ? "default" : "sm", class: full ? "w-full justify-between" : "" })} aria-label="Week shown">
      <span class="flex items-center gap-2"><CalendarDays />{weekLabel(week)}</span> <span class="text-xs text-muted-foreground">{weekTag(week, thisWeek)}</span></Popover.Trigger>
    <Popover.Content class="w-auto p-0" align={full ? "start" : "end"}>
      <Calendar.Calendar type="single" weekStartsOn={((RESET_DAY + 1) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6} preventDeselect value={parseDate(week)} placeholder={parseDate(week)}
        minValue={parseDate(thisWeek)} maxValue={parseDate(addWeeks(thisWeek, PLAN_WEEKS)).subtract({ days: 1 })}
        isDateDisabled={(d) => !isPickableReset(d.toString(), thisWeek)} onValueChange={(v) => { if (v) pickDay(v.toString()); }}>
        {#snippet day({ day: d })}<Calendar.Day class={resetWeekOfDate(d.toString()) === week ? "bg-primary/20" : ""} />{/snippet}
      </Calendar.Calendar>
      <p class="px-3 pb-3 text-xs text-muted-foreground">Pick a day: its reset week (Wednesday–Tuesday) is shown. This week to 3 weeks ahead.</p>
    </Popover.Content>
  </Popover.Root>
{/snippet}

<Panel title="Raid plan">
  {#snippet actions()}
    {#if summary && tab === "guild"}{@render weekPicker(false)}{/if}
    {#if summary}<ToggleGroup.Root type="single" variant="outline" size="sm" aria-label="View" value={tab} onValueChange={(v) => { if (v) { tab = v as typeof tab; } }}>
      <ToggleGroup.Item value="mine">My hours</ToggleGroup.Item><ToggleGroup.Item value="guild">Everyone (summary)</ToggleGroup.Item>
    </ToggleGroup.Root>{/if}{/snippet}
  <p class="hint">Times are server time ({zoneName}){localDiffers ? ", which may differ from your clock" : ""}. Hatched hours are
    blocked for everyone: {VIEW_BLOCKED.map((b) => `${DAYS[b.day]} ${hourLabel(b.from)}–${hourLabel(b.to)} ${b.label.toLowerCase()}`).join(", ")}.</p>
  {#if loadError}<p class="hint error">{loadError} <Button variant="ghost" size="sm" onclick={() => { loaded = false; void load(); }}>Try again</Button></p>{/if}
</Panel>

{#if !loaded}<p class="hint">Loading…</p>
{:else if tab === "mine" || !summary}
<!-- Two columns (the approved redesign, issue #234): the week, how to save it and the range form left; the grid right. Stacked when narrow. -->
<div class="@container w-full"><div class="flex flex-col gap-x-4 @3xl:flex-row @3xl:items-start">
<Panel class="@3xl:w-72 @3xl:shrink-0" title="Week">
  <div class="flex flex-col gap-3">
    {@render weekPicker(true)}
    <div class="flex flex-col gap-2 border-t pt-3">
      <label class="flex cursor-pointer items-center justify-between gap-3 text-sm">Repeat every week <Switch checked={repeat} onCheckedChange={(v) => { repeat = v; dirty = true; }} /></label>
      <p class="hint small">{repeat
        ? "On: your usual hours, for every week without hours of its own."
        : `Off: saved for ${weekLabel(week)} only; your usual hours stay for the other weeks.`}</p>
      <span class="dim text-sm">{hoursCount} h free{own ? ` · own hours for ${weekLabel(week)}` : mine ? " · your usual hours" : ""}</span>
      {#if own}<Button variant="ghost" size="sm" class="self-start" disabled={gs.busy} onclick={backToEvery} title="Forget {weekLabel(week)}'s own hours: your every-week hours count again">Use my usual hours</Button>{/if}
    </div>
    <div class="flex gap-2">
      <Button variant="outline" size="sm" class="flex-1" disabled={!dirty || gs.busy} onclick={reset}>Undo changes</Button>
      <Button size="sm" class="flex-1" disabled={!dirty || gs.busy} onclick={save}>Save</Button>
    </div>
    {#if dirty}<p class="hint warn">Not saved yet.</p>{/if}
    <form class="range border-t pt-3" onsubmit={(e) => { e.preventDefault(); applyRange(); }}>
      <NativeSelect size="sm" bind:value={rDay} aria-label="Day">{#each DAY_NAMES as d, i}<NativeSelectOption value={i}>{d}</NativeSelectOption>{/each}</NativeSelect>
      <label>from <NativeSelect size="sm" bind:value={rFrom}>{#each Array(24) as _, h}<NativeSelectOption value={h}>{hourLabel(h)}</NativeSelectOption>{/each}</NativeSelect></label>
      <label>to <NativeSelect size="sm" bind:value={rTo}>{#each Array(24) as _, h}<NativeSelectOption value={h + 1}>{hourLabel(h + 1)}</NativeSelectOption>{/each}</NativeSelect></label>
      <ToggleGroup.Root type="single" variant="outline" size="sm" aria-label="Free or not" value={rFree ? "free" : "busy"} onValueChange={(v) => { if (v) { rFree = v === "free"; } }}>
        <ToggleGroup.Item value="free">Free</ToggleGroup.Item><ToggleGroup.Item value="busy">Not free</ToggleGroup.Item>
      </ToggleGroup.Root>
      <Button type="submit" variant="outline" size="sm" disabled={rTo <= rFrom}>Apply</Button>
    </form>
  </div>
</Panel>

<Panel class="min-w-0 flex-1" title="My hours · {weekLabel(week)}" count="{hoursCount} h free · click or drag over hours to mark them, again to clear">
  <div class="legend" aria-label="Colours">
    <span><i class="free"></i>Free every week</span>
    {#if !repeat}<span><i class="freeWeek"></i>Free only {weekLabel(week)}</span>{/if}
    <span><i class="busy"></i>Not free every week</span>
    {#if !repeat}<span><i class="busyWeek"></i>Not free only {weekLabel(week)}</span>{/if}
    <span><i class="blocked"></i>Blocked</span>
  </div>
  <div class="grid" role="group" aria-label="My free hours" onpointerup={() => (painting = null)} onpointerleave={() => (painting = null)}>
    <div class="corner"></div>
    {#each DAYS as d, day}<div class="day">
      {#if lines[day]?.weekly}<span class="reset-cap">Weekly reset</span>{/if}<b>{d}</b> <span class="dim">{dateOf(day).getUTCDate()}</span>
      <Button variant="ghost" size="xs" class="h-5 px-1.5 text-xs" title={dayFull(day) ? `Clear ${DAY_NAMES[day]}` : `Free all ${DAY_NAMES[day]}`} onclick={() => change(setDay(draft, day, !dayFull(day)))}>{dayFull(day) ? "Clear" : "All day"}</Button>
    </div>{/each}
    {#each Array(24) as _, h}
      <div class="hour">{hourLabel(h)}</div>
      {#each DAYS as _, day}{@const s = slotOf(day, h)}{@const b = blockOf(s, VIEW_BLOCKED)}
        {@const l = lineIn(day, h)}<button type="button" class="cell {b ? '' : kind(s)}" class:blocked={b} class:now={s === nowSlot} disabled={!!b}
          class:reset-weekly={l?.weekly} class:reset-daily={l && !l.weekly} style:--at={l ? l.at - h : null}
          aria-label="{DAY_NAMES[day]} {hourLabel(h)}: {b ?? (draft[s] ? 'free' : 'not free')}" aria-pressed={draft[s]}
          title={(l ? `${l.weekly ? "Weekly" : "Daily"} reset · ` : "") + (b ? `${b}: blocked` : `${DAY_NAMES[day]} ${hourLabel(h)}–${hourLabel(h + 1)}`)}
          onpointerdown={(e) => paintStart(s, e)} onpointerenter={() => paint(s)} onkeydown={(e) => toggleKey(s, e)}></button>
      {/each}
    {/each}
  </div>
</Panel>
</div></div>
{:else}
<Panel>
  <p class="dim">{members?.length ?? 0} of {view.memberCount} members marked their hours{notMarked ? ` · ${notMarked} not yet` : ""}{guests.length ? ` · ${guests.length} ${guests.length === 1 ? "guest" : "guests"}` : ""}.</p>
  <h3 class="mt-4 mb-2 text-sm font-semibold">Call-ups, {weekTag(week, thisWeek)} ({weekLabel(week)})</h3>
  <ol class="best">{#each dayRows as d (d.day)}{@const on = plannedOn(d.day)}{@const best = days.find((x) => x.day === d.day)}
    <li><div class="what"><b>{DAY_NAMES[d.day]} {dateOf(d.day).getUTCDate()}</b>
      {#if plans && !on.length}<span class="inline-flex items-center gap-1 text-sm">
        <NativeSelect size="sm" value={String(d.from)} aria-label="From" onchange={(e) => setWindow(d.day, +e.currentTarget.value, d.to)}>{#each Array(24) as _, h}<NativeSelectOption value={String(h)}>{hourLabel(h)}</NativeSelectOption>{/each}</NativeSelect>
        –<NativeSelect size="sm" value={String(d.to)} aria-label="To" onchange={(e) => setWindow(d.day, d.from, +e.currentTarget.value)}>{#each Array(24) as _, h}<NativeSelectOption value={String(h + 1)} disabled={h + 1 <= d.from}>{hourLabel(h + 1)}</NativeSelectOption>{/each}</NativeSelect></span>
      {:else if !on.length}{" · "}{hourLabel(d.from)}–{hourLabel(d.to)}{/if}
      {" · "}{d.count} free{#if d.count}{" · "}{d.classes.map(([c, n]) => `${c} ${n}`).join(", ")}{/if}
      <div class="dim">{d.who.length ? d.who.map((w) => (w.guest ? `${w.name} (guest)` : w.name)).join(", ") : "Nobody marked these hours yet"}{#if best && (best.from !== d.from || best.to !== d.to)} · most free: {best.count} at {hourLabel(best.from)}–{hourLabel(best.to)}{/if}</div></div>
      {#if plans}<div class="callup">
        {#if on.length}{#each on as c (c.id)}
          <label class="flex cursor-pointer items-center gap-2 text-sm" title="On: reminders before it. Switch off to cancel the raid and post &quot;Raid cancelled&quot; (@everyone)">
            <Switch checked disabled={gs.busy} onCheckedChange={() => cancelIt(`${DAY_NAMES[d.day]} ${clock(c.atMs)}`, c.id)} />Call-up on, {clock(c.atMs)}</label>{/each}
        {:else}{@const c = callupFor(d, week, ui.now)}
          {#if !c}<span class="dim">Already begun</span>
          {:else}
            <label class="flex cursor-pointer items-center gap-2 text-sm" title="@everyone, the names of those free, 'Your spot is not guaranteed': posted now, 3 h and 1 h before">
              <Switch checked={false} disabled={gs.busy} onCheckedChange={() => makeCallup(d)} />Make a call-up</label>
            <Button variant="ghost" size="sm" disabled={gs.busy || !view.hasWebhook} onclick={() => testIt(d)}
              title={view.hasWebhook ? "Post it once to Discord with @everyone, to check the ping: nothing planned" : "Set a Discord webhook first"}>Test ping</Button>{/if}{/if}
      </div>{/if}
    </li>{/each}</ol>

  <div class="grid heat" role="group" aria-label="Members free per hour">
    <div class="corner"></div>
    {#each DAYS as d, day}<div class="day">{#if lines[day]?.weekly}<span class="reset-cap">Weekly reset</span>{/if}<b>{d}</b> <span class="dim">{dateOf(day).getUTCDate()}</span></div>{/each}
    {#each Array(24) as _, h}
      <div class="hour">{hourLabel(h)}</div>
      {#each DAYS as _, day}{@const s = slotOf(day, h)}{@const b = blockOf(s, VIEW_BLOCKED)}{@const n = bySlot[s]?.length ?? 0}
        {@const l = lineIn(day, h)}<button class="cell" class:blocked={b} class:now={s === nowSlot} class:picked={picked === s} disabled={!!b}
          class:reset-weekly={l?.weekly} class:reset-daily={l && !l.weekly} style:--at={l ? l.at - h : null}
          style:--level={n / most} aria-label="{DAY_NAMES[day]} {hourLabel(h)}: {b ?? `${n} free`}"
          title={(l ? `${l.weekly ? "Weekly" : "Daily"} reset · ` : "") + (b ? `${b}: blocked` : `${DAY_NAMES[day]} ${hourLabel(h)}: ${n} free`)} onclick={() => (picked = picked === s ? null : s)}>{n || ""}</button>
      {/each}
    {/each}
  </div>
  {#if picked !== null}
    <h3 class="mt-4 mb-2 text-sm font-semibold">{DAY_NAMES[Math.floor(picked / 24)]} {hourLabel(picked % 24)}–{hourLabel(picked % 24 + 1)} · {pickedWho.length} free</h3>
    {#if pickedWho.length}<p>{classesOf(pickedWho).map(([c, n]) => `${c} ${n}`).join(" · ")}</p>
      <ul class="who">{#each pickedWho as w (w.name)}<li>{w.name}{w.guest ? " (guest)" : ""} <span class="dim">{w.className || NO_CLASS}</span></li>{/each}</ul>
    {:else}<p class="hint">Nobody free at this hour.</p>{/if}
  {:else}<p class="hint small">Click an hour to see who is free and their classes.</p>{/if}
</Panel>

{#if plans || guests.length}<Panel title="Guests (not in the static)" count={guests.length}>
  <p class="hint">A stand-in while someone is away: their name, class and the days they can come count in the plan and the call-ups
    like a member's, without inviting them to the static.{plans ? "" : " Officers add them."}</p>
  {#if guests.length}<ul class="mb-3 space-y-1">{#each guests as m (m.name)}
    <li class="flex flex-wrap items-center gap-2 text-sm"><b>{m.name}</b> <span class="dim">{m.className || NO_CLASS}</span>
      <span class="dim">· {guestDays(m).join(", ") || `no hours ${weekTag(week, thisWeek)}`}{ownView(m, week) ? ` (only ${weekLabel(week)})` : ""}</span>
      {#if plans}<span class="grow"></span><Button variant="ghost" size="sm" disabled={gs.busy} onclick={() => editGuest(m)}>Edit</Button>
        <Button variant="ghost" size="sm" disabled={gs.busy} onclick={() => removeGuest(m.name)}>Remove</Button>{/if}</li>{/each}</ul>{/if}
  {#if plans}<form class="space-y-2" onsubmit={(e) => { e.preventDefault(); saveGuestNow(); }}>
    <div class="flex flex-wrap items-center gap-2">
      <Input class="h-8 w-48" bind:value={gName} placeholder="Name" aria-label="Guest name" maxlength={64} />
      <NativeSelect size="sm" bind:value={gClass} aria-label="Class"><NativeSelectOption value="">Class…</NativeSelectOption>{#each CLASSES as c}<NativeSelectOption value={c}>{c}</NativeSelectOption>{/each}</NativeSelect>
      <label class="inline-flex items-center gap-1 text-sm text-muted-foreground">from <NativeSelect size="sm" bind:value={gFrom}>{#each Array(24) as _, h}<NativeSelectOption value={h}>{hourLabel(h)}</NativeSelectOption>{/each}</NativeSelect></label>
      <label class="inline-flex items-center gap-1 text-sm text-muted-foreground">to <NativeSelect size="sm" bind:value={gTo}>{#each Array(24) as _, h}<NativeSelectOption value={h + 1}>{hourLabel(h + 1)}</NativeSelectOption>{/each}</NativeSelect></label>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      {#each DAYS as d, day}<label class="inline-flex items-center gap-1.5 text-sm"><Checkbox checked={gDays[day]} onCheckedChange={(v) => { gDays[day] = !!v; }} />{d} {dateOf(day).getUTCDate()}</label>{/each}
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <label class="flex cursor-pointer items-center gap-2 text-sm"><Switch checked={gRepeat} onCheckedChange={(v) => { gRepeat = v; }} />Repeat every week</label>
      <span class="text-xs text-muted-foreground">{gRepeat ? "Every week without hours of its own" : `Only ${weekLabel(week)}`}</span>
      <span class="grow"></span>
      {#if editing}<Button variant="ghost" size="sm" onclick={clearGuest}>Cancel</Button>{/if}
      <Button type="submit" size="sm" disabled={gs.busy || !gName.trim() || !gDays.some(Boolean) || gTo <= gFrom}>{editing ? "Save guest" : "Add guest"}</Button>
    </div>
  </form>{/if}
</Panel>{/if}
{/if}

<style>
  .grow { flex: 1; }
  .small { font-size: var(--fs-sm); }
  .warn { color: var(--warn-ink); }
  .range { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0 12px; }
  .range label { display: inline-flex; align-items: center; gap: 6px; color: var(--muted-foreground); }
  .grid { display: grid; grid-template-columns: 48px repeat(7, minmax(36px, 1fr)); gap: 2px; user-select: none; touch-action: none; max-width: 760px; }
  .day { display: flex; flex-direction: column; align-items: center; font-size: var(--fs-sm); padding-bottom: 4px; }
  .hour { font-size: var(--fs-xs); color: var(--faint); text-align: right; padding-right: 6px; line-height: 18px; font-variant-numeric: tabular-nums; }
  .cell { height: 18px; border-radius: 3px; background: var(--ground); cursor: pointer; border: 1px solid transparent; padding: 0; }
  /* My hours: free / not free every week (dark green / red), or only this week (light green / orange). */
  .cell.free, .legend .free { background: var(--ok-fill); }
  .cell.freeWeek, .legend .freeWeek { background: #7fd68f; }
  .cell.busy, .legend .busy { background: color-mix(in srgb, #c0392b 55%, var(--ground)); }
  .cell.busyWeek, .legend .busyWeek { background: #ec8a2f; }
  .legend .blocked { background: repeating-linear-gradient(135deg, var(--raised) 0 3px, var(--ground) 3px 6px); }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0 0 10px; font-size: var(--fs-sm); color: var(--muted-foreground); }
  .legend span { display: inline-flex; align-items: center; gap: 6px; }
  .legend i { width: 14px; height: 10px; border-radius: 2px; display: inline-block; }
  .cell.now { border-color: var(--gold-ink); }
  /* The resets (domain resetLines): a line where the reset falls, inside the cell of its hour; the caption over Wednesday. */
  .cell.reset-weekly, .cell.reset-daily { position: relative; }
  .cell.reset-weekly::before, .cell.reset-daily::before { content: ""; position: absolute; left: -2px; right: -2px; top: calc(var(--at, 0) * 100% - 2px);
    pointer-events: none; z-index: 1; }
  .cell.reset-weekly::before { height: 3px; background: var(--destructive); }
  .cell.reset-daily::before { height: 2px; background: color-mix(in srgb, var(--gold) 85%, transparent); }
  .reset-cap { font-size: var(--fs-xs); font-weight: 600; line-height: 1; color: var(--destructive); white-space: nowrap; }
  .cell.blocked { cursor: not-allowed; background: repeating-linear-gradient(135deg, var(--raised) 0 4px, var(--ground) 4px 8px); }
  .heat .cell { font-size: var(--fs-xs); color: var(--text); font-variant-numeric: tabular-nums;
    background: color-mix(in srgb, var(--primary) calc(var(--level, 0) * 85%), var(--ground)); }
  .heat .cell.blocked { background: repeating-linear-gradient(135deg, var(--raised) 0 4px, var(--ground) 4px 8px); }
  .heat .cell.picked { outline: 2px solid var(--text); outline-offset: -1px; }
  .best { padding-left: 20px; margin: 4px 0 14px; }
  .best li { margin-bottom: 6px; }
  .best li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 16px; }
  .callup { display: flex; gap: 6px; justify-content: flex-end; }
  .who { columns: 2; padding-left: 18px; margin: 4px 0; }
  h3 { font-size: var(--fs-lg); margin: 14px 0 6px; }
</style>
