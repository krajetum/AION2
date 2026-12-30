<script lang="ts">
  // Plan › Daevanion optimizer (daevanion-optimizer.plan.md / .design.md): a character's boards from the official site,
  // the points left per pool, the effects wanted in order, minimums and Require / Avoid marks → the glyphs to open next,
  // numbered in click order (domain/daevanion.ts optimize). Page state in memory; named presets per class in the save file.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import Panel from "$lib/components/app/Panel.svelte";
  import StatList from "$lib/components/app/StatList.svelte";
  import UnderlineTabs from "$lib/components/app/UnderlineTabs.svelte";
  import type { Found } from "../../domain/armory.ts";
  import { effectsOf, fitPreset, optimize, poolKey, poolOf, POOLS, presetsFor, typicalOf,
    type DaevanionPreset, type NodeRef, type OptBoard, type OptMode } from "../../domain/daevanion.ts";
  import { deletePreset, renamePreset, savePreset } from "../../app/daevanion.ts";
  import { act } from "../actions.ts";
  import CharacterPicker from "../parts/CharacterPicker.svelte";
  import DaevanionGrid from "../parts/DaevanionGrid.svelte";
  import EffectList from "../parts/EffectList.svelte";
  import { CharacterSheet } from "../parts/sheet.svelte.ts";
  import { ui } from "../state.svelte.ts";

  let open = $state<Found | null>(null), sheet = $state<CharacterSheet | null>(null);
  function pick(c: Found) { sheet?.dispose(); open = c; sheet = new CharacterSheet(c); sheet.load({ gear: false }); }
  $effect(() => () => sheet?.dispose());

  // Boards of the class with a layout, in the profile's order.
  const listed = $derived(sheet?.profile?.boards ?? []);
  const boards = $derived<OptBoard[]>(listed.map((b) => ({ name: b.name, nodes: sheet!.boards[b.id]?.nodes ?? [] })).filter((b) => b.nodes.length));
  const reading = $derived(listed.filter((b) => sheet!.boards[b.id] === undefined).length);
  const noLayout = $derived(listed.filter((b) => sheet!.boards[b.id] && !sheet!.boards[b.id]!.nodes?.length).map((b) => b.name));
  const unknown = $derived(listed.reduce((s, b) => s + (sheet!.boards[b.id]?.unknown ?? 0), 0));
  const typical = $derived(typicalOf(boards));
  const costOf = (b: OptBoard, owned = true) => b.nodes.reduce((s, n) => s + (owned || !n.open ? n.cost : 0), 0);

  // What the player set (memory only).
  let shown = $state(""), mode = $state<OptMode>("pool"), connect = $state(false), markMode = $state<"require" | "avoid" | "clear">("require");
  let points = $state<Record<string, number>>({}), orders = $state<Record<string, string[]>>({}), mins = $state<Record<string, number>>({});
  let marks = $state<{ require: NodeRef[]; avoid: NodeRef[] }>({ require: [], avoid: [] });
  const board = $derived(boards.find((b) => b.name === shown) ?? boards[0]);
  const pool = $derived(board ? boards.filter((b) => poolOf(board.name).includes(b.name)) : []);
  const shared = $derived(pool.length > 1);
  const key = $derived(board ? poolKey(board.name) : "");
  const effects = $derived(effectsOf(pool));
  const order = $derived(orders[key] ?? effects.map((e) => e.key)); // untouched = every effect ticked, in board order
  const used = $derived(mode === "pool" || !shared ? pool : board ? [board] : []);
  const maxPoints = $derived(used.reduce((s, b) => s + costOf(b, false), 0));
  const result = $derived(board ? optimize({ boards: used, points: points[key] ?? 0, order, mins, require: marks.require, avoid: marks.avoid, connect, typical }) : null);

  const same = (a: NodeRef, b: NodeRef) => a.board === b.board && a.row === b.row && a.col === b.col;
  function mark(r: NodeRef) {
    const require = marks.require.filter((x) => !same(x, r)), avoid = marks.avoid.filter((x) => !same(x, r));
    if (markMode === "require" && !marks.require.some((x) => same(x, r))) require.push(r);
    if (markMode === "avoid" && !marks.avoid.some((x) => same(x, r))) avoid.push(r);
    marks = { require, avoid };
  }
  const tabs = $derived(boards.map((b) => [b.name, b.name, undefined, undefined,
    `${result && used.includes(b) ? result.perBoard[b.name] ?? 0 : "–"} / ${costOf(b)} P`] as const));
  const fx = (v: number, pct: boolean) => `+${Math.round(v * 100) / 100}${pct ? "%" : ""}`;
  const refText = (r: NodeRef) => `${r.board} row ${r.row}, column ${r.col}`;

  // Presets (per class).
  const className = $derived(sheet?.className ?? "");
  const presets = $derived(className ? presetsFor(ui.data.daevanionPresets, className) : []);
  let presetName = $state(""), saveName = $state(""), presetNote = $state("");
  function current(name: string): DaevanionPreset {
    const all = POOLS.flatMap((p) => p.filter((n) => boards.some((b) => b.name === n)).length ? [p.join("+")] : [])
      .flatMap((k) => orders[k] ?? effectsOf(boards.filter((b) => poolKey(b.name) === k)).map((e) => e.key));
    return { name, className, points: { ...points }, mode, order: [...new Set(all)], mins: { ...mins }, require: [...marks.require], avoid: [...marks.avoid], connect };
  }
  function load(name: string) {
    const p = presets.find((x) => x.name === name);
    presetName = name; presetNote = "";
    if (!p) return;
    const { preset, dropped } = fitPreset(p, boards);
    points = { ...preset.points }; mode = preset.mode; mins = { ...preset.mins }; connect = preset.connect;
    marks = { require: [...preset.require], avoid: [...preset.avoid] };
    const next: Record<string, string[]> = {};
    for (const k of new Set(boards.map((b) => poolKey(b.name)))) {
      const keys = new Set(effectsOf(boards.filter((b) => poolKey(b.name) === k)).map((e) => e.key));
      next[k] = preset.order.filter((x) => keys.has(x));
    }
    orders = next;
    if (dropped) presetNote = `${dropped} mark${dropped > 1 ? "s" : ""} on glyphs these boards don't have left out.`;
  }
  function save() {
    const name = saveName.trim();
    if (!name) return;
    void act(() => savePreset(ui.data, current(name)));
    presetName = name; saveName = ""; presetNote = `Saved "${name}".`;
  }
  function rename() {
    const to = saveName.trim();
    if (!presetName || !to) return;
    let ok = false;
    void act(() => { ok = renamePreset(ui.data, className, presetName, to); }).then(() => {
      presetNote = ok ? `Renamed to "${to}".` : `"${to}" is already taken.`;
      if (ok) { presetName = to; saveName = ""; }
    });
  }
  function remove() {
    if (!presetName) return;
    const name = presetName;
    void act(() => deletePreset(ui.data, className, name));
    presetName = ""; presetNote = `Deleted "${name}".`;
  }
