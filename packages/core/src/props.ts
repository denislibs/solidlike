/**
 * Props utilities — `mergeProps` and `splitProps` — for working with the
 * compiler-emitted getter-objects without freezing reactive sources.
 *
 * Why these exist:
 * - The compiler turns `<MyCard text={x.value}/>` into a props object
 *   shaped like `{ get text() { return x.value } }`. Reading `props.text`
 *   inside a tracking scope (effect / `_$insert` thunk) re-subscribes on
 *   every read — Solid-equivalent reactivity with a value-typed surface.
 * - **Destructuring kills it.** `const { text } = props` reads ONCE; from
 *   that point on `text` is a frozen string.
 * - `mergeProps` + `splitProps` let you compose / decompose props while
 *   keeping the getter behaviour intact.
 *
 * Both return Proxies that delegate reads through to the underlying
 * source objects. Reads are still O(1) — the Proxy walks at most one
 * level deep — but reactive getters survive merge/split.
 */

type AnyProps = Record<string | symbol, unknown>;

/**
 * Build the resolved type of `mergeProps(a, b, c, ...)` — each later source
 * overrides keys of earlier ones (matches JS spread). Equivalent of Solid's
 * `MergeProps` helper.
 *
 *   MergeProps<[A, B, C]>  ≡  Omit<Omit<A, keyof B>, keyof C> & Omit<B, keyof C> & C
 *
 * Concretely: `mergeProps({ a: 1 }, { a: 'x', b: 2 })` yields
 * `{ a: string; b: number }` — `b`'s `a: string` wins over `a`'s
 * `a: number`, and the union with `b` adds the new `b: 2` key.
 *
 * `null`/`undefined` sources are filtered out at compile time (mapped to
 * `{}` in the type) so a conditional source like `cond && extras` doesn't
 * pollute the result type.
 */
type Defined<T> = T extends null | undefined ? Record<string, never> : T;
/** Unwrap a `() => Foo` source down to `Foo` so the merged type still sees
 *  the underlying shape. Plain object sources pass through unchanged. */
type Unwrap<T> = T extends () => infer R ? Defined<R> : Defined<T>;
export type MergeProps<T extends readonly unknown[]> =
  T extends readonly [infer Head, ...infer Rest]
    ? Omit<Unwrap<Head>, keyof MergeProps<Rest>> & MergeProps<Rest>
    : Record<string, never>;

/**
 * Combine multiple props-like objects into a single Proxy that preserves
 * getter semantics. Last-source-wins for any key the sources share
 * (matches JS spread: `{ ...a, ...b }` — `b.x` wins). Sources may be:
 *
 *   - **plain objects** — read directly via the Proxy
 *   - **getter-objects** — getters keep firing through merge layers
 *   - **functions `() => object`** — invoked on every property access,
 *     letting the source be re-fetched from a reactive expression
 *
 * The function-source form is the equivalent of Solid's "dynamic spread"
 * fix: when the compiler sees `<MyCard {...obj}/>` it wraps `obj` in
 * `() => (obj)` so the Proxy re-reads `obj` on every property access. If
 * `obj` itself is a computed reference (`derived().value`,
 * `props.someComputed`, etc.) the latest value flows through to the
 * consumer instead of being frozen at spread time.
 *
 * Per-source generic inference means TypeScript autocompletes EVERY key
 * across all sources, with the correct (last-wins) type for shared keys:
 *
 * ```tsx
 * const Btn = (rawProps: ButtonProps) => {
 *   const props = mergeProps({ type: 'button' as const }, rawProps);
 *   //    ^ ComponentProps<'button'> ∪ { type: 'button' }
 *   //      → autocomplete shows native attrs + ButtonProps + the literal default
 *   return <button {...props} />;
 * };
 * ```
 *
 * Fast paths:
 * - Zero sources → empty object
 * - One source → returned as-is (no Proxy wrapper) — unless it's a function,
 *   then we still wrap so the function is dereferenced on access
 */
type Source = object | (() => object | null | undefined) | null | undefined;

function resolveSource(s: Source): object | null | undefined {
  if (typeof s === 'function') return (s as () => object | null | undefined)();
  return s as object | null | undefined;
}

