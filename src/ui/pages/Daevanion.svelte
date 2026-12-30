<script lang="ts">
  import type { Found } from "../../domain/armory.ts";
  import CharacterPicker from "../parts/CharacterPicker.svelte";
  import { CharacterSheet } from "../parts/sheet.svelte.ts";

  let open = $state<Found | null>(null), sheet = $state<CharacterSheet | null>(null);
  function pick(c: Found) {
    sheet?.dispose();
    open = c;
    sheet = new CharacterSheet(c);
    sheet.load({ gear: false });
  }
</script>

<CharacterPicker current={open} onopen={pick} />
{#if sheet}<p class="hint" data-test="status">{sheet.profile?.name ?? "…"} · {sheet.className} · boards {Object.keys(sheet.boards).length}/{sheet.profile?.boards?.length ?? 0}</p>{/if}
