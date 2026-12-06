// Mascot sprite atlases: Aseprite JSON exports (JSON Hash or Array, tags, a `feet` slice) parsed into an Atlas, and the
// player that picks a frame from per-frame durations, tag direction, repeat and `from>to` transition tags. Pure.

export function parseAseprite(_json: unknown, _once?: readonly string[]): { error: string } {
  return { error: "not built" };
}
