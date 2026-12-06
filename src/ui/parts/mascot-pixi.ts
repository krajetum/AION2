// The mascot's renderer: one transparent PixiJS canvas over the stage (never taking the pointer) drawing the mascot and
// its extras from their atlases (domain/mascot-atlas.ts), crisp (nearest filtering) and snapped to the device pixel.
// The only importer of pixi.js, loaded on demand. Mascot.svelte decides what is drawn where (a Scene), this only draws.
import type { Atlas } from "../../domain/mascot-atlas.ts";

/** One sprite: frame `frame` of `atlas` (from /mascots/<png>.png) with its feet on the bottom centre of a `box` px square
 *  whose left is `x` and bottom `bottom` px above the stage's; flip -1 = mirrored; spin = radians about the box's centre. */
export interface Placed { png: string; atlas: Atlas; frame: number; x: number; bottom: number; box: number; flip: 1 | -1; spin?: number; asleep?: boolean }
/** zzz: the dozing "z" (ms = time since it fell asleep); vortex: the rift's portal, (x, bottom) = its box's left / bottom. */
export interface Scene { sprites: Placed[]; zzz?: { x: number; bottom: number; ms: number }; vortex?: { x: number; bottom: number; ms: number } }
export interface MascotStage { draw(s: Scene): void; resize(w: number, h: number): void; destroy(): void }

type Pixi = typeof import("pixi.js");
type Slot = { c: import("pixi.js").Container; s: import("pixi.js").Sprite };

/** Loads pixi.js and makes the stage in `host`; null + a warning when the renderer can't start. */
export async function createStage(host: HTMLElement): Promise<MascotStage | null> {
  let P: Pixi, app: import("pixi.js").Application;
  try {
    P = await import("pixi.js");
    app = new P.Application();
    await app.init({ width: host.clientWidth || 1, height: host.clientHeight || 1, backgroundAlpha: 0, antialias: false,
      resolution: devicePixelRatio || 1, autoDensity: true, roundPixels: true, preference: "webgl", autoStart: false });
  } catch (e) {
    console.warn("mascot: the renderer could not start", e);
    return null;
  }
  const canvas = app.canvas;
  Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", pointerEvents: "none" });
  host.appendChild(canvas);

  // Sheets: loaded once each (nearest filtering); a frame's texture per sheet and frame index.
  const sheets = new Map<string, import("pixi.js").Texture | null>(), frames = new Map<string, import("pixi.js").Texture>();
  let dead = false;
  const textureOf = (png: string, atlas: Atlas, i: number) => {
    const url = `/mascots/${png}.png`;
    if (!sheets.has(url)) {
      sheets.set(url, null);
      P.Assets.load<import("pixi.js").Texture>(url).then((t) => {
        if (dead) return;
        t.source.scaleMode = "nearest";
        sheets.set(url, t);
      }, (e) => console.warn(`mascot: ${url} did not load`, e));
    }
    const sheet = sheets.get(url);
    if (!sheet) return null; // not loaded yet: keep what was drawn
    const key = `${url}#${i}`;
    let t = frames.get(key);
    if (!t) {
      const r = atlas.frames[i].rect;
      t = new P.Texture({ source: sheet.source, frame: new P.Rectangle(r.x, r.y, r.w, r.h) });
      frames.set(key, t);
    }
    return t;
  };

  // Behind the sprites: the rift's vortex and the dozing "z" (drawn before the mascot, as the page did).
  const under = new P.Container(), vortex = new P.Graphics();
  const zzz = new P.Text({ text: "z", style: { fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 14, fontWeight: "700", fill: cssColour("--muted-foreground") } });
  zzz.anchor.set(0.5);
  under.addChild(vortex, zzz);
  app.stage.addChild(under);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const pool: Slot[] = [];
  const slot = (n: number): Slot => {
    while (pool.length <= n) {
      const c = new P.Container(), s = new P.Sprite();
      s.visible = false;
      c.addChild(s);
      app.stage.addChild(c);
      pool.push({ c, s });
    }
    return pool[n];
  };
  const px = (v: number) => Math.round(v * app.renderer.resolution) / app.renderer.resolution;

  return {
    draw(scene) {
      if (dead) return;
      // Moved to a screen with another scale: render at its density.
      if ((devicePixelRatio || 1) !== app.renderer.resolution) app.renderer.resize(app.renderer.width, app.renderer.height, devicePixelRatio || 1);
      const H = app.renderer.height;
      scene.sprites.forEach((p, n) => {
        const { c, s } = slot(n), f = p.atlas.frames[p.frame], t = f && textureOf(p.png, p.atlas, p.frame);
        c.visible = !!t; // not loaded (or failed): nothing here rather than a pooled slot's old sprite
        if (!t) return;
        const k = p.box / p.atlas.cell.h;
        // The container sits on the box's centre (the spin's pivot); the feet go to the box's bottom centre.
        c.position.set(px(p.x + p.box / 2), px(H - p.bottom - p.box / 2));
        c.rotation = p.flip * (p.spin ?? 0); // CSS's scaleX(flip) rotate(spin): the mirror turns the spin around
        s.texture = t;
        s.visible = true;
        s.anchor.set(f.feet.x / f.rect.w, f.feet.y / f.rect.h);
        s.position.set(0, p.box / 2);
        s.scale.set(p.flip * k, k);
        s.tint = p.asleep ? 0xb3b3b3 : 0xffffff;
      });
      for (let n = scene.sprites.length; n < pool.length; n++) pool[n].c.visible = false;
      zzz.visible = !!scene.zzz;
      if (scene.zzz) {
        // 2.4 s: fades in to 30%, out by the end, drifting +12 / -24 px and growing from .6 to 1.2.
        const t = (scene.zzz.ms % 2400) / 2400, e = ease(t);
        zzz.alpha = t < 0.3 ? ease(t / 0.3) : 1 - ease((t - 0.3) / 0.7);
        zzz.scale.set(0.6 + 0.6 * e);
        zzz.position.set(px(scene.zzz.x + zzz.width / 2 + 12 * e), px(H - scene.zzz.bottom - zzz.height / 2 - 24 * e));
      }
      vortex.clear();
      if (scene.vortex) drawVortex(vortex, scene.vortex.x + 66, H - scene.vortex.bottom - 66, still ? 0 : scene.vortex.ms);
      app.render();
    },
    resize(w, h) { if (!dead) { app.renderer.resize(Math.max(1, w), Math.max(1, h)); app.render(); } },
    destroy() {
      if (dead) return;
      dead = true;
      for (const t of frames.values()) t.destroy(false);
      // ponytail: the sheets stay in Pixi's Assets cache (a few small PNGs): unloading could destroy one a new stage is
      // loading (Assets.unload waits for the pending load, then destroys it). Unload them if mascots ever get large.
      app.destroy(true, { children: true });
    },
  };
}

