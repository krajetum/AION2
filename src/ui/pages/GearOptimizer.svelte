<script lang="ts">
  // Plan › Gear optimizer: a character's gear against best in slot (the Gear tab's cards) and the reroll / Transmute
  // queue (the Upgrades tab's), the same components and sheet as Players; Keep on your own characters.
  import { Button } from "$lib/components/ui/button/index.js";
  import UnderlineTabs from "$lib/components/app/UnderlineTabs.svelte";
  import type { Found } from "../../domain/armory.ts";
  import { regionOf } from "../../domain/servers.ts";
  import CharacterPicker from "../parts/CharacterPicker.svelte";
  import GearTab from "../parts/GearTab.svelte";
  import UpgradeCards from "../parts/UpgradeCards.svelte";
  import { keepFor } from "../parts/keep.ts";
  import { CARRY, CharacterSheet, RANKS } from "../parts/sheet.svelte.ts";
  import { ICON } from "../icons.ts";
  import { ui } from "../state.svelte.ts";

  let open = $state<Found | null>(null), sheet = $state<CharacterSheet | null>(null), tab = $state<"gear" | "upgrades">("upgrades");
  function pick(c: Found) { sheet?.dispose(); open = c; sheet = new CharacterSheet(c); sheet.load(); }
  $effect(() => () => sheet?.dispose());
  const me = $derived(ui.meter?.profile?.name && ui.meter.profile.serverId && regionOf(ui.meter.profile.serverId)
    ? { name: ui.meter.profile.name, serverId: ui.meter.profile.serverId } : null);
  const tabs = $derived([["upgrades", "Upgrades", ICON.enhance, sheet?.toImprove || ""], ["gear", "Gear & BiS", ICON.gearopt]] as const);
</script>

<div class="mb-3"><CharacterPicker current={open} onopen={pick} /></div>

{#if !open}
  <p class="hint">Pick a character: its gear is read from the official site.</p>
{:else if sheet?.error}
  <p class="hint">The profile couldn't be read: {sheet.error}. <Button size="xs" variant="outline" onclick={() => open && pick(open)}>Try again</Button></p>
{:else if sheet?.loading || !sheet?.profile}
  <p class="hint">Reading the profile…</p>
{:else if sheet.eqError}
  <p class="hint">The equipment couldn't be read: {sheet.eqError}. <Button size="xs" variant="outline" onclick={() => open && pick(open)}>Try again</Button></p>
{:else}
  <p class="mb-2 text-sm text-muted-foreground">{sheet.profile.name} · {sheet.className} · {sheet.profile.serverName}{sheet.reading ? ` · reading pieces ${sheet.reading.read}/${sheet.reading.total}…` : ""}</p>
  <div class="mb-3"><UnderlineTabs label="Gear optimizer" items={tabs} value={tab} onchange={(v) => { tab = v; }} /></div>
  {#if tab === "gear"}
    <GearTab {sheet} />
  {:else}
    <UpgradeCards up={sheet.upgrades} reading={sheet.reading} className={sheet.className} players={CARRY.players[sheet.className] ?? 0} source={CARRY} ranks={RANKS} keep={keepFor(open, me)} />
  {/if}
{/if}
