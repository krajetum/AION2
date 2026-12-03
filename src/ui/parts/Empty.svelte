<script lang="ts">
  // An empty page or list: the mascot standing by (your class's once the game said who you play; the cat under Puurfect), why it is empty,
  // and the button that fills it when there is one.
  import type { Snippet } from "svelte";
  import { CAT, catPos, sheetFor } from "../../domain/mascot.ts";
  import { ui } from "../state.svelte.ts";

  let { children, action }: { children: Snippet; action?: Snippet } = $props();
  const p = $derived(ui.meter?.profile);
  const cat = $derived(ui.data.settings.appTheme === "puurfect");
  const sheet = $derived(cat ? CAT.src : (p && sheetFor(p.job, ui.data.settings.mascotGender, p.serverId)) || "gladiator-m-elyos");
  // The cat: the pack's idle cell at 2x (64 px), its sheet as it is.
  const [cx, cy] = catPos("idle", 0, 2);
</script>

<div class="empty">
  {#if ui.data.settings.mascot}<i class="empty-mascot" class:cat style:background-image="url(/mascots/{sheet}.png)"
    style:background-size={cat ? `${CAT.width * 2}px ${CAT.height * 2}px` : null}
    style:background-position={cat ? `${cx}px ${cy}px` : null} aria-hidden="true"></i>{/if}
  <p>{@render children()}</p>
  {#if action}{@render action()}{/if}
</div>

<style>
  /* The sheet's first frame (idle), at its own 48 px. */
  .empty-mascot { width: 48px; height: 48px; background-repeat: no-repeat; image-rendering: pixelated; opacity: .85; }
  .empty-mascot.cat { width: 64px; height: 64px; }
  p { margin: 0; }
</style>
