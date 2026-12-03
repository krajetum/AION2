<script lang="ts">
  // The mascot (domain/mascot.ts): your class's little character, walking along the bottom of the window once the game
  // says who you play. It shouts with the alerts, clings on through the Spacetime Rift while it is open, fights a wisp in
  // the Dimensional Invasion's first minutes, gets a lantern critter's visit in the Shugo Festival's, hops when a hidden
  // cube is in view, cheers when you open it and sulks when someone else does. Drag it, throw it, shake it.
  // Winter (holiday.ts winterOn): its winter sheet (hat, scarf, mittens), cocoa now and then, skates, a present on
  // today's Advent door, a sparkler at New Year, a snowman by it while it sleeps; a click throws a snowball at it and
  // every 5 hits cover it a bit more until it is a snowman, which it shakes off (or you do) and throws one back.
  import { ANIMS, animOf, asleep, arrived, countShakes, eventsNow, EXTRAS, flightMs, FRAME, frameAt, grab, hitSnow, incoming, layersOf, mood, newBody, noSnow,
    outgoing, release, SHAKE_OFF_MS, SHAKES_DIZZY, CAT, catPos, sheetFor, sheetRows, SHEET_COLS, snowballAt, SNOWBALL_RELEASE_MS, snowStuck, snowTick, step,
    throwSnowball, throwVelocity, wakeCocoa, winterSheet, type Anim, type Body, type Sample, type Throw } from "../../domain/mascot.ts";
  import { newYearShow, winterOn } from "../../domain/holiday.ts";
  import { RESET_CONFIG } from "../../config.ts";
  import { untrack } from "svelte";
  import { ui } from "../state.svelte.ts";
  import { winterNow } from "../winter.ts";

  const SCALE = 2, CAT_SCALE = 4;

  // The stage is the window right of the sidebar (232 px, the 52 px icon rail when narrow: style.css), so the mascot
  // never stands on the page links.
  let winWidth = $state(800), height = $state(600);
  const side = $derived(winWidth <= 760 ? 52 : 232);
  const width = $derived(winWidth - side);
  const profile = $derived(ui.meter?.profile);
  // Puurfect (settings.appTheme): Aichan_owo's black cat, also out of game, read from the pack's own sheet (CAT).
  const puurfect = $derived(ui.data.settings.appTheme === "puurfect");
  const sheet = $derived(!ui.data.settings.mascot ? null : puurfect ? CAT.src
    : profile ? sheetFor(profile.job, ui.data.settings.mascotGender, profile.serverId) : null);
  // The winter look: a different picture of the same mascot (switching it doesn't drop it in again).
  // The cat has no winter sheet or winter rows: no winter look, cocoa, skates or snowballs for it.
  const winter = $derived(!puurfect && winterOn(ui.data.settings.winterTheme, winterNow(ui.now)));
  // Its box: a class mascot's 48 px frame at 2x, the cat's 32 px cell at 4x.
  const SIZE = $derived(puurfect ? CAT.h * CAT_SCALE : FRAME * SCALE);

  let body = $state<Body | null>(null);
  let anim = $state<Anim>("idle"), frame = $state(0), hop = $state(0), shake = $state(0);
  let animStart = 0;
  // How big the sheet is drawn.
  const sheetSize = $derived(puurfect ? `${CAT.width * CAT_SCALE}px ${CAT.height * CAT_SCALE}px` : `${SHEET_COLS * SIZE}px ${sheetRows(winter) * SIZE}px`);
  // The cat has no thrown frames: its curled frame, turned a quarter each frame.
  const turn = $derived(puurfect && anim === "thrown" ? ` rotate(${-90 * frame}deg)` : "");
  // The events (time zone math): once a second, not every frame.
  let events = $state({ rift: false, fight: false, festival: false }), eventsAt = 0;
  let festFrame = $state(0), snowmanFrame = $state(0);
  const extraFrame = (name: keyof typeof EXTRAS, ms: number) => Math.floor(ms / 1000 * EXTRAS[name].fps) % EXTRAS[name].frames;
  let sleeping = $state(false), lastInput = Date.now(); // the last pointer move or key in the companion's window
  // Where the frame is in its sheet (px).
  const pos = $derived(puurfect ? catPos(sleeping ? "sad" : anim, sleeping ? 3 : frame, CAT_SCALE) : [-frame * SIZE, -ANIMS[anim].row * SIZE]);
  const awake = () => { lastInput = Date.now(); };

  // Winter snowballs: the snow on it, the balls in flight (the player's at it, its own back) and how they are drawn.
  let snow = noSnow(), cover = $state(-1); // snow: read only in the tick
  let flights: { t: Throw; hit: boolean; atIt: boolean }[] = [];
  let balls = $state<{ x: number; y: number; frame: number; dir: number }[]>([]);
  let shaken = false, flinchUntil = 0, backWanted = 0, released = -1;

  // The festival critter stands on the side with room; the snowman (asleep, winter) on the other when both are there.
  const festLeft = $derived(body ? (body.x > SIZE ? body.x - SIZE * 0.85 : body.x + SIZE * 0.85) : 0);

  // Pointer: grab, drag, throw, shake; a short press without moving is a click (a little hop; in winter a snowball at it).
  let samples: Sample[] = [];
  let grabX = 0, grabY = 0, down: Sample | null = null, downY = 0;

  $effect(() => {
    if (!sheet) { body = null; return; }
    // A new character (or class, or gender): it drops in from above.
    body = newBody(Math.random() * Math.max(0, untrack(() => width) - SIZE), Date.now()); // a resize doesn't drop it again
    snow = noSnow(); flights = []; balls = [];
    let last = performance.now(), raf = 0;
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000), now = Date.now();
      last = t;
      if (now - eventsAt >= 1000) { events = eventsNow(now, RESET_CONFIG.timeZone); eventsAt = now; }
      const w = winter;
      const m = mood({ now, cues: ui.mascotCues, cubeInView: !!ui.meter?.cubes?.live.length, lastOpened: ui.meter?.cubes?.opened.at(-1) ?? null, events,
        winter: w, newYear: newYearShow(winterNow(now)) });
      let b = body!;

      // Snowballs in flight: the player's count when they land on it (even if a hidden window skipped the splat).
      const drawn: typeof balls = [], next: typeof flights = [];
      for (const f of flights) {
        if (!f.hit && arrived(f.t, now)) { f.hit = true; if (f.atIt) { snow = hitSnow(snow, now); flinchUntil = now + 150; } }
        const p = snowballAt(f.t, now);
        if (!p) continue;
        next.push(f);
        drawn.push({ x: p.x, y: p.y, frame: p.frame, dir: f.t.to.x >= f.t.from.x ? 1 : -1 });
      }
      flights = next;
      if (drawn.length || balls.length) balls = drawn;
      const s = snowTick(snow, now, shaken, !!m, w);
      shaken = false;
      snow = s.snow;
      // The throw back waits until it is on its feet again (shaken: it lands and is dizzy first); a mood or the
      // winter's end cancels it.
      if (s.throwBack) backWanted = now;
      if (m || !w) backWanted = 0;
      if (backWanted) { const thrown = throwSnowball(b, now); if (thrown) { b = thrown; backWanted = 0; } }

      // Nothing going on and the window untouched for a while: it dozes off where it stands.
      const wasAsleep = sleeping;
      sleeping = asleep(b, m, now, lastInput);
      // Woken up in winter: a cup of cocoa first (the player's wish, 2026-12-01).
      if (wasAsleep && !sleeping && w && !m && !snowStuck(snow)) b = wakeCocoa(b, now) ?? b;
      // Something is going on (or it sleeps, or it is covered in snow): it stops and stays put.
      const throwing = b.act === "snowball" && !m; // its throw back goes on, asleep or not
      if ((m || sleeping || snowStuck(snow)) && (b.state === "walk" || b.state === "idle") && !throwing)
        b = { ...b, state: "idle", until: now + 1_000, act: undefined };
      b = step(b, dt, now, width, height, SIZE, Math.random, w);
      body = b;
      const onGround = b.state === "idle" || b.state === "walk";
      const a = snow.shakeUntil && onGround ? "dizzy" : animOf(b, m, w);
      if (a !== anim) { anim = a; animStart = now; }
      const since = (now - animStart) / 1000;
      // Its own throw: the ball leaves its hand on the row's 5th frame.
      if (a === "snowball" && released !== animStart && now - animStart >= SNOWBALL_RELEASE_MS) {
        released = animStart;
        flights = [...flights, { t: outgoing(b, SIZE, width, now), hit: false, atIt: false }];
      }
      frame = sleeping ? 0 : frameAt(a, now - animStart);
      hop = a === "happy" ? Math.abs(Math.sin(since * Math.PI * 1.6)) * 28 : a === "celebrate" ? Math.abs(Math.sin(since * Math.PI * 2)) * 14 : 0;
      shake = a === "rift" || a === "shout" ? (Math.random() - 0.5) * 3 : now < flinchUntil ? (Math.random() - 0.5) * 4 : 0;
      // The snow over it: its layers (the head blinks now and then), or bursting off while it shakes it away.
      const layers = layersOf(snow);
      cover = snow.shakeUntil ? 4 + Math.min(2, Math.floor((now - snow.shakeUntil + SHAKE_OFF_MS) / (SHAKE_OFF_MS / 3)))
        : layers ? (layers === 3 && now % 4_000 < 200 ? 3 : layers - 1) : -1;
      festFrame = extraFrame("festival", now);
      snowmanFrame = extraFrame("snowman", now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function pointerdown(e: PointerEvent) {
    if (!body || e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    grabX = e.clientX - body.x;
    grabY = (height - e.clientY) - body.y;
    down = { t: Date.now(), x: e.clientX, y: e.clientY };
    downY = body.y;
    samples = [down];
    body = grab(body);
  }
  function pointermove(e: PointerEvent) {
    if (!body || body.state !== "held") return;
    const now = Date.now();
    samples = [...samples.filter((p) => now - p.t <= 1_000), { t: now, x: e.clientX, y: e.clientY }];
    const x = Math.min(width - SIZE, Math.max(0, e.clientX - grabX));
    if (Math.abs(x - body.x) > 1) body.dir = x > body.x ? 1 : -1;
    body.x = x;
    body.y = Math.min(height - SIZE, Math.max(0, height - e.clientY - grabY));
  }
  function pointerup(e: PointerEvent) {
    if (!body || body.state !== "held") return;
    const now = Date.now();
    const click = down && now - down.t < 300 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5;
    if (click && winter) {
      // A snowball at it from the nearer edge; it stays where it was (on the ground, or falls from where it was).
      // It waits for the ball where it stands (else a ball could land where it was).
      const t = incoming(body, SIZE, width, now);
      flights = [...flights, { t, hit: false, atIt: true }];
      body = downY <= 0 ? { ...body, y: 0, state: "idle", until: now + flightMs(t) + 500 } : release(body, 0, 0, 0, now);
    } else if (click) body = release(body, 0, 420, 0, now);
    else {
      const v = throwVelocity(samples), shakes = countShakes(samples, now);
      if (shakes >= SHAKES_DIZZY) shaken = true; // shaken: the snow falls off
      body = release(body, v.vx, v.vy, shakes, now);
    }
    down = null; samples = [];
  }
</script>

<svelte:window bind:innerWidth={winWidth} bind:innerHeight={height} onpointermove={awake} onpointerdown={awake} onkeydown={awake} />

{#snippet extra(name: keyof typeof EXTRAS, f: number, left: number, bottom: number, flip: number)}
  <i class="mascot-extra" aria-hidden="true" style:left="{left}px" style:bottom="{bottom}px" style:width="{SIZE}px" style:height="{SIZE}px"
    style:background-image="url(/mascots/{name}.png)" style:background-size="{EXTRAS[name].frames * SIZE}px {SIZE}px"
    style:background-position="-{f * SIZE}px 0" style:transform="scaleX({flip})"></i>{/snippet}

{#if sheet && body}<div class="mascot-stage" style:left="{side}px">
  {#if sleeping}<i class="mascot-zzz" style:left="{body.x + SIZE * 0.6}px" style:bottom="{body.y + SIZE * 0.75}px" aria-hidden="true">z</i>{/if}
  {#if anim === "rift"}<i class="mascot-vortex" style:left="{body.dir > 0 ? body.x + SIZE - 30 : body.x - 102}px" style:bottom="{body.y + SIZE / 2 - 66}px"></i>{/if}
  {#if anim === "fight"}{@render extra("foe", frame, body.dir > 0 ? body.x + SIZE * 0.72 : body.x - SIZE * 0.72, body.y, body.dir)}{/if}
  {#if events.festival && body.state !== "held"}
    {@render extra("festival", festFrame, festLeft, body.state === "air" ? 0 : body.y, festLeft < body.x ? -1 : 1)}{/if}
  {#if sleeping && winter}{@const left = events.festival ? (festLeft < body.x ? body.x + SIZE * 0.85 : body.x - SIZE * 0.85) : festLeft}
    {@render extra("snowman", snowmanFrame, left, body.y, left < body.x ? -1 : 1)}{/if}
  <button class="mascot" aria-label="Mascot: drag it, throw it, shake it" title="" style:left="{body.x + shake}px" style:bottom="{body.y + hop}px"
    style:width="{SIZE}px" style:height="{SIZE}px" style:background-image="url(/mascots/{winterSheet(sheet, winter)}.png)"
    style:background-size={sheetSize}
    style:background-position="{pos[0]}px {pos[1]}px" style:transform="scaleX({body.dir}){turn}"
    class:held={body.state === "held"} class:asleep={sleeping} onpointerdown={pointerdown} onpointermove={pointermove} onpointerup={pointerup} onpointercancel={pointerup}></button>
  {#if cover >= 0}{@render extra("snowcover", cover, body.x + shake, body.y + hop, body.dir)}{/if}
  {#each balls as ball, i (i)}{@render extra("snowball-fx", ball.frame, ball.x, ball.y, ball.dir)}{/each}
</div>{/if}
