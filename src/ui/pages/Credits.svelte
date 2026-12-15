<script lang="ts">
  // Credits: whose work the app uses (as NOTICE.md lists it) and the Patreon link. Web links open in the browser (openLinksInBrowser).
  import { Button } from "$lib/components/ui/button/index.js";
  import Panel from "$lib/components/app/Panel.svelte";
  import { PATREON_URL } from "../../config.ts";
  import { ICON } from "../icons.ts";

  type Credit = [what: string, who: string, url: string, note: string];
  const ART: Credit[] = [
    ["Oreo, the Puurfect theme's cat", "Aichan_owo - itch.io", "https://aichan-owo.itch.io/little-black-cat-pixel-art-asset-pack",
      "\"Little Black Cat - Pixel Art Asset Pack\", used unchanged under its author's licence (not GPL-3.0)."],
    ["Advent calendar stickers", "jhanson9012", "https://opengameart.org/content/16x16-holiday-sprites", "\"16x16 Holiday Sprites\", CC0."],
    ["Advent calendar presents", "Kenney", "https://opengameart.org/content/holiday-pack-2016", "\"Holiday Pack 2016\", CC0."],
  ];
  const CODE: Credit[] = [
    ["DPS meter core, server names, class emblems", "A2Tools DPS Meter by taengu", "https://github.com/taengu/a2tools-dps-meter", "GPL-3.0."],
    ["Pet names", "gamers4.life", "https://gamers4.life/aion-2/database/en/pet/", "AION 2 database."],
    ["Which soul each monster drops, recipes", "aion2hub.com", "https://aion2hub.com", "Item database and crafting calculator."],
    ["Best in slot lines, carry shares", "kisk.app", "https://kisk.app", "Transcribed from the player's screenshots."],
    ["Advent calendar jokes", "British Comedy Guide, Chortle", "https://www.comedy.co.uk/features/bad-christmas-cracker-jokes/", "Credited under each joke."],
  ];
</script>

{#snippet list(items: Credit[])}<ul class="m-0 list-none p-0">{#each items as [what, who, url, note] (what)}
  <li class="border-b py-2.5 last:border-0"><div class="font-semibold">{what}</div>
    <div class="text-sm"><a class="text-primary underline underline-offset-2 hover:decoration-2" href={url} target="_blank" rel="noopener">{who}</a>
      <span class="text-muted-foreground"> · {note}</span></div></li>{/each}</ul>{/snippet}

<Panel title="Support the app">
  <p class="mt-0 mb-3 max-w-[75ch] text-muted-foreground">AION 2 Companion is free and open source. If it saves you time, you can support its development on Patreon.</p>
  <Button href={PATREON_URL} target="_blank" rel="noopener"><ICON.credits />Patreon</Button>
</Panel>
<Panel title="Art">{@render list(ART)}</Panel>
<Panel title="Code and data">{@render list(CODE)}</Panel>
<Panel title="AION 2">
  <p class="m-0 max-w-[75ch] text-muted-foreground">AION is a trademark of NCSOFT Corporation; the game's names, emblems and map pictures are © NCSOFT.
    This is an unofficial fan project, not affiliated with NCSOFT. Every licence is listed in the app's NOTICE.md.</p>
</Panel>
