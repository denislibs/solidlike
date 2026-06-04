/**
 * `_$mergeProps(...sources)` — combine multiple props-like objects into a
 * single Proxy that preserves getter semantics from each source.
 *
 * Why a Proxy rather than `{ ...a, ...b }`: spreading materialises every
 * property at the call site, freezing reactive getters into their current
 * value. The Proxy delegates reads to the underlying sources every time,
 * so a getter defined on `a` (compiled by @flint/jsx-compiler from
 * `<MyCard {...a} />`) keeps re-running through the consumer's effect.
 *
 * Last-source-wins for any given key (consistent with JavaScript spread
 * semantics): if `a` and `b` both define `text`, `b.text` wins. Sources
 * may be plain objects, getter-objects, or further Proxies — the Proxy
 * handler delegates via `Object.getOwnPropertyDescriptor` so getters
 * survive multiple merge layers.
 *
 * Adapted from solid-js's `mergeProps`. We mirror the same semantics so
 * consumers porting from Solid land in familiar territory.
 */

type Source = Record<string | symbol, unknown> | null | undefined;

export function _$mergeProps<T extends object>(...sources: Source[]): T {
  // Single-source fast path — avoid an extra Proxy when there's nothing
  // to merge. Compiler emits `_$mergeProps(x)` for bare `<Foo {...x}/>`
  // and a flat object for plain props — both should be cheap.
  const filtered = sources.filter((s): s is Record<string | symbol, unknown> => s != null);
  if (filtered.length === 0) return {} as T;
  if (filtered.length === 1) return filtered[0]! as T;

  return new Proxy({} as Record<string | symbol, unknown>, {
    get(_, key) {
      // Walk RTL so later sources override earlier — matches `{ ...a, ...b }`.
      for (let i = filtered.length - 1; i >= 0; i--) {
        const src = filtered[i]!;
        if (key in src) return src[key];
      }
      return undefined;
    },
    has(_, key) {
      for (const src of filtered) {
        if (key in src) return true;
      }
      return false;
    },
    ownKeys() {
      const keys = new Set<string | symbol>();
      for (const src of filtered) {
        for (const k of Reflect.ownKeys(src)) keys.add(k);
      }
      return [...keys];
    },
    getOwnPropertyDescriptor(_, key) {
      for (let i = filtered.length - 1; i >= 0; i--) {
        const src = filtered[i]!;
        const desc = Object.getOwnPropertyDescriptor(src, key);
        if (desc) {
          // Force enumerable+configurable so consumers can `Object.keys()`
          // / spread the Proxy without surprises. Preserve getter if any.
          return { ...desc, configurable: true, enumerable: true };
        }
      }
      return undefined;
    },
  }) as T;
}
