// Mascot sprite atlases: Aseprite JSON exports (JSON Hash or Array, tags, a `feet` slice) parsed into an Atlas, and the
// player that picks a frame from per-frame durations, tag direction, repeat and `from>to` transition tags. Pure.

export interface Rect { x: number; y: number; w: number; h: number }
/** feet: where the character stands in the cell (px), placed on the body's bottom centre. */
export interface AtlasFrame { rect: Rect; ms: number; feet: { x: number; y: number } }
export type TagDir = "forward" | "reverse" | "pingpong" | "pingpong_reverse";
/** repeat: passes before holding the last frame; 0 = loop forever. */
export interface AtlasTag { name: string; from: number; to: number; dir: TagDir; repeat: number }
/** size: the sheet's (meta.size, else the frames' extent); cell: the first frame's. */
export interface Atlas { size: { w: number; h: number }; cell: { w: number; h: number }; frames: AtlasFrame[]; tags: Record<string, AtlasTag>; first: string }
/** The template's ground line: y 58 in a 64 px cell, scaled to the cell's height when no `feet` slice says otherwise. */
export const DEFAULT_GROUND = 58 / 64;

const DIRS: readonly TagDir[] = ["forward", "reverse", "pingpong", "pingpong_reverse"];
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isRect = (r: any): r is Rect => !!r && num(r.x) && num(r.y) && num(r.w) && num(r.h) && r.w > 0 && r.h > 0;

/** An Aseprite export → an Atlas, or why not. `once` = tag names played once though the JSON has no repeat. */
export function parseAseprite(json: unknown, once: readonly string[] = []): Atlas | { error: string } {
  const j = json as any;
  if (!j || typeof j !== "object" || !j.frames || typeof j.frames !== "object") return { error: "no frames" };
  const list: any[] = Array.isArray(j.frames) ? j.frames : Object.values(j.frames);
  if (!list.length) return { error: "no frames" };
  const frames: AtlasFrame[] = [];
  for (const [i, f] of list.entries()) {
    if (!f || !isRect(f.frame)) return { error: `frame ${i}: no rect` };
    if (!num(f.duration) || f.duration <= 0) return { error: `frame ${i}: bad duration` };
    const { x, y, w, h } = f.frame;
    frames.push({ rect: { x, y, w, h }, ms: f.duration, feet: { x: w / 2, y: Math.round(h * DEFAULT_GROUND) } });
  }
  const tags: Record<string, AtlasTag> = {};
  for (const t of j.meta?.frameTags ?? []) {
    if (!t || typeof t.name !== "string" || !num(t.from) || !num(t.to) || t.from < 0 || t.from > t.to || t.to >= frames.length)
      return { error: `tag ${t?.name}: out of range` };
    if (tags[t.name]) continue;
    const rep = /^[1-9]\d*$/.test(t.repeat ?? "") ? Number(t.repeat) : 0;
    tags[t.name] = { name: t.name, from: t.from, to: t.to, dir: DIRS.includes(t.direction) ? t.direction : "forward",
      repeat: rep || (once.includes(t.name) ? 1 : 0) };
  }
  const names = Object.keys(tags);
  if (!names.length) tags.default = { name: "default", from: 0, to: frames.length - 1, dir: "forward", repeat: 0 };
  const feet = (j.meta?.slices ?? []).find((s: any) => s?.name === "feet");
  const keys = ((feet?.keys ?? []) as any[]).filter((k) => num(k?.frame) && isRect(k.bounds)).sort((a, b) => a.frame - b.frame);
  for (const [i, f] of frames.entries()) {
    const k = keys.filter((k) => k.frame <= i).pop();
    if (!k) continue;
    const p = k.pivot && num(k.pivot.x) && num(k.pivot.y) ? k.pivot : { x: k.bounds.w / 2, y: k.bounds.h };
    f.feet = { x: k.bounds.x + p.x, y: k.bounds.y + p.y };
  }
  const sz = j.meta?.size, size = sz && num(sz.w) && num(sz.h) ? { w: sz.w, h: sz.h }
    : { w: Math.max(...frames.map((f) => f.rect.x + f.rect.w)), h: Math.max(...frames.map((f) => f.rect.y + f.rect.h)) };
  return { size, cell: { w: frames[0].rect.w, h: frames[0].rect.h }, frames, tags, first: names[0] ?? "default" };
}

