<script lang="ts">
  // Players › Compare: two characters' official profiles (two CharacterSheets, each read once) as rows: the profile's
  // numbers, every gear / accessory / arcana slot with both pieces, pet and wings, Daevanion, skills, and Genus when
  // both are yours (read in game). Δ = the left minus the right: green where the left is ahead. Swap only swaps the
  // columns here: the header and the other tabs keep the opened character.
  import type { Component } from "svelte";
  import Fold from "$lib/components/app/Fold.svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import ArrowLeftRight from "@lucide/svelte/icons/arrow-left-right";
  import UserSearch from "@lucide/svelte/icons/user-search";
  import UserIcon from "@lucide/svelte/icons/user";
  import PawPrint from "@lucide/svelte/icons/paw-print";
  import Feather from "@lucide/svelte/icons/feather";
  import Hexagon from "@lucide/svelte/icons/hexagon";
  import Zap from "@lucide/svelte/icons/zap";
  import ChartColumn from "@lucide/svelte/icons/chart-column";
  import Gauge from "@lucide/svelte/icons/gauge";
  import Brain from "@lucide/svelte/icons/brain";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Check from "@lucide/svelte/icons/check";
  import type { Piece } from "../../domain/armory.ts";
  import { bisLines, bisSlot, checkBis, idealNames, isIdeal, slotLabel } from "../../domain/bis.ts";
  import { boardRows, diffRows, diffText, gearRows, pieceLevel, pieceLines, pieceText, profileRows, skillRows, slotPairs, statRows, type DiffRow, type LinePair } from "../../domain/compare.ts";
  import { genusTotal, shownPreset, statName, isPct, type GenusRead } from "../../domain/genus.ts";
  import { classIcon } from "../classes.ts";
  import { slotIcon, statIcon } from "../icons.ts";
  import { ui } from "../state.svelte.ts";
  import { BIS, type CharacterSheet } from "./sheet.svelte.ts";

  let { a, b, onother, onretry }: { a: CharacterSheet; b: CharacterSheet | null; onother: () => void; onretry: () => void } = $props();
  // Swapped for this side B only: a new one starts unswapped.
  let swappedFor = $state<string | null>(null);
  const keyOf = (s: CharacterSheet) => `${s.found.serverId}|${s.found.characterId}`;
  const swapped = $derived(!!b && swappedFor === keyOf(b));
  const L = $derived(swapped && b ? b : a), R = $derived(swapped && b ? a : b);

  const pieces = (s: CharacterSheet) => s.all.map((p) => ({ piece: p, detail: s.details[p.slot] }));
  const boardsOf = (s: CharacterSheet) => (s.profile?.boards ?? []).map((bd) => s.boards[bd.id] ?? null);
  const ready = $derived(!!L.profile && !!R?.profile);
  // Genus: only characters of yours, read in game (kept by name).
  const genusOf = (name: string): GenusRead | null => ui.data.genus?.[name] ?? Object.entries(ui.data.genus ?? {}).find(([n]) => n.toLowerCase() === name.toLowerCase())?.[1] ?? null;
  const genusList = (g: GenusRead) => genusTotal(g, shownPreset(g)).map((r) => ({ key: String(r.stat), name: statName(r.stat), value: isPct(r.stat) ? r.value / 100 : r.value, pct: isPct(r.stat) }));
  const gL = $derived(genusOf(L.found.name)), gR = $derived(R ? genusOf(R.found.name) : null);
  const ideal = (s: CharacterSheet, p: Piece | null) => {
    const slot = p && bisSlot(p.slotName), lines = slot ? bisLines(BIS.classes, ui.data.bis, s.className, slot) : null;
    return p && lines && s.details[p.slot] ? checkBis(lines, s.details[p.slot] ?? null) : null;
  };
  const val = (v: number | null, pct: boolean) => (v == null ? "—" : pct ? `${Math.round(v * 100) / 100}%` : v.toLocaleString("en-US"));
  const tone = (d: number) => (d > 0 ? "text-[var(--ok-ink)]" : d < 0 ? "text-[var(--negative)]" : "text-muted-foreground");
  // A slot row opens on both pieces' lines (one open at a time).
  let openSlot = $state<string | null>(null);
  const idealOf = (s: CharacterSheet, p: Piece | null) => { const slot = p && bisSlot(p.slotName); return idealNames(slot ? bisLines(BIS.classes, ui.data.bis, s.className, slot) : null); };
  /** What a side shows instead of its lines: "—" empty slot, "Reading…", "Not read"; null = its lines are there. */
  const sideState = (s: CharacterSheet, p: Piece | null) => (!p ? "—" : s.details[p.slot] === undefined ? (s.errors[p.slot] ? "Not read" : "Reading…") : s.details[p.slot] === null ? "Not read" : null);
  const KIND: Record<LinePair["kind"], string> = { main: "Main stats", sub: "Bonus lines", stone: "Manastones", skill: "Skills" };
  const reading = (s: CharacterSheet) => (s.reading ? ` · reading ${s.reading.read} / ${s.reading.total}` : "");
