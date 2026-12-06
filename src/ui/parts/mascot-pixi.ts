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
      const H = app.renderer.height;
      scene.sprites.forEach((p, n) => {
        const { c, s } = slot(n), f = p.atlas.frames[p.frame], t = f && textureOf(p.png, p.atlas, p.frame);
        c.visible = true;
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
      app.render();
    },
    resize(w, h) { if (!dead) { app.renderer.resize(Math.max(1, w), Math.max(1, h)); app.render(); } },
    destroy() {
      if (dead) return;
      dead = true;
      for (const t of frames.values()) t.destroy(false);
      const urls = [...sheets.keys()];
      app.destroy(true, { children: true });
      void P.Assets.unload(urls).catch(() => {});
    },
  };
}