</script>

<div class="mb-3 flex flex-wrap items-center gap-3">
  <CharacterPicker current={open} onopen={pick} />
</div>

{#if !open}
  <p class="hint">Pick a character: its class gives the boards, and the glyphs it already opened count as owned. Its profile is read from the official site.</p>
{:else if sheet?.error}
  <p class="hint">The profile couldn't be read: {sheet.error}. <Button size="xs" variant="outline" onclick={() => open && pick(open)}>Try again</Button></p>
{:else if sheet?.loading}
  <p class="hint">Reading the profile…</p>
{:else if !boards.length}
  <p class="hint">{reading ? `Reading boards ${listed.length - reading}/${listed.length}…` : sheet?.boardsError ? `The boards couldn't be read: ${sheet.boardsError}` : "The site sent no board layout for this character."}
    {#if !reading}<Button size="xs" variant="outline" onclick={() => open && pick(open)}>Try again</Button>{/if}</p>
{:else if board && result}
  <div class="mb-3 flex flex-wrap items-center gap-2 text-sm">
    <span class="text-muted-foreground">Presets ({className})</span>
    <NativeSelect aria-label="Preset" value={presetName} onchange={(e) => load(e.currentTarget.value)}>
      <NativeSelectOption value="">{presets.length ? "Load a preset" : "No preset yet"}</NativeSelectOption>
      {#each presets as p (p.name)}<NativeSelectOption value={p.name}>{p.name}</NativeSelectOption>{/each}
    </NativeSelect>
    <Input class="h-8 w-40" placeholder="Preset name" aria-label="Preset name" bind:value={saveName} />
    <Button size="sm" variant="outline" disabled={!saveName.trim()} onclick={save}>Save as</Button>
    <Button size="sm" variant="outline" disabled={!presetName || !saveName.trim()} onclick={rename}>Rename</Button>
    <Button size="sm" variant="outline" disabled={!presetName} onclick={remove}>Delete</Button>
    {#if presetNote}<span class="text-xs text-muted-foreground">{presetNote}</span>{/if}
  </div>

  <UnderlineTabs label="Boards" items={tabs} value={board.name} onchange={(v) => { shown = v; }} />
  {#if reading}<p class="mt-2 text-xs text-muted-foreground">Reading boards {listed.length - reading}/{listed.length}…</p>{/if}
  {#if noLayout.length || unknown}<p class="mt-2 text-xs text-muted-foreground">{noLayout.length ? `No layout from the site for ${noLayout.join(", ")}. ` : ""}{unknown ? `${unknown} glyph${unknown > 1 ? "s" : ""} the app doesn't know left out.` : ""}</p>{/if}

  <div class="mt-3 grid gap-3 xl:grid-cols-[280px_minmax(0,1fr)_280px]">
    <Panel title={shared ? "Total points" : "Points left"} count={`Max ${maxPoints} P`}>
      <Input type="number" min="0" max={maxPoints} aria-label="Points" value={points[key] ?? 0}
        onchange={(e) => { points = { ...points, [key]: Math.max(0, Math.min(maxPoints, Math.floor(e.currentTarget.valueAsNumber || 0))) }; }} />
      <p class="mt-1 text-xs text-muted-foreground">Enter the number before the / next to the crystal at the top of the game screen.</p>
      {#if shared}<ToggleGroup.Root class="mt-2" type="single" variant="outline" size="sm" value={mode} onValueChange={(v) => { if (v) mode = v as OptMode; }}>
        <ToggleGroup.Item value="pool">All {pool.length} boards</ToggleGroup.Item><ToggleGroup.Item value="board">This board</ToggleGroup.Item></ToggleGroup.Root>{/if}
      <h3 class="mt-4 mb-2 text-sm font-semibold">Stats</h3>
      <EffectList {effects} {order} {mins} onorder={(o) => { orders = { ...orders, [key]: o }; }} onmins={(m) => { mins = m; }} />
      <label class="mt-3 flex items-start gap-2 text-sm"><Checkbox checked={connect} onCheckedChange={(on) => { connect = on; }} />
        Allow glyphs needed to connect the path</label>
    </Panel>

    <Panel title={board.name} count={`Suggested ${result.steps.filter((s) => s.board === board.name).length} glyphs`}>
      {#snippet actions()}<ToggleGroup.Root type="single" variant="outline" size="sm" value={markMode} onValueChange={(v) => { if (v) markMode = v as typeof markMode; }}>
        <ToggleGroup.Item value="require">Require</ToggleGroup.Item><ToggleGroup.Item value="avoid">Avoid</ToggleGroup.Item><ToggleGroup.Item value="clear">Clear</ToggleGroup.Item>
      </ToggleGroup.Root>
        <Button size="xs" variant="outline" disabled={!marks.require.length && !marks.avoid.length} onclick={() => { marks = { require: [], avoid: [] }; }}>Reset marks</Button>{/snippet}
      <DaevanionGrid {board} steps={result.steps} {marks} onmark={mark} />
      <p class="mt-2 text-xs text-muted-foreground">Numbers = the order to click them in the game; the pulsing one is next. A click on a glyph marks it as {markMode === "clear" ? "nothing" : markMode === "require" ? "required" : "avoided"}.</p>
    </Panel>

    <Panel title="Results" count={`${result.spent} / ${points[key] ?? 0} P`}>
      {#if used.length > 1}<ul class="mb-3 flex flex-col gap-1 text-sm">
        {#each used as b (b.name)}{@const v = result.perBoard[b.name] ?? 0}
          <li class="bar-row flex justify-between px-2 py-1" style="--p: {result.spent ? v / result.spent : 0}"><button type="button" data-slot="link" class="text-left" onclick={() => { shown = b.name; }}>{b.name}</button><span class="tabular-nums">{v} P</span></li>{/each}
      </ul>{/if}
      {#if result.unmet.length}<ul class="mb-3 text-xs text-destructive">
        {#each result.unmet as u, i (i)}<li>{u.kind === "min" ? `${effects.find((e) => e.key === u.effect)?.name ?? u.effect}: ${u.have} of ${u.want} glyphs` : u.kind === "require" ? `Out of reach: ${refText(u.ref)}` : `Required and avoided: ${refText(u.ref)}`}</li>{/each}
      </ul>{/if}
      {#if result.added.length}<StatList rows={result.added.map((l, i) => ({ key: i, name: l.name, value: fx(l.value, l.pct) }))} />
      {:else}<p class="text-xs text-muted-foreground">{(points[key] ?? 0) > 0 ? "Nothing to open with these choices." : "Enter your points to see the path."}</p>{/if}
    </Panel>
  </div>
{/if}
