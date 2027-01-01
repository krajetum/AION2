// The save file's JSON without reading the whole save each time: one $derived text per part, so Svelte's own change
// tracking says which parts to redo (a whole $state.snapshot took ~370 ms on a 2.6 MB save, in release builds too).

class Part {
  #get: () => unknown;
  constructor(get: () => unknown) { this.#get = get; }
  /** In a new object each time: Svelte reads a $derived whose value came out equal (a list downloaded again, the same)
   *  anew at every save after. */
  made = $derived.by(() => ({ json: JSON.stringify(this.#get()) as string | undefined }));
}

/**
 * `JSON.stringify(data())`, kept part by part: one per key, and for the keys in `deep` (objects) one per key of theirs.
 * Waits a microtask first: a $derived first made inside an $effect would end with it and give its old text from then on.
 */
export function textOf(data: () => object, deep: string[] = []): () => Promise<string> {
  const parts = new Map<string, Part>();
  const object = (path: string, get: () => Record<string, unknown>, deep: string[]): string => {
    const out: string[] = [];
    for (const key of Object.keys(get())) {
      const value = () => get()[key], at = `${path}/${key}`;
      let text: string | undefined;
      if (deep.includes(key)) text = object(at, value as () => Record<string, unknown>, []);
      else {
        let part = parts.get(at);
        if (!part) parts.set(at, (part = new Part(value)));
        text = part.made.json;
      }
      if (text !== undefined) out.push(`${JSON.stringify(key)}:${text}`);
    }
    return `{${out.join(",")}}`;
  };
  return async () => {
    await null;
    return object("", data as () => Record<string, unknown>, deep);
  };
}
