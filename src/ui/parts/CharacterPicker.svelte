<script lang="ts">
  // The Plan pages' character picker (Daevanion optimizer, Gear optimizer): the character played in game, the ones opened
  // on these pages (this PC: localStorage "aion2-plan-chars", at most RECENT_MAX), or a name + server looked up on the
  // official search. Opens the character played in game by itself until the player picks another.
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { NativeSelect, NativeSelectOption } from "$lib/components/ui/native-select/index.js";
  import { pickFound, type Found } from "../../domain/armory.ts";
  import { cleanRecent, pushRecent, sameCharacter } from "../../domain/players.ts";
  import { regionOf, serversIn } from "../../domain/servers.ts";
  import { searchPlayers } from "../../infra/armory.ts";
  import { ui } from "../state.svelte.ts";

  let { current, onopen, auto = true }: { current: Found | null; onopen: (c: Found) => void; auto?: boolean /* false = never opens the in-game character by itself */ } = $props();

  const KEY = "aion2-plan-chars";
  let mine = $state<Found[]>((() => { try { return cleanRecent(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { return []; } })());
  const me = $derived(ui.meter?.profile?.name && ui.meter.profile.serverId && regionOf(ui.meter.profile.serverId)
    ? { name: ui.meter.profile.name, serverId: ui.meter.profile.serverId } : null);
  let name = $state(""), server = $state(0), busy = $state(false), error = $state("");
  const servers = $derived(serversIn(regionOf(me?.serverId ?? current?.serverId ?? 0) || "eu"));
  const serverShown = $derived(server || me?.serverId || current?.serverId || servers[0]?.id || 0); // the player's pick, else theirs

  function open(c: Found) {
    mine = pushRecent(mine, c);
    try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* not kept */ }
    onopen(c);
  }
  async function find(n: string, serverId: number, byItself = false) {
    busy = true; error = "";
    try {
      const c = pickFound(await searchPlayers(n, serverId), n, serverId);
      if (byItself && current) return; // the player picked another while the search ran
      if (c) open(c); else error = `${n} not found on the official search`;
    } catch (e) { error = e instanceof Error ? e.message : String(e); }
    finally { busy = false; }
  }
  // The character played in game, once, while nothing was picked.
  let asked = false;
  $effect(() => { if (auto && me && !current && !asked) { asked = true; void find(me.name, me.serverId, true); } });

  const label = (c: Found) => `${c.name} · ${c.serverName}`;
  const chosen = $derived(current ? mine.findIndex((c) => sameCharacter(c, current!)) : -1);
</script>

<div class="flex flex-wrap items-center gap-2 text-sm">
  {#if mine.length}
    <NativeSelect aria-label="Character" value={chosen} onchange={(e) => { const c = mine[Number(e.currentTarget.value)]; if (c) open(c); }}>
      {#if chosen < 0}<NativeSelectOption value={-1}>Pick a character</NativeSelectOption>{/if}
      {#each mine as c, i (c.characterId + c.serverId)}<NativeSelectOption value={i}>{label(c)}{me && c.name.toLowerCase() === me.name.toLowerCase() && c.serverId === me.serverId ? " (in game)" : ""}</NativeSelectOption>{/each}
    </NativeSelect>
  {/if}
  <form class="flex flex-wrap items-center gap-2" onsubmit={(e) => { e.preventDefault(); if (name.trim()) void find(name.trim(), serverShown); }}>
    <Input class="h-8 w-40" placeholder="Other character" aria-label="Character name" bind:value={name} />
    <NativeSelect aria-label="Server" value={serverShown} onchange={(e) => { server = Number(e.currentTarget.value); }}>
      {#each servers as s (s.id)}<NativeSelectOption value={s.id}>{s.name}</NativeSelectOption>{/each}
    </NativeSelect>
    <Button size="sm" variant="outline" type="submit" disabled={busy || !name.trim()}>{busy ? "Looking…" : "Open"}</Button>
  </form>
  {#if error}<span class="text-xs text-destructive">{error}</span>{/if}
</div>
