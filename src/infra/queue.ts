// The armory's request queue (infra/armory.ts), apart so `node --test` covers it: at most `max` requests in flight,
// started at least `gapMs` apart. Waiters: "first" (the page being looked at) before "later" (background lookups), and
// among the later ones a URL the player clicked (`urge`) before the rest: the PvP Log's kill rows queued a hundred
// lookups and an opened match waited behind them (issue #234).

export interface Queue {
  /** Waits for a free slot (at most `max` in flight, starts `gapMs` apart). An urgent `url` goes before every non-urgent waiter. Returns `done`. */
  slot(first?: boolean, url?: string): Promise<() => void>;
  /** Marks a URL urgent: its waiter (now or later, retries too) is picked right after the "first" waiters. Empty URL ignored. */
  urge(url: string): void;
  /** A URL the player clicked (`urge`). */
  isUrgent(url: string): boolean;
}

export function makeQueue(max = 4, gapMs = 150, now = Date.now, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Queue {
  let inFlight = 0, lastStart = 0;
  const first: (() => void)[] = [], later: { url: string; go: () => void }[] = [];
  // ponytail: kept for the session (a few clicked URLs), so a retry or a later re-fetch of one is still urgent.
  const urgent = new Set<string>();
  const next = () => {
    const f = first.shift();
    if (f) return f;
    const i = later.findIndex((w) => urgent.has(w.url));
    return (i >= 0 ? later.splice(i, 1)[0] : later.shift())?.go;
  };
  return {
    async slot(isFirst = false, url = "") {
      // A finished request hands its slot straight to the next waiter (no re-check, so nobody loses their place).
      if (inFlight >= max) await new Promise<void>((go) => (isFirst ? first.push(go) : later.push({ url, go })));
      else inFlight++;
      const t = now(), wait = lastStart + gapMs - t;
      lastStart = Math.max(t, lastStart + gapMs);
      if (wait > 0) await sleep(wait);
      return () => { const go = next(); if (go) go(); else inFlight--; };
    },
    urge(url) { if (url) urgent.add(url); },
    isUrgent: (url) => urgent.has(url),
  };
}
