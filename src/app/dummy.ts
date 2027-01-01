// Training Dummy runs: the player's edits, list in → list out (the page puts the result in `ui.dummyRuns` and saves it
// with infra/dummy.ts `saveRuns`). A logged run is replaced, never changed in place.
import type { DummyRun } from "../domain/dummy.ts";

/** A run renamed; an empty name keeps the old one. */
export const renameRun = (runs: DummyRun[], id: string, name: string): DummyRun[] =>
  runs.map((r) => (r.id === id && name.trim() ? { ...r, name: name.trim() } : r));
export const setNotes = (runs: DummyRun[], id: string, notes: string): DummyRun[] => runs.map((r) => (r.id === id ? { ...r, notes } : r));
export const deleteRun = (runs: DummyRun[], id: string): DummyRun[] => runs.filter((r) => r.id !== id);
export const deleteGroup = (runs: DummyRun[], group: string): DummyRun[] => runs.filter((r) => r.group !== group);