/** A tag's frame indices in play order: pingpong goes there and back without repeating the end frames. */
export function sequence(t: AtlasTag): number[] {
  const up = Array.from({ length: t.to - t.from + 1 }, (_, i) => t.from + i), down = [...up].reverse();
  if (t.dir === "reverse") return down;
  if (t.dir === "pingpong") return [...up, ...down.slice(1, -1)];
  if (t.dir === "pingpong_reverse") return [...down, ...up.slice(1, -1)];
  return up;
}

/** The tag an animation plays: its own, else `idle`, else the atlas's first. */
export const tagFor = (a: Atlas, anim: string): string => (a.tags[anim] ? anim : a.tags.idle ? "idle" : a.first);
const seqOf = (a: Atlas, tag: string) => sequence(a.tags[tagFor(a, tag)]);
/** One pass of a tag, ms. */
export const tagMs = (a: Atlas, tag: string): number => seqOf(a, tag).reduce((s, i) => s + a.frames[i].ms, 0);

/** The position within the tag's sequence at `ms` since it started: loops, or holds the last step after `repeat` passes. */
export function stepIndex(a: Atlas, tag: string, ms: number): number {
  const t = a.tags[tagFor(a, tag)], seq = sequence(t), total = tagMs(a, tag);
  if (ms <= 0) return 0;
  if (t.repeat && ms >= total * t.repeat) return seq.length - 1;
  let m = ms % total;
  for (const [n, i] of seq.entries()) { if (m < a.frames[i].ms) return n; m -= a.frames[i].ms; }
  return seq.length - 1;
}
/** The frame (index into `a.frames`) a tag shows at `ms` since it started. */
export const frameIndex = (a: Atlas, tag: string, ms: number): number => seqOf(a, tag)[stepIndex(a, tag, ms)];
/** ms from the tag's start to the start of its sequence step `n`. */
export const msToFrame = (a: Atlas, tag: string, n: number): number =>
  seqOf(a, tag).slice(0, n).reduce((s, i) => s + a.frames[i].ms, 0);

/** What plays: the animation wanted, the tag shown for it (its own, or a `from>to` transition into it), since when. */
export interface Play { anim: string; tag: string; start: number }
/** The play at `now` for the animation wanted: a change plays the `from>to` tag once when the atlas has one, then the
 *  target from where it ended; a change during a transition goes straight on (from the transition's target). */
export function advance(p: Play | null, wanted: string, now: number, a: Atlas): Play {
  if (!p) return { anim: wanted, tag: tagFor(a, wanted), start: now };
  if (p.anim !== wanted) {
    const tr = `${p.anim}>${wanted}`;
    return a.tags[tr] ? { anim: wanted, tag: tr, start: now } : { anim: wanted, tag: tagFor(a, wanted), start: now };
  }
  // The atlas changed under it (winter on / off): a tag it lacks, or a fallback where the anim now has its own tag.
  if (!a.tags[p.tag] || (!p.tag.includes(">") && p.tag !== tagFor(a, wanted))) return { anim: wanted, tag: tagFor(a, wanted), start: p.start };
  if (p.tag.includes(">")) {
    const ms = tagMs(a, p.tag);
    if (now - p.start >= ms) return { anim: wanted, tag: tagFor(a, wanted), start: p.start + ms };
  }
  return p;
}

/** How a sheet is drawn: its atlas (src/assets/mascots/<atlas>.json), the scale on screen, and whether `thrown` is its
 *  curled frame turned a quarter per frame (the cat has no thrown frames). */
export interface MascotSheet { atlas: string; scale: number; spinThrown?: boolean }
/** Every 48 px class sheet (scripts/mascots.py) shares one atlas, at 2x. */
export const LEGACY_CLASS: MascotSheet = { atlas: "legacy-class", scale: 2 };
/** Sheets with their own atlas; any other sheet is a class sheet. A migrated mascot = an entry here + its PNG and JSON. */
export const MASCOT_ATLASES: Record<string, MascotSheet> = {
  "little-black-cat": { atlas: "little-black-cat", scale: 4, spinThrown: true },
};
/** A sheet's atlas; in winter `<atlas>-winter` when `have` says it exists, else the normal one. */
export function sheetAtlas(sheet: string, winter: boolean, have: (stem: string) => boolean): MascotSheet {
  const m = MASCOT_ATLASES[sheet] ?? LEGACY_CLASS;
  return winter && have(`${m.atlas}-winter`) ? { ...m, atlas: `${m.atlas}-winter` } : m;
}
