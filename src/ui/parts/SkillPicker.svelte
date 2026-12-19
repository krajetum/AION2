<script lang="ts">
  // Settings › Overlays: the skill cooldowns overlay's switch and what it shows, picked among the skills the meter saw
  // the character played use (after its first cast) and the timed buffs it saw on them (after the first time on):
  // two sections, never mixed (the player's wish, 2026-12-16). One list per character; the overlay follows the
  // character in game. In the browser preview the demo's skills, in memory only.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import Panel from "$lib/components/app/Panel.svelte";
  import { setSkillPick } from "../../app/skill-tracker.ts";
  import { skillIconUrl } from "../../domain/meter.ts";
  import { cdText, filterBuffs, picksOf, SKILL_SQUARE_SIZES, togglePick, trackerKey, type BuffGroup } from "../../domain/skill-tracker.ts";
  import { sendSkillPicks, skillOverlay, skillOverlayMode, skillSquareSize, unlinkAllSkillSquares } from "../../infra/meter.ts";
  import { isDesktop } from "../../infra/system.ts";
  import { act } from "../actions.ts";
  import { demoSeen } from "../skill-tracker.ts";
  import { ui } from "../state.svelte.ts";

  const ROW = "flex min-h-10 items-center justify-between gap-4 border-b border-border/60 py-2 last:border-b-0";
  const name = $derived(ui.meter?.profile?.name);
  const demo = $derived(!!ui.meter?.demo);
  let demoTick = $state(0); // the demo list lives outside the save: a tick redraws it
  const list = $derived.by(() => {
    void demoTick;
    if (!demo) return name ? ui.data.skillTracker[trackerKey(name)] : undefined;
    const l = demoSeen(ui.meter); // a plain object outside the save: a copy, so a tick shows
    return l && { seen: { ...l.seen }, buffs: { ...l.buffs }, picked: [...l.picked] };
  });
  const seen = $derived(list ? Object.entries(list.seen).map(([id, s]) => ({ id: +id, ...s })).sort((a, b) => a.name.localeCompare(b.name)) : []);
  const buffs = $derived(list?.buffs ? Object.entries(list.buffs).map(([id, b]) => ({ id: +id, ...b })).sort((a, b) => a.name.localeCompare(b.name)) : []);
  // The Buffs section's search (2026-12-19, buff-groups.plan.md): by name, ticked ones always listed; then its groups.
  let buffSearch = $state("");
  $effect(() => { void name; buffSearch = ""; }); // another character: its list unfiltered
  const shownBuffs = $derived(filterBuffs(buffs, buffSearch, list?.picked ?? []));
  const GROUPS: [BuffGroup, string][] = [["class", "Class"], ["consumable", "Consumables"], ["other", "Other (common buffs and debuffs)"]];
  const grouped = $derived(GROUPS.map(([g, title]) => ({ g, title, items: shownBuffs.filter((b) => (b.kind ?? "other") === g) })).filter((x) => x.items.length));

  function pick(skill: number) {
    if (!name) return;
    if (demo) { const l = demoSeen(ui.meter); if (l) togglePick(l, skill); demoTick++; return; }
    act(() => setSkillPick(ui.data, name, skill)).then(() => sendSkillPicks(picksOf(ui.data.skillTracker[trackerKey(name)])));
  }
</script>

