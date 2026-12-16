<script lang="ts">
  // One skill of the cooldowns overlay in its own square window (index.html#skill-<base>, src-tauri/src/skill_squares.rs).
  // Dragged on its own, or with its group once linked: dropped next to another square it snaps flush and links (the
  // Rust side). A right-click unlinks it. Cooling down: dark with the time left; ready: a gold flash for a second.
  // A buff's square (id ≥ BUFF_ID, buff-timers.plan.md): on you = full colour with how long it still lasts and its
  // stacks from 2; off = dimmed.
  import { skillIconUrl } from "../domain/meter.ts";
  import { buffOf, castOf, cdText, isBuff, justReady, skillBase, timeLeft, type BuffTimer, type Cooldown, type SeenPick } from "../domain/skill-tracker.ts";
  import { onHudEdit, onMeter, onSkillLinks, onSkillPicks, unlinkSkillSquare } from "../infra/meter.ts";

  let { label }: { label: string } = $props();
  const base = $derived(Number(label.slice("skill-".length)));
  let picks = $state<SeenPick[]>([]);
  let casts = $state<Cooldown[]>([]);
  let timers = $state<BuffTimer[]>([]);
  let linked = $state(false);
  let editing = $state(false);
  let now = $state(Date.now());
  let side = $state(52);

  $effect(() => onMeter((u) => { casts = u.cooldowns ?? []; timers = u.buffTimers ?? []; }));
  $effect(() => {
    let offs: (() => void)[] = [];
    let gone = false;
    const keep = (p: Promise<() => void>) => p.then((f) => { if (gone) f(); else offs.push(f); });
    keep(onSkillPicks((p) => { picks = p; }));
    keep(onSkillLinks((l) => { linked = l.includes(label); }));
    return () => { gone = true; offs.forEach((f) => f()); };
  });
  $effect(() => { onHudEdit((on) => { editing = on; }); });
  $effect(() => { const t = setInterval(() => { now = Date.now(); }, 100); return () => clearInterval(t); });

  const pick = $derived(picks.find((p) => skillBase(p.skill) === base));
  const buff = $derived(isBuff(base));
  const cast = $derived(pick && !buff ? castOf(casts, pick.skill) : undefined);
  const on = $derived(buff ? buffOf(timers, base) : undefined);
  const left = $derived(buff ? Math.max(0, (on?.endMs ?? 0) - now) : timeLeft(cast, now));
  const ready = $derived(!buff && justReady(cast, now));
  const text = $derived(cdText(left));
  // "1:45" needs more room than "45".
  const fontPx = $derived(Math.max(10, Math.round(side * (text.length > 2 ? 0.28 : 0.4))));

  // The corner: dragged, this square resizes; once let go every square takes its size (skill_squares.rs).
  async function resize(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().startResizeDragging("SouthEast").catch((err) => console.warn("Resize failed", err));
  }

  function unlink(e: MouseEvent) {
    e.preventDefault();
    if (linked) unlinkSkillSquare(label);
  }
</script>

<svelte:window bind:innerHeight={side} />

<div class="skill-cd fixed inset-0 overflow-hidden rounded-md border bg-secondary select-none" class:cooling={!buff && left > 0} class:flash={ready} class:off={buff && left <= 0}
  class:border-border={!linked && !editing} class:linked class:editing title={pick ? `${pick.name}${linked ? " · linked (right-click to unlink)" : ""}` : ""}
  oncontextmenu={unlink} data-tauri-drag-region role="img" aria-label={pick?.name ?? "Skill"}>
  {#if pick?.icon}<img class="size-full object-cover" src={skillIconUrl(pick.icon)} alt={pick.name} draggable="false" data-tauri-drag-region>
  {:else}<span class="grid size-full place-items-center text-center text-[10px] leading-tight text-muted-foreground" data-tauri-drag-region>{pick?.name ?? ""}</span>{/if}
  {#if left > 0}<span class="absolute inset-0 grid place-items-center font-semibold tabular-nums text-white" style:font-size="{fontPx}px" data-tauri-drag-region>{text}</span>{/if}
  {#if buff && left > 0 && (on?.stacks ?? 1) >= 2}<span class="stacks absolute right-0.5 top-0 font-semibold tabular-nums text-white" style:font-size="{Math.max(9, Math.round(side * 0.3))}px" data-tauri-drag-region>{on?.stacks}</span>{/if}
  <button class="grip" class:show={editing} data-slot="grip" aria-label="Resize every square" title="Drag to resize every square" onpointerdown={resize}></button>
</div>

<style>
  /* A buff not on you: its icon dimmed. */
  .off > :global(img), .off > span:not(.stacks) { filter: grayscale(1); opacity: 0.35; }
  .stacks { text-shadow: 0 0 3px var(--background), 0 0 2px var(--background); }
  .linked { border-color: color-mix(in oklch, var(--primary) 55%, transparent); }
  .editing { border: 2px dashed var(--primary); cursor: move; }
  /* The corner grip: on hover, always while editing the overlays. */
  .grip { all: unset; position: absolute; right: 0; bottom: 0; width: max(8px, 28%); height: max(8px, 28%); cursor: nwse-resize; opacity: 0;
    background: linear-gradient(135deg, transparent 50%, var(--primary) 50%); }
  .skill-cd:hover .grip, .grip.show { opacity: 0.9; }
</style>
