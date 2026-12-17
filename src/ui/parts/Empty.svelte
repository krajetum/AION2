<script lang="ts">
  // An empty page or list: the mascot standing by (your class's once the game said who you play; the cat under Puurfect), why it is empty,
  // and the button that fills it when there is one.
  import type { Snippet } from "svelte";
  import { CAT_SHEET, sheetFor } from "../../domain/mascot.ts";
  import { frameIndex, sheetAtlas } from "../../domain/mascot-atlas.ts";
  import { atlasOf, haveAtlas } from "../mascot-atlases.ts";
  import { ui } from "../state.svelte.ts";

  let { children, action }: { children: Snippet; action?: Snippet } = $props();
  const p = $derived(ui.meter?.profile);
  const sheet = $derived(ui.data.settings.appTheme === "puurfect" ? CAT_SHEET
    : (p && sheetFor(p.job, ui.data.settings.mascotGender, p.serverId)) || "gladiator-m-elyos");
  // Idle's first frame at half the mascot's scale (class sheets 1x = 48 px, the cat 2x = 64 px), the sheet as it is.
  const view = $derived.by(() => {
    const m = sheetAtlas(sheet, false, haveAtlas), a = atlasOf(m.atlas);
    if (!a) return null;
    const s = m.scale / 2, f = a.frames[frameIndex(a, "idle", 0)];
    // The feet on the box's bottom (the cat's rows sit up to 2 px off).
    return { w: a.cell.h * s, size: `${a.size.w * s}px ${a.size.h * s}px`, pos: `${-f.rect.x * s}px ${(a.cell.h - f.feet.y - f.rect.y) * s}px` };
  });
</script>

<div class="empty">
  {#if ui.data.settings.mascot && view}<i class="empty-mascot" style:background-image="url(/mascots/{sheet}.png)"
    style:width="{view.w}px" style:height="{view.w}px" style:background-size={view.size} style:background-position={view.pos} aria-hidden="true"></i>{/if}
  <p>{@render children()}</p>
  {#if action}{@render action()}{/if}
</div>

<style>
  .empty-mascot { background-repeat: no-repeat; image-rendering: pixelated; opacity: .85; }
  p { margin: 0; }
</style>
