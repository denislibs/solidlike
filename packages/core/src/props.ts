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
export type MergeProps<T extends readonly unknown[]> =
  T extends readonly [infer Head, ...infer Rest]
    ? Omit<Defined<Head>, keyof MergeProps<Rest>> & MergeProps<Rest>
    : Record<string, never>;

/**
 * Combine multiple props-like objects into a single Proxy that preserves
 * getter semantics. Last-source-wins for any key the sources share
 * (matches JS spread: `{ ...a, ...b }` — `b.x` wins). Sources may be
 * plain objects, getter-objects, or further `mergeProps` results — the
 * Proxy delegates so getters keep firing through multiple merge layers.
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
 * - One source → returned as-is (no Proxy wrapper)
 */
export function mergeProps<T extends readonly (object | null | undefined)[]>(
  ...sources: T
): MergeProps<T> {
  const filtered = sources.filter((s): s is object => s != null);
  if (filtered.length === 0) return {} as MergeProps<T>;
  if (filtered.length === 1) return filtered[0]! as MergeProps<T>;

  return new Proxy({} as AnyProps, {
    get(_, key) {
      // RTL: later sources override earlier (matches `{...a, ...b}`).
      for (let i = filtered.length - 1; i >= 0; i--) {
        const src = filtered[i] as AnyProps;
        if (key in src) return src[key];
      }
      return undefined;
    },
    has(_, key) {
      for (const src of filtered) {
        if (key in (src as AnyProps)) return true;
      }
      return false;
    },
    ownKeys() {
      const keys = new Set<string | symbol>();
      for (const src of filtered) {
        for (const k of Reflect.ownKeys(src as AnyProps)) keys.add(k);
      }
      return [...keys];
    },
    getOwnPropertyDescriptor(_, key) {
      for (let i = filtered.length - 1; i >= 0; i--) {
        const desc = Object.getOwnPropertyDescriptor(filtered[i] as AnyProps, key);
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
