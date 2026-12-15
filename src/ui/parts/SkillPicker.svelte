<script lang="ts">
  // Settings › Overlays: the skill cooldowns overlay's switch and the skills it shows, picked among the ones the meter saw
  // the character played use (a skill appears after its first cast). One list per character; the overlay follows the
  // character in game. In the browser preview the demo's skills, in memory only.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import Panel from "$lib/components/app/Panel.svelte";
  import { setSkillPick } from "../../app/skill-tracker.ts";
  import { skillIconUrl } from "../../domain/meter.ts";
  import { cdText, picksOf, SKILL_SQUARE_SIZES, togglePick, trackerKey } from "../../domain/skill-tracker.ts";
  import { sendSkillPicks, skillOverlay, skillSquareSize, unlinkAllSkillSquares } from "../../infra/meter.ts";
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
    return l && { seen: { ...l.seen }, picked: [...l.picked] };
  });
  const seen = $derived(list ? Object.entries(list.seen).map(([id, s]) => ({ id: +id, ...s })).sort((a, b) => a.name.localeCompare(b.name)) : []);

  function pick(skill: number) {
    if (!name) return;
    if (demo) { const l = demoSeen(ui.meter); if (l) togglePick(l, skill); demoTick++; return; }
    act(() => setSkillPick(ui.data, name, skill)).then(() => sendSkillPicks(picksOf(ui.data.skillTracker[trackerKey(name)])));
  }
</script>

<Panel title="Skill cooldowns">
  <label class="{ROW} cursor-pointer"><span>Skill cooldowns overlay</span>
    <Switch checked={ui.data.settings.skillOverlay} disabled={!isDesktop()}
      onCheckedChange={(v) => act(() => { ui.data.settings.skillOverlay = v; skillOverlay(v).catch((e) => console.warn("Skill overlay", e)); })} /></label>
  <label class={ROW}><span>Square size</span><NativeSelect value={String(ui.data.settings.skillSquareSize)} disabled={!isDesktop()}
    onchange={(e) => { const v = +e.currentTarget.value; act(() => { ui.data.settings.skillSquareSize = v; skillSquareSize(v); }); }}>
    {#each SKILL_SQUARE_SIZES as [px, label]}<NativeSelectOption value={String(px)}>{label}</NativeSelectOption>{/each}
    {#if !SKILL_SQUARE_SIZES.some(([px]) => px === ui.data.settings.skillSquareSize)}<NativeSelectOption value={String(ui.data.settings.skillSquareSize)}>Custom ({ui.data.settings.skillSquareSize} px)</NativeSelectOption>{/if}</NativeSelect></label>
  <div class={ROW}><span class="text-sm text-muted-foreground">Each skill is its own square: drop one next to another to link them and move them together; right-click a square to unlink it; drag a square's corner to resize them all.</span>
    <Button size="sm" variant="outline" disabled={!isDesktop()} onclick={() => unlinkAllSkillSquares()}>Unlink all</Button></div>
  {#if !name}
    <p class="hint">Log in to a character with the meter on: the skills you cast show up here to pick.</p>
  {:else if !seen.length}
    <p class="hint">No skill with a cooldown seen on {name} yet: cast the ones you want to track once, then tick them here.</p>
  {:else}
    <p class="hint">{name}{demo ? " (demo, not saved)" : ""}: tick the skills to show, in the order they appear on the overlay.</p>
    <ul class="grid gap-1 sm:grid-cols-2">
      {#each seen as s (s.id)}
        {@const at = list?.picked.indexOf(s.id) ?? -1}
        <li><label class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60">
          <Checkbox checked={at >= 0} onCheckedChange={() => pick(s.id)} aria-label="Show {s.name}" />
          {#if s.icon}<img class="size-6 rounded" src={skillIconUrl(s.icon)} alt="" loading="lazy">{:else}<span class="size-6 rounded bg-secondary" aria-hidden="true"></span>{/if}
          <span class="min-w-0 flex-1 truncate">{s.name}</span>
          {#if at >= 0}<span class="text-xs text-primary tabular-nums">#{at + 1}</span>{/if}
          <span class="text-xs text-muted-foreground tabular-nums">{cdText(s.cdMs)}{s.cdMs < 60_000 ? " s" : ""}</span>
        </label></li>
      {/each}
    </ul>
    <p class="hint">The times are the game's own, with your cooldown reduction as of your last cast. Drag the squares where you want them, over the game or in Edit overlays.</p>
  {/if}
</Panel>
