<script lang="ts">
  // One Daevanion board on its grid (Plan › Daevanion optimizer): holes stay empty, the border is the grade's colour
  // (grey 1 point, green 2, blue 3, orange 4), owned glyphs in full colour with a tick, the suggested ones numbered in
  // click order with the next one highlighted; pictures = the official site's (`glyphIcon`), Require / Avoid marks; a click marks or clears in the mode picked.
  import type { BoardNode } from "../../domain/armory.ts";
  import { glyphIcon, type NodeRef, type OptBoard, type Step } from "../../domain/daevanion.ts";

  let { board, className, steps, marks, onmark }: {
    board: OptBoard; className: string; steps: Step[]; marks: { require: NodeRef[]; avoid: NodeRef[]; owned?: NodeRef[] }; onmark: (r: NodeRef) => void;
  } = $props();

  const rows = $derived(board.nodes.map((n) => n.row)), cols = $derived(board.nodes.map((n) => n.col));
  const r0 = $derived(Math.min(...rows)), c0 = $derived(Math.min(...cols));
  const side = $derived(Math.max(Math.max(...rows) - r0, Math.max(...cols) - c0) + 1);
  const key = (row: number, col: number) => `${row},${col}`;
  const step = $derived(new Map(steps.filter((s) => s.board === board.name).map((s) => [key(s.row, s.col), s.n])));
  const req = $derived(new Set(marks.require.filter((r) => r.board === board.name).map((r) => key(r.row, r.col))));
  const avoid = $derived(new Set(marks.avoid.filter((r) => r.board === board.name).map((r) => key(r.row, r.col))));
  const hand = $derived(new Set((marks.owned ?? []).filter((r) => r.board === board.name).map((r) => key(r.row, r.col))));
  const GRADE: Record<string, string> = { Start: "var(--grade-start)", Common: "var(--grade-common)", Rare: "var(--grade-rare)", Legend: "var(--grade-legend)", Unique: "var(--grade-unique)" };
  const tip = (n: BoardNode) => [n.kind === "start" ? "Start" : n.effects.map((e) => `${e.name} +${e.value}${e.pct ? "%" : ""}`).join(", "),
    n.kind === "start" ? "" : `${n.grade} · ${n.cost} point${n.cost > 1 ? "s" : ""}`, n.open ? (hand.has(key(n.row, n.col)) ? "Owned (marked by you)" : "Owned") : ""].filter(Boolean).join("\n");
  const short = (n: BoardNode) => n.effects.map((e) => e.name.split(" ").map((w) => w[0]).join("")).join("/");
</script>

<div class="dv-grid" style="--side: {side}" role="grid" aria-label="{board.name} board">
  {#each board.nodes as n (key(n.row, n.col))}
    {@const k = key(n.row, n.col)}
    {@const s = step.get(k)}
    {@const icon = glyphIcon(n, className)}
    <button type="button" data-slot="dv-node" class="dv-node" class:owned={n.open || n.kind === "start"} class:pick={s} class:next={s === 1}
      class:req={req.has(k)} class:avoid={avoid.has(k)} class:hand={hand.has(k)} style="grid-row: {n.row - r0 + 1}; grid-column: {n.col - c0 + 1}; --g: {GRADE[n.grade]}"
      title={tip(n)} aria-label={tip(n).replaceAll("\n", ", ")} disabled={n.kind === "start"}
      onclick={() => onmark({ board: board.name, row: n.row, col: n.col })}>
      {#if icon}<img src={icon} alt="" />{:else}<span class="dv-short">{n.kind === "start" ? "★" : short(n)}</span>{/if}
      {#if s}<span class="dv-n">{s}</span>{/if}
      {#if n.open}<span class="dv-tick">✓</span>{/if}
      {#if avoid.has(k)}<span class="dv-x">✕</span>{/if}
    </button>
  {/each}
</div>

<style>
  .dv-grid { display: grid; grid-template-columns: repeat(var(--side), minmax(0, 1fr)); grid-template-rows: repeat(var(--side), auto);
    gap: 4px; width: min(100%, calc(var(--side) * 46px)); margin-inline: auto; }
  .dv-node { position: relative; aspect-ratio: 1; border: 2px solid var(--g); border-radius: 6px; background: var(--muted);
    opacity: 0.38; padding: 0; display: grid; place-items: center; cursor: pointer; overflow: visible; }
  .dv-node:disabled { cursor: default; }
  .dv-node img { width: 80%; height: 80%; object-fit: contain; pointer-events: none; }
  .dv-short { font-size: var(--fs-xs); line-height: 1; color: var(--muted-foreground); }
  .dv-node.owned { opacity: 1; background: color-mix(in oklab, var(--g) 22%, var(--card)); }
  .dv-node.pick { opacity: 1; box-shadow: 0 0 0 2px var(--gold); }
  .dv-node.next { animation: dv-pulse 1.2s ease-in-out infinite; }
  .dv-node.req { outline: 2px dashed var(--chart-2); outline-offset: 2px; }
  .dv-node.avoid { opacity: 0.25; }
  .dv-node.hand { outline: 2px solid var(--chart-2); outline-offset: 2px; } /* owned by hand */
  .dv-n { position: absolute; top: -7px; left: -7px; min-width: 16px; height: 16px; padding: 0 3px; border-radius: 8px; background: var(--gold);
    color: var(--gold-bg); font-size: var(--fs-xs); font-weight: 700; line-height: 16px; text-align: center; }
  .dv-tick { position: absolute; bottom: -4px; right: -3px; font-size: var(--fs-xs); color: var(--chart-2); }
  .dv-x { position: absolute; inset: 0; display: grid; place-items: center; color: var(--destructive); font-size: var(--fs-lg); font-weight: 700; }
  @keyframes dv-pulse { 50% { box-shadow: 0 0 0 4px var(--gold); } }
</style>
