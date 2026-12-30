// The Daevanion guide window's border (ui/DvGuideOverlay.svelte): which grip a press is on, and what a press becomes. Pure.
// The band is all edges and corners: dragged at once = resize from there (like an image editor), held still HOLD_MS first = move.

/** The band around the guide's grid, CSS px; the Rust watch uses it × the screen scale. */
export const GUIDE_BORDER = 16; // the outer few px are Tauri's own resize ring: a hold there resizes at once
/** A press held this long without moving, then dragged, moves the window. */
export const HOLD_MS = 300;
/** Movement that turns a press into a drag. */
const MOVE_PX = 4;

/** Tauri's resize directions. */
export type Grip = "North" | "South" | "East" | "West" | "NorthEast" | "NorthWest" | "SouthEast" | "SouthWest";

/** The grip under (x, y) in a w × h window with a `band` px border: a corner within 2 × band of it, else the edge; null = inside. */
export function gripAt(x: number, y: number, w: number, h: number, band: number): Grip | null {
  const n = y < band, s = y >= h - band, wE = x < band, e = x >= w - band;
  if (!n && !s && !wE && !e) return null;
  const nearN = y < band * 2, nearS = y >= h - band * 2, nearW = x < band * 2, nearE = x >= w - band * 2;
  const ns = n || (nearN && (wE || e)) ? "North" : s || (nearS && (wE || e)) ? "South" : "";
  const we = wE || (nearW && (n || s)) ? "West" : e || (nearE && (n || s)) ? "East" : "";
  return (ns + we) as Grip;
}

/** What a press on the band has become: dragged before the hold = resize, held still = move, else still deciding. */
export function pressOutcome(heldMs: number, movedPx: number): "resize" | "move" | "wait" {
  if (heldMs >= HOLD_MS) return "move";
  return movedPx > MOVE_PX ? "resize" : "wait";
}