export function mergeProps<T extends readonly Source[]>(
  ...sources: T
): MergeProps<T> {
  // Drop null/undefined sources upfront. Keep function sources untouched —
  // they get called on each property access in the Proxy traps below.
  const kept = sources.filter((s) => s != null) as Exclude<Source, null | undefined>[];
  if (kept.length === 0) return {} as MergeProps<T>;
  if (kept.length === 1 && typeof kept[0] !== 'function') {
    return kept[0]! as MergeProps<T>;
  }

  return new Proxy({} as AnyProps, {
    get(_, key) {
      // RTL: later sources override earlier (matches `{...a, ...b}`).
      for (let i = kept.length - 1; i >= 0; i--) {
        const src = resolveSource(kept[i] as Source) as AnyProps | null | undefined;
        if (src != null && key in src) return src[key];
      }
      return undefined;
    },
    has(_, key) {
      for (const s of kept) {
        const src = resolveSource(s as Source) as AnyProps | null | undefined;
        if (src != null && key in src) return true;
      }
      return false;
    },
    ownKeys() {
      const keys = new Set<string | symbol>();
      for (const s of kept) {
        const src = resolveSource(s as Source) as AnyProps | null | undefined;
        if (src != null) for (const k of Reflect.ownKeys(src)) keys.add(k);
      }
      return [...keys];
    },
    getOwnPropertyDescriptor(_, key) {
      for (let i = kept.length - 1; i >= 0; i--) {
        const src = resolveSource(kept[i] as Source) as AnyProps | null | undefined;
        if (src == null) continue;
        const desc = Object.getOwnPropertyDescriptor(src, key);
        if (desc) return { ...desc, configurable: true, enumerable: true };
      }
      return undefined;
    },
  }) as MergeProps<T>;
}

/**
 * Split a props object into two live views: a `picked` view containing
 * only the named keys and a `rest` view containing everything else.
 * Both views are Proxies — reading `picked.text` or `rest.foo` goes back
 * through the original `props`, so getter reactivity survives.
 *
 * Useful for "consume some props locally, forward the rest":
 * ```tsx
 * const Btn = (props: ComponentProps<'button'> & { variant: string }) => {
 *   const [local, rest] = splitProps(props, ['variant']);
 *   return <button class={() => `btn-${local.variant}`} {...rest} />;
 * };
 * ```
 *
 * Order: `keys[]` slot order is preserved. Anything not in `keys` lands
 * in `rest`. Keys present in `keys[]` but absent from `props` resolve to
 * `undefined` (mirrors plain JS access).
 */
export function splitProps<T extends object, K extends readonly (keyof T)[]>(
  props: T,
  keys: K,
): [Pick<T, K[number]>, Omit<T, K[number]>] {
  const keySet = new Set<unknown>(keys);

  const picked = new Proxy(props as AnyProps, {
    get(target, key) { return keySet.has(key) ? target[key as string] : undefined; },
    has(_, key) { return keySet.has(key) && key in (props as AnyProps); },
    ownKeys() {
      return Reflect.ownKeys(props as AnyProps).filter((k) => keySet.has(k));
    },
    getOwnPropertyDescriptor(target, key) {
      if (!keySet.has(key)) return undefined;
      const desc = Object.getOwnPropertyDescriptor(target, key);
      return desc ? { ...desc, configurable: true, enumerable: true } : undefined;
    },
  });

  const rest = new Proxy(props as AnyProps, {
    get(target, key) { return keySet.has(key) ? undefined : target[key as string]; },
    has(_, key) { return !keySet.has(key) && key in (props as AnyProps); },
    ownKeys() {
      return Reflect.ownKeys(props as AnyProps).filter((k) => !keySet.has(k));
    },
    getOwnPropertyDescriptor(target, key) {
      if (keySet.has(key)) return undefined;
      const desc = Object.getOwnPropertyDescriptor(target, key);
      return desc ? { ...desc, configurable: true, enumerable: true } : undefined;
    },
  });

  return [picked as Pick<T, K[number]>, rest as Omit<T, K[number]>];
}
