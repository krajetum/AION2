<script lang="ts">
  // Plan › Daevanion optimizer (daevanion-optimizer.plan.md / .design.md, daevanion-no-character.*): a class's boards (bundled,
  // like NotMeter: no character needed) or a loaded character's from the official site with the glyphs it opened,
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
  import { defaultClass, effectsOf, fitPreset, loadBundled, optimize, poolKey, poolOf, presetsFor, typicalOf,
    guideSquares, looseOwned, type ClassBoards, type DaevanionPreset, type NodeRef, type OptBoard, type OptMode } from "../../domain/daevanion.ts";
  import type { BoardNode } from "../../domain/armory.ts";
  import { deletePreset, renamePreset, savePreset } from "../../app/daevanion.ts";
  import { dvGuide } from "../../infra/meter.ts";
  import { isDesktop } from "../../infra/system.ts";
  import { act } from "../actions.ts";
  import CharacterPicker from "../parts/CharacterPicker.svelte";
  import DaevanionGrid from "../parts/DaevanionGrid.svelte";
  import EffectList from "../parts/EffectList.svelte";
  import { CharacterSheet } from "../parts/sheet.svelte.ts";
  import { ui } from "../state.svelte.ts";

  // Every class's boards, bundled (no character needed, like NotMeter); loaded on demand: its own chunk.
  let classes = $state<ClassBoards[]>([]), bundleError = $state("");
  import("../../assets/daevanion-boards.json").then((m) => {
    classes = loadBundled(m.default as unknown);
    if (!cls) cls = defaultClass(ui.meter?.profile?.job, stored(), classes.map((c) => c.name)) ?? "";
  }, (e) => { bundleError = e instanceof Error ? e.message : String(e); });
  const CLASS_KEY = "aion2-daevanion-class";
  const stored = () => { try { return localStorage.getItem(CLASS_KEY); } catch { return null; } };
  let cls = $state("");
  function setClass(name: string) {
    if (name === cls) return;
    cls = name;
    try { localStorage.setItem(CLASS_KEY, name); } catch { /* not kept */ }
    // Another class: its setup starts over (marks and orders are places and effects of its boards).
    shown = ""; points = {}; orders = {}; mins = {}; marks = { require: [], avoid: [], owned: [] }; presetName = ""; presetNote = "";
  }

  // An optional character: its boards from the site, with the glyphs it opened.
  let open = $state<Found | null>(null), sheet = $state<CharacterSheet | null>(null);
  function pick(c: Found) { sheet?.dispose(); open = c; sheet = new CharacterSheet(c); sheet.load({ gear: false }); }
  function unload() { sheet?.dispose(); open = null; sheet = null; }
  $effect(() => () => sheet?.dispose());
  // A loaded character of another class switches the page to it.
  $effect(() => { const c = sheet?.className; if (c && c.toLowerCase() !== cls.toLowerCase()) setClass(classes.find((x) => x.name.toLowerCase() === c.toLowerCase())?.name ?? c); });

  const bundledBoards = $derived(classes.find((c) => c.name === cls)?.boards ?? []);
  const listed = $derived(sheet?.profile?.boards ?? []);
  // The character's boards only once its class is the page's (review: never another class's layouts under these names).
  const sameClass = $derived(!!sheet?.className && sheet.className.toLowerCase() === cls.toLowerCase());
  const own = $derived(!sameClass ? new Map<string, BoardNode[]>() : new Map(listed.flatMap((b) => sheet!.boards[b.id]?.nodes?.length ? [[b.name, sheet!.boards[b.id]!.nodes!] as const] : [])));
  // The class's boards: the character's where read, else the bundled ones (a class not bundled: the character's only).
  const base = $derived<OptBoard[]>(bundledBoards.length
    ? bundledBoards.map((b) => ({ name: b.name, nodes: own.get(b.name) ?? b.nodes }))
    : [...own].map(([name, nodes]) => ({ name, nodes })));
  // Glyphs owned by hand (NotMeter's Owned) count as open everywhere: path, points, max, the grid.
  const boards = $derived<OptBoard[]>(base.map((b) => {
    const hand = new Set(marks.owned.filter((r) => r.board === b.name).map((r) => `${r.row},${r.col}`));
    return hand.size ? { name: b.name, nodes: b.nodes.map((n) => hand.has(`${n.row},${n.col}`) && !n.open ? { ...n, open: true } : n) } : b;
  }));
  // Marks by hand on glyphs the character already owns are dropped (review: they'd show as "marked by you").
  $effect(() => {
    const has = (r: NodeRef) => base.find((b) => b.name === r.board)?.nodes.find((n) => n.row === r.row && n.col === r.col)?.open;
    if (marks.owned.some(has)) marks = { ...marks, owned: marks.owned.filter((r) => !has(r)) };
  });
  // Every board's loose owned glyphs, not only the boards in the run.
  const loose = $derived(looseOwned(boards));
  const reading = $derived(sheet ? listed.filter((b) => sheet!.boards[b.id] === undefined).length : 0);
  const failed = $derived(sheet ? listed.filter((b) => sheet!.boards[b.id] === null).map((b) => b.name) : []);
  const unknown = $derived(listed.reduce((s, b) => s + (sheet!.boards[b.id]?.unknown ?? 0), 0));
  const typical = $derived(typicalOf(bundledBoards.length ? bundledBoards : boards));
  const costOf = (b: OptBoard, withOwned = true) => b.nodes.reduce((s, n) => s + (withOwned || !n.open ? n.cost : 0), 0);

  // What the player set (memory only).
  let shown = $state(""), mode = $state<OptMode>("pool"), connect = $state(false), markMode = $state<"require" | "avoid" | "owned" | "clear">("require");
  // Per pool (poolKey): points, the effects ticked in order, the minimums. Untouched order = every effect ticked, in board order.
  let points = $state<Record<string, number>>({}), orders = $state<Record<string, string[]>>({}), mins = $state<Record<string, Record<string, number>>>({});
  let marks = $state<{ require: NodeRef[]; avoid: NodeRef[]; owned: NodeRef[] }>({ require: [], avoid: [], owned: [] });
  const board = $derived(boards.find((b) => b.name === shown) ?? boards[0]);
  const pool = $derived(board ? boards.filter((b) => poolOf(board.name).includes(b.name)) : []);
  const shared = $derived(pool.length > 1);
  const key = $derived(board ? poolKey(board.name) : "");
  const effects = $derived(effectsOf(pool));
  const order = $derived(orders[key] ?? effects.map((e) => e.key));
  const poolMins = $derived(mins[key] ?? {});
  const used = $derived(mode === "pool" || !shared ? pool : board ? [board] : []);
  const maxPoints = $derived(used.reduce((s, b) => s + costOf(b, false), 0));
  const result = $derived(board ? optimize({ boards: used, points: points[key] ?? 0, order, mins: poolMins, require: marks.require, avoid: marks.avoid, connect, typical }) : null);
  // "Show in game": the shown board's squares to the guide window (ui/DvGuideOverlay.svelte) on every change; off / page left = closed.
  let guide = $state(false);
  const guideMsg = $derived(guide && board && result ? JSON.stringify(guideSquares(board, result.steps)) : "");
  $effect(() => { if (guideMsg) void dvGuide(JSON.parse(guideMsg)).catch(() => {}); });
  $effect(() => { if (!guide) void dvGuide(null).catch(() => {}); });
  $effect(() => () => { void dvGuide(null).catch(() => {}); });

  // Points typed: the path follows 150 ms after the last key (a 570-point run takes ~0.1 s), at once on change.
  let typing: ReturnType<typeof setTimeout> | undefined;
  function typed(v: number, wait = 150) {
    clearTimeout(typing);
    const k = key, n = Math.max(0, Math.min(maxPoints, Math.floor(Number.isFinite(v) ? v : 0)));
    typing = setTimeout(() => { points = { ...points, [k]: n }; }, wait);
  }
  const same = (a: NodeRef, b: NodeRef) => a.board === b.board && a.row === b.row && a.col === b.col;
  function mark(r: NodeRef) {
    const require = marks.require.filter((x) => !same(x, r)), avoid = marks.avoid.filter((x) => !same(x, r)), owned = marks.owned.filter((x) => !same(x, r));
    const gameOwned = base.find((b) => b.name === r.board)?.nodes.find((n) => n.row === r.row && n.col === r.col)?.open; // the character's: not ours to change
    if (markMode === "require" && !marks.require.some((x) => same(x, r))) require.push(r);
    if (markMode === "avoid" && !marks.avoid.some((x) => same(x, r))) avoid.push(r);
    if (markMode === "owned" && !gameOwned && !marks.owned.some((x) => same(x, r))) owned.push(r);
    marks = { require, avoid, owned };
  }
  const tabs = $derived(boards.map((b) => [b.name, b.name, undefined, undefined,
    `${result && used.includes(b) ? result.perBoard[b.name] ?? 0 : "–"} / ${costOf(b)} P`] as const));
  const fx = (v: number, pct: boolean) => `+${Math.round(v * 100) / 100}${pct ? "%" : ""}`;
  const refText = (r: NodeRef) => `${r.board} row ${r.row}, column ${r.col}`;

  // Presets (per class).
  const className = $derived(cls);
  const presets = $derived(className ? presetsFor(ui.data.daevanionPresets, className) : []);
  let presetName = $state(""), saveName = $state(""), presetNote = $state("");
  const poolKeys = $derived([...new Set(boards.map((b) => poolKey(b.name)))]);
  function current(name: string): DaevanionPreset {
    const order = Object.fromEntries(poolKeys.map((k) => [k, [...(orders[k] ?? effectsOf(boards.filter((b) => poolKey(b.name) === k)).map((e) => e.key))]]));
    return { name, className, points: { ...points }, mode, order, mins: Object.fromEntries(Object.entries(mins).map(([k, m]) => [k, { ...m }])),
      require: [...marks.require], avoid: [...marks.avoid], connect, owned: [...marks.owned] };
  }
  function load(name: string) {
    const p = presets.find((x) => x.name === name);
    presetName = name; presetNote = "";
    if (!p) return;
    const { preset, dropped } = fitPreset(p, base);
    points = { ...preset.points }; mode = preset.mode; connect = preset.connect;
    mins = Object.fromEntries(Object.entries(preset.mins).map(([k, m]) => [k, { ...m }]));
    marks = { require: [...preset.require], avoid: [...preset.avoid], owned: [...preset.owned] };
    orders = Object.fromEntries(Object.entries(preset.order).map(([k, o]) => [k, [...o]]));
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

<div class="mb-3 flex flex-wrap items-center gap-3 text-sm">
  <NativeSelect aria-label="Class" value={cls} onchange={(e) => { unload(); setClass(e.currentTarget.value); }}>
    {#each classes as c (c.name)}<NativeSelectOption value={c.name}>{c.name}{c.checked ? "" : " (name not checked)"}</NativeSelectOption>{/each}
    {#if cls && !classes.some((c) => c.name === cls)}<NativeSelectOption value={cls}>{cls}</NativeSelectOption>{/if}
  </NativeSelect>
  {#if open}
    <span class="text-muted-foreground">Owned glyphs from <b>{open.name}</b> · {open.serverName}</span>
    <Button size="xs" variant="outline" onclick={unload}>No character</Button>
  {:else}
    <span class="text-muted-foreground">Load a character (optional: fills the glyphs it opened)</span>
    <CharacterPicker current={open} onopen={pick} auto={false} />
  {/if}
</div>
{#if open && sheet?.error}
  <p class="hint">Couldn't read {open.name}: {sheet.error}. The bundled boards are shown. <Button size="xs" variant="outline" onclick={() => open && pick(open)}>Try again</Button></p>
{:else if open && sheet?.loading}
  <p class="hint">Reading {open.name}'s profile…</p>
{/if}

{#if bundleError && !boards.length}
  <p class="hint">The boards couldn't be loaded ({bundleError}). Load a character to read its boards from the official site.</p>
{:else if !boards.length}
  <p class="hint">{classes.length ? "Pick a class." : "Loading the boards…"}</p>
{:else if board && result}
  <div class="mb-3 flex flex-wrap items-center gap-2 text-sm">
    <span class="text-muted-foreground">Presets ({className})</span>
    <NativeSelect aria-label="Preset" value={presetName} disabled={reading > 0} title={reading ? "Wait until every board is read" : ""} onchange={(e) => load(e.currentTarget.value)}>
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
  {#if unknown || failed.length}<p class="mt-2 text-xs text-muted-foreground">{failed.length ? `Couldn't read ${failed.join(", ")} from the site: the bundled board is shown. ` : ""}{unknown ? `${unknown} glyph${unknown > 1 ? "s" : ""} the app doesn't know left out.` : ""}
    {#if failed.length}<Button size="xs" variant="outline" onclick={() => open && pick(open)}>Try again</Button>{/if}</p>{/if}

  <div class="mt-3 grid gap-3 xl:grid-cols-[280px_minmax(0,1fr)_280px]">
    <Panel title={shared ? "Total points" : "Points left"} count={`Max ${maxPoints} P`}>
      <Input type="number" min="0" max={maxPoints} aria-label="Points" value={points[key] ?? 0}
        oninput={(e) => typed(e.currentTarget.valueAsNumber)} onchange={(e) => typed(e.currentTarget.valueAsNumber, 0)} />
      <p class="mt-1 text-xs text-muted-foreground">Enter the number before the / next to the crystal at the top of the game screen.</p>
      {#if shared}<ToggleGroup.Root class="mt-2" type="single" variant="outline" size="sm" value={mode} onValueChange={(v) => { if (v) mode = v as OptMode; }}>
        <ToggleGroup.Item value="pool">All {pool.length} boards</ToggleGroup.Item><ToggleGroup.Item value="board">This board</ToggleGroup.Item></ToggleGroup.Root>{/if}
      <h3 class="mt-4 mb-2 text-sm font-semibold">Stats</h3>
      <EffectList {effects} {order} mins={poolMins} onorder={(o) => { orders = { ...orders, [key]: o }; }} onmins={(m) => { mins = { ...mins, [key]: m }; }} />
      <label class="mt-3 flex items-start gap-2 text-sm"><Checkbox checked={connect} onCheckedChange={(on) => { connect = on; }} />
        Allow glyphs needed to connect the path</label>
    </Panel>

    <Panel title={board.name} count={`Suggested ${result.steps.filter((s) => s.board === board.name).length} glyphs`}>
      {#snippet actions()}<ToggleGroup.Root type="single" variant="outline" size="sm" value={markMode} onValueChange={(v) => { if (v) markMode = v as typeof markMode; }}>
        <ToggleGroup.Item value="require">Require</ToggleGroup.Item><ToggleGroup.Item value="avoid">Avoid</ToggleGroup.Item><ToggleGroup.Item value="owned">Owned</ToggleGroup.Item><ToggleGroup.Item value="clear">Clear</ToggleGroup.Item>
      </ToggleGroup.Root>
        <Button size="xs" variant="outline" disabled={!marks.require.length && !marks.avoid.length && !marks.owned.length} onclick={() => { marks = { require: [], avoid: [], owned: [] }; }}>Reset marks</Button>
        <Button size="xs" variant={guide ? "secondary" : "outline"} aria-pressed={guide} disabled={!board} title="The yellow numbers over the game's own board" onclick={() => { guide = !guide; }}>Show in game</Button>{/snippet}
      <DaevanionGrid {board} className={cls} steps={result.steps} {marks} onmark={mark} />
      <p class="mt-2 text-xs text-muted-foreground">Numbers = the order to click them in the game; the pulsing one is next. A click on a glyph marks it as {markMode === "clear" ? "nothing" : markMode === "require" ? "required" : markMode === "owned" ? "already opened (owned)" : "avoided"}.</p>
      {#if guide}<p class="mt-1 text-xs text-muted-foreground">{isDesktop() ? "In game: drag its border to resize it over the game's board, hold the border then drag to move it; clicks inside go through to the game. Each board keeps its own place." : "Browser preview: open #dvguide in another tab."}</p>{/if}
    </Panel>

    <Panel title="Results" count={`${result.spent} / ${points[key] ?? 0} P`}>
      {#if used.length > 1}<ul class="mb-3 flex flex-col gap-1 text-sm">
        {#each used as b (b.name)}{@const v = result.perBoard[b.name] ?? 0}
          <li class="bar-row flex justify-between px-2 py-1" style="--p: {result.spent ? v / result.spent : 0}"><button type="button" data-slot="link" class="text-left" onclick={() => { shown = b.name; }}>{b.name}</button><span class="tabular-nums">{v} P</span></li>{/each}
      </ul>{/if}
      {#if result.unmet.length}<ul class="mb-3 text-xs text-destructive">
        {#each result.unmet as u, i (i)}<li>{u.kind === "min" ? `${effects.find((e) => e.key === u.effect)?.name ?? u.effect}: ${u.have} of ${u.want} glyphs` : u.kind === "require" ? `Out of reach: ${refText(u.ref)}` : `Required and avoided: ${refText(u.ref)}`}</li>{/each}
      </ul>{/if}
      {#if loose.length}<p class="mb-3 text-xs text-destructive">Owned but not connected to the start: {loose.map(refText).join("; ")}</p>{/if}
      {#if result.added.length}<StatList rows={result.added.map((l, i) => ({ key: i, name: l.name, value: fx(l.value, l.pct) }))} />
      {:else}<p class="text-xs text-muted-foreground">{(points[key] ?? 0) > 0 ? "Nothing to open with these choices." : "Enter your points to see the path."}</p>{/if}
    </Panel>
  </div>
{/if}