{#snippet row(id: number, label: string, icon: string | undefined, ms: number)}
  {@const at = list?.picked.indexOf(id) ?? -1}
  <li><label class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60">
    <Checkbox checked={at >= 0} onCheckedChange={() => pick(id)} aria-label="Show {label}" />
    {#if icon}<img class="size-6 rounded" src={skillIconUrl(icon)} alt="" loading="lazy">{:else}<span class="size-6 rounded bg-secondary" aria-hidden="true"></span>{/if}
    <span class="min-w-0 flex-1 truncate">{label}</span>
    {#if at >= 0}<span class="text-xs text-primary tabular-nums">#{at + 1}</span>{/if}
    {#if ms > 0}<span class="text-xs text-muted-foreground tabular-nums">{cdText(ms)}{ms < 60_000 ? " s" : ""}</span>{/if}
  </label></li>
{/snippet}

<Panel title="Skill cooldowns and buffs">
  <label class="{ROW} cursor-pointer"><span>Skill cooldowns overlay</span>
    <Switch checked={ui.data.settings.skillOverlay} disabled={!isDesktop()}
      onCheckedChange={(v) => act(() => { ui.data.settings.skillOverlay = v; skillOverlay(v).catch((e) => console.warn("Skill overlay", e)); })} /></label>
  <div class={ROW}><span>Show</span>
    <ToggleGroup.Root type="single" variant="outline" size="sm" value={ui.data.settings.skillOverlayMode} disabled={!isDesktop()}
      onValueChange={(v) => { if (v !== "combat" && v !== "always") return; act(() => { ui.data.settings.skillOverlayMode = v; skillOverlayMode(v === "combat").catch((e) => console.warn("Skill overlay mode", e)); }); }}>
      <ToggleGroup.Item value="combat" title="Shown while you deal or take damage, hidden after the DPS idle seconds with neither (0 = never hidden once a fight started); heals and buffs don't count">In combat only</ToggleGroup.Item>
      <ToggleGroup.Item value="always">Permanent</ToggleGroup.Item>
    </ToggleGroup.Root></div>
  <label class={ROW}><span>Square size</span><NativeSelect value={String(ui.data.settings.skillSquareSize)} disabled={!isDesktop()}
    onchange={(e) => { const v = +e.currentTarget.value; act(() => { ui.data.settings.skillSquareSize = v; skillSquareSize(v); }); }}>
    {#each SKILL_SQUARE_SIZES as [px, label]}<NativeSelectOption value={String(px)}>{label}</NativeSelectOption>{/each}
    {#if !SKILL_SQUARE_SIZES.some(([px]) => px === ui.data.settings.skillSquareSize)}<NativeSelectOption value={String(ui.data.settings.skillSquareSize)}>Custom ({ui.data.settings.skillSquareSize} px)</NativeSelectOption>{/if}</NativeSelect></label>
  <div class={ROW}><span class="text-sm text-muted-foreground">Each skill is its own square: drop one next to another to link them and move them together; right-click a square to unlink it; drag a square's corner to resize them all.</span>
    <Button size="sm" variant="outline" disabled={!isDesktop()} onclick={() => unlinkAllSkillSquares()}>Unlink all</Button></div>
  {#if !name}
    <p class="hint">Log in to a character with the meter on: the skills you cast and the buffs you get show up here to pick.</p>
  {:else}
    <p class="hint">{name}{demo ? " (demo, not saved)" : ""}: tick what to show; #n = its place among the squares.</p>
    <h3 class="mt-3 text-sm font-medium">Skills</h3>
    {#if !seen.length}
      <p class="hint">No skill with a cooldown seen on {name} yet: cast the ones you want to track once, then tick them here.</p>
    {:else}
      <ul class="grid gap-1 sm:grid-cols-2">
        {#each seen as s (s.id)}{@render row(s.id, s.name, s.icon, s.cdMs)}{/each}
      </ul>
      <p class="hint">Cooldowns are the game's own, with your cooldown reduction as of your last cast.</p>
    {/if}
    <h3 class="mt-3 text-sm font-medium">Buffs</h3>
    {#if !buffs.length}
      <p class="hint">No timed buff seen on {name} yet: once a buff is on you, it shows up here. Its square shows how long it still lasts, dimmed while it is off.</p>
    {:else}
      <Input class="mt-1 max-w-xs" type="search" placeholder="Search buffs" aria-label="Search buffs" bind:value={buffSearch} />
      {#each grouped as grp (grp.g)}
        <h4 class="mt-2 text-xs font-medium text-muted-foreground">{grp.title} · {grp.items.length}</h4>
        <ul class="grid gap-1 sm:grid-cols-2">
          {#each grp.items as b (b.id)}{@render row(b.id, b.name, b.icon, b.lengthMs)}{/each}
        </ul>
      {:else}
        <p class="hint">No buff named like "{buffSearch.trim()}".</p>
      {/each}
      <p class="hint">A buff's square shows how long it still lasts, dimmed while it is off, with its stacks from 2.</p>
    {/if}
    <p class="hint">Drag the squares where you want them, over the game or in Edit overlays.</p>
  {/if}
</Panel>
