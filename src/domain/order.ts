// Reordering a list by drag and drop: the field bosses' favourites, the Daevanion optimizer's priorities.

/** `list` with the item at `from` moved to index `to` of the result (clamped); a `from` out of range gives a copy. */
export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
  return out;
}