const ease = (t: number) => t * t * (3 - 2 * t);
const TURN = Math.PI * 2;

/** The rift's portal in a 132 px box centred on (cx, cy): spiral arms (light / mid / dark every quarter) turning one way
 *  once per 0.8 s, an inner disc, a 1.08 pulse over 1.6 s, and a glow of two larger translucent discs. ms 0 = still. */
function drawVortex(g: import("pixi.js").Graphics, cx: number, cy: number, ms: number) {
  const pulse = 1 + 0.04 * (1 - Math.cos(TURN * ms / 1600)), r = (v: number) => v * pulse, turn = -TURN * (ms % 800) / 800;
  g.circle(cx, cy, r(96)).fill({ color: 0x5b33b0, alpha: 0.12 });
  g.circle(cx, cy, r(80)).fill({ color: 0xb28cff, alpha: 0.18 });
  const arm = (from: number, to: number, color: number) => {
    const a = turn + from * TURN / 360, b = turn + to * TURN / 360, rin = r(11), rout = r(43);
    g.moveTo(cx + Math.cos(a) * rout, cy + Math.sin(a) * rout).arc(cx, cy, rout, a, b)
      .lineTo(cx + Math.cos(b) * rin, cy + Math.sin(b) * rin).arc(cx, cy, rin, b, a, true).closePath().fill(color);
  };
  for (let q = 0; q < 360; q += 90) { arm(q, q + 14, 0xc9b3ff); arm(q + 14, q + 40, 0xb28cff); arm(q + 40, q + 90, 0x5b33b0); }
  g.circle(cx, cy, r(21)).fill(0x7b4fd6);
  g.circle(cx, cy, r(15)).fill(0xb28cff);
  g.circle(cx, cy, r(7)).fill(0xc9b3ff);
}

/** A CSS colour token as 0xRRGGBB (drawn on a 1 px canvas: the tokens are oklch, which Pixi doesn't read). */
function cssColour(name: string): number {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return 0x999999;
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#999";
  c.fillRect(0, 0, 1, 1);
  const [rr, gg, bb] = c.getImageData(0, 0, 1, 1).data;
  return (rr << 16) | (gg << 8) | bb;
}
