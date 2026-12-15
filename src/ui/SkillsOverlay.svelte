<script lang="ts">
  // The skill cooldowns window (index.html#skills, opened by src-tauri/src/meter.rs): the skills picked in Settings ›
  // Overlays for the character played, as a row of icons like the game's hotbar. A skill cooling down is dark with the
  // time left on it; once ready its icon flashes for a second. The cooldowns are the game's own, with your reductions
  // (the meter's cooldowns.rs). Icons fill the window's height: drag its corner in Edit overlays to size them.
  import { skillIconUrl } from "../domain/meter.ts";
  import { cdText, justReady, timeLeft, type Cooldown, type SeenPick } from "../domain/skill-tracker.ts";
  import { onMeter, onSkillPicks } from "../infra/meter.ts";

  let picks = $state<SeenPick[]>([]);
  let casts = $state<Cooldown[]>([]);
  let now = $state(Date.now());
  let height = $state(56); // the window's: the time left is about 2/5 of an icon's height
  const fontPx = $derived(Math.max(10, Math.round((height - 6) * 0.38)));
  $effect(() => onMeter((u) => { casts = u.cooldowns ?? []; }));
  $effect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    onSkillPicks((p) => { picks = p; }).then((f) => { if (gone) f(); else off = f; });
    return () => { gone = true; off?.(); };
  });
  $effect(() => { const t = setInterval(() => { now = Date.now(); }, 100); return () => clearInterval(t); });

  const rows = $derived(picks.map((p) => {
    const c = casts.find((x) => x.skill === p.skill);
    const left = timeLeft(c, now);
    return { ...p, left, ready: justReady(c, now) };
  }));
</script>

<svelte:window bind:innerHeight={height} />

<div class="skills-ov flex h-screen items-center gap-[4%] overflow-hidden p-[3px] select-none" data-tauri-drag-region>
  {#each rows as s (s.skill)}
    <div class="skill-cd relative aspect-square h-full flex-none overflow-hidden rounded-md border border-border/70 bg-secondary" class:cooling={s.left > 0} class:flash={s.ready}
      title={s.name} data-tauri-drag-region>
      {#if s.icon}<img class="size-full object-cover" src={skillIconUrl(s.icon)} alt={s.name} draggable="false" data-tauri-drag-region>
      {:else}<span class="grid size-full place-items-center text-[10px] leading-tight text-muted-foreground" data-tauri-drag-region>{s.name}</span>{/if}
      {#if s.left > 0}<span class="absolute inset-0 grid place-items-center font-semibold tabular-nums text-white" style:font-size="{fontPx}px" data-tauri-drag-region>{cdText(s.left)}</span>{/if}
    </div>
  {/each}
</div>