</script>

{#snippet who(s: CharacterSheet)}<span class="inline-flex min-w-0 items-center gap-1.5">
  <span class="grid size-7 shrink-0 place-items-center rounded-md bg-muted">{#if s.profile && classIcon(s.profile.className)}<img class="size-5 object-contain" src={classIcon(s.profile.className)} alt="">{:else}<UserIcon class="size-4 text-muted-foreground" />{/if}</span>
  <span class="truncate">{s.found.name}</span><span class="text-xs font-normal text-muted-foreground">{s.found.serverName}</span></span>{/snippet}

{#snippet head(first = "")}<Table.Header><Table.Row class="hover:bg-transparent"><Table.Head>{first}</Table.Head>
  <Table.Head class="text-right">{L.found.name}</Table.Head><Table.Head class="text-right">{R?.found.name}</Table.Head><Table.Head class="w-16 text-right">Δ</Table.Head></Table.Row></Table.Header>{/snippet}

{#snippet rows(list: DiffRow[], icon: ((name: string) => Component) | null = null, empty = "Nothing to compare.")}
  {#if list.length}<Table.Root>{@render head()}
    <Table.Body>{#each list as r (r.key)}{@const I = icon?.(r.name)}<Table.Row>
      <Table.Cell><span class="inline-flex items-center gap-2">{#if I}<I class="size-4 text-muted-foreground" />{/if}{r.name}</span></Table.Cell>
      <Table.Cell class="text-right tabular-nums">{val(r.a, r.pct)}</Table.Cell><Table.Cell class="text-right tabular-nums">{val(r.b, r.pct)}</Table.Cell>
      <Table.Cell class="text-right tabular-nums {tone(r.diff)}">{diffText(r)}</Table.Cell></Table.Row>{/each}</Table.Body>
  </Table.Root>{:else}<p class="hint m-0">{empty}</p>{/if}
{/snippet}

{#snippet side(s: CharacterSheet, p: Piece | null)}{@const c = ideal(s, p)}
  {#if p}<span class="inline-flex min-w-0 items-center gap-2">
    <span class="relative grid size-8 shrink-0 place-items-center rounded-md bg-muted">{#if p.icon}<img src={p.icon} alt="" class="size-8 rounded-md" loading="lazy">{:else}{@const I = slotIcon(bisSlot(p.slotName))}<I class="size-4 text-muted-foreground" />{/if}</span>
    <span class="flex min-w-0 flex-col"><span class="truncate grade-{p.grade}" title={p.name}>{pieceText(p)}</span>
      {#if c}<span class="text-xs text-muted-foreground">{c.has} / {c.lines.length} ideal lines</span>{:else if s.details[p.slot] === undefined && !s.errors[p.slot]}<span class="text-xs text-muted-foreground">Reading…</span>{/if}</span></span>
  {:else}<span class="text-muted-foreground">—</span>{/if}
{/snippet}

{#snippet lineVal(l: LinePair, side: "a" | "b", names: Set<string>)}{@const v = l[side]}
  {#if v == null}<span class="text-muted-foreground">—</span>
  {:else}<span class={["inline-flex items-center justify-end gap-1 tabular-nums", l.better === side && "text-[var(--ok-ink)]", l.better && l.better !== side && "text-muted-foreground"]}>
    {#if l.added?.[side]}<span class="rounded-sm bg-muted px-1 text-[10px] text-muted-foreground" title="Philosopher's Stone line">P</span>{/if}
    {#if (l.kind === "sub" || l.kind === "skill") && isIdeal(names, l.name)}<Check class="size-3 text-[var(--star)]" aria-label="ideal line" />{/if}{v}</span>{/if}
{/snippet}

{#snippet slotLines(a: Piece | null, b: Piece | null)}
  {@const sa = sideState(L, a)}{@const sb = sideState(R!, b)}
  {@const list = pieceLines(sa ? null : (L.details[a!.slot] ?? null), sb ? null : (R!.details[b!.slot] ?? null))}
  {@const na = idealOf(L, a)}{@const nb = idealOf(R!, b)}
  <div class="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-6 gap-y-0.5 text-sm">
    {#if sa || sb}<span></span><span class="text-right text-xs text-muted-foreground">{sa ?? ""}</span><span class="text-right text-xs text-muted-foreground">{sb ?? ""}</span>{/if}
    {#each list as l, i (i)}{@const I = statIcon(l.name)}
      {#if i === 0 || list[i - 1].kind !== l.kind}<span class="col-span-3 mt-1.5 text-xs text-muted-foreground">{KIND[l.kind]}</span>{/if}
      <span class="inline-flex min-w-0 items-center gap-2 truncate"><I class="size-3.5 shrink-0 text-muted-foreground" />{l.name}</span>
      {@render lineVal(l, "a", na)}{@render lineVal(l, "b", nb)}
    {:else}{#if !sa && !sb}<span class="col-span-3 text-muted-foreground">No lines on either piece.</span>{/if}{/each}
  </div>
  <p class="hint mb-0 mt-2">Green = the higher value · ✓ an ideal line for the class · P a Philosopher's Stone line.</p>
{/snippet}

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-center gap-2 text-sm font-semibold">
    {@render who(L)}
    {#if R}<span class="text-muted-foreground">vs</span>{@render who(R)}{/if}
    <span class="ml-auto flex gap-2">
      {#if R}<Button size="sm" variant="outline" onclick={() => { swappedFor = swapped || !b ? null : keyOf(b); }}><ArrowLeftRight />Swap</Button>{/if}
      <Button size="sm" variant="outline" onclick={onother}><UserSearch />Other</Button></span>
  </div>
  {#if !R}<p class="hint m-0">Pick a character to compare with: Other, then search and open them.</p>
  {:else}
    <p class="hint m-0">Δ = {L.found.name} minus {R.found.name}: green where {L.found.name} is ahead.</p>
    {#if L.eqError || R.eqError}<p class="hint error m-0">Equipment not read for {[L, R].filter((s) => s.eqError).map((s) => `${s.found.name} (${s.eqError})`).join(", ")}: no slots or skills to compare.</p>{/if}
    {#if b?.error}<p class="hint error m-0">{b.found.name}'s profile could not be read ({b.error}). <Button variant="link" size="sm" class="px-1" onclick={onretry}>Try again</Button></p>
    {:else if !ready}<p class="hint m-0">Reading both profiles…</p>
    {:else}
      {@render rows(profileRows(L.profile!, R.profile!), (n) => (n === "Combat power" ? Gauge : n === "Item level" ? ChartColumn : UserIcon))}
      {#if L.eq && R.eq}
        <Table.Root>{@render head(`Equipment${reading(L) || reading(R)}`)}
          <Table.Body>{#each slotPairs(L.eq, R.eq) as s (s.slot)}{@const slot = bisSlot(s.slot)}{@const I = slotIcon(slot)}{@const d = pieceLevel(s.a) - pieceLevel(s.b)}{@const open = openSlot === s.slot}
            <Table.Row class="cursor-pointer" onclick={() => (openSlot = open ? null : s.slot)}>
            <Table.Cell class="text-muted-foreground"><button type="button" data-slot="slot-toggle" aria-expanded={open} class="inline-flex items-center gap-2 text-left hover:text-foreground"
              onclick={(e) => { e.stopPropagation(); openSlot = open ? null : s.slot; }}><ChevronRight class={["size-3.5 transition-transform", open && "rotate-90"]} /><I class="size-4" />{slot ? slotLabel(slot) : s.slot}</button></Table.Cell>
            <Table.Cell class="max-w-56 whitespace-normal">{@render side(L, s.a)}</Table.Cell>
            <Table.Cell class="max-w-56 whitespace-normal">{@render side(R, s.b)}</Table.Cell>
            <Table.Cell class="text-right tabular-nums {tone(d)}">{d ? (d > 0 ? `+${d}` : `−${-d}`) : ""}</Table.Cell></Table.Row>
            {#if open}<Table.Row class="hover:bg-transparent"><Table.Cell colspan={4} class="bg-muted/40 p-3 whitespace-normal">{@render slotLines(s.a, s.b)}</Table.Cell></Table.Row>{/if}{/each}
            <Table.Row><Table.Cell class="text-muted-foreground"><span class="inline-flex items-center gap-2"><PawPrint class="size-4" />Pet</span></Table.Cell>
              {#each [L.eq, R.eq] as e}<Table.Cell>{#if e.pet}{e.pet.name}{e.pet.level != null ? ` · Lv ${e.pet.level}` : ""}{:else}<span class="text-muted-foreground">—</span>{/if}</Table.Cell>{/each}
              <Table.Cell class="text-right tabular-nums {tone((L.eq.pet?.level ?? 0) - (R.eq.pet?.level ?? 0))}">{diffText({ diff: (L.eq.pet?.level ?? 0) - (R.eq.pet?.level ?? 0), pct: false })}</Table.Cell></Table.Row>
            <Table.Row><Table.Cell class="text-muted-foreground"><span class="inline-flex items-center gap-2"><Feather class="size-4" />Wings</span></Table.Cell>
              {#each [L.eq, R.eq] as e}<Table.Cell>{#if e.wing}<span class="grade-{e.wing.grade}">{e.wing.name}</span>{:else}<span class="text-muted-foreground">—</span>{/if}</Table.Cell>{/each}<Table.Cell></Table.Cell></Table.Row>
          </Table.Body>
        </Table.Root>
      {/if}
      <Fold title="Daevanion" note="all boards added up">
        {@render rows(boardRows(boardsOf(L), boardsOf(R)), () => Hexagon)}
        <p class="hint mb-1">Skill levels from the boards</p>{@render rows(boardRows(boardsOf(L), boardsOf(R), "skills"), () => Zap)}</Fold>
      {#if L.eq && R.eq}<Fold title="Skills" note="levels, 0 = not learned">
        {#if L.className !== R.className}<p class="hint mt-0">{L.className} and {R.className}: different classes, different skills.</p>{/if}
        {@render rows(skillRows(L.eq, R.eq), () => Zap)}</Fold>{/if}
      <Fold title="Stats" note="primary and god stats">{@render rows(statRows(L.profile!, R.profile!), statIcon)}</Fold>
      <Fold title="Stats from gear" note="every piece's lines added up{reading(L) || reading(R)}">{@render rows(gearRows(pieces(L), pieces(R)), statIcon)}</Fold>
      {#if gL && gR}<Fold title="Genus Insight" note="both yours, as read in game">{@render rows(diffRows(genusList(gL), genusList(gR)), () => Brain)}</Fold>
      {:else}<p class="hint m-0">Genus Insight: only between your own characters (the game sends no one else's).</p>{/if}
    {/if}
  {/if}
</div>
