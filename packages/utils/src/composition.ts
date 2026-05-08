import { signal, derived, effect } from '@flint/core';
import type { Signal, SubscribeOptions } from '@flint/core';

const SIGNAL_BRAND = Symbol.for('flint.signal');

type SignalValues<T extends readonly Signal<unknown>[]> = {
  [K in keyof T]: T[K] extends Signal<infer V> ? V : never;
};

/**
 * Combine multiple signals into a tuple. Equivalent to
 * `derived(() => [...signals.map(s => s.value)])`, but with proper typing.
 *
 * @example
 * const a = signal(1); const b = signal('x');
 * const ab = combineLatest([a, b]); // Signal<[number, string]>
 */
export function combineLatest<T extends readonly Signal<unknown>[]>(
  signals: T,
): Signal<SignalValues<T>> {
  return derived(() => signals.map((s) => s.value) as unknown as SignalValues<T>);
}

/**
 * Emits `[previous, current]` pairs as `source` updates. Initial `previous`
 * is `undefined`.
 */
export function pairwise<T>(source: Signal<T>): Signal<readonly [T | undefined, T]> {
  const out = signal<[T | undefined, T]>([undefined, source.peek()]);
  let prev: T | undefined = undefined;
  effect(() => {
    const v = source.value;
    out.value = [prev, v];
    prev = v;
  });
  return out;
}

/**
 * Stops updating after the Nth change to `source`. Initial value is the
 * source's current value at the time of call.
 */
export function take<T>(source: Signal<T>, n: number): Signal<T> {
  const out = signal<T>(source.peek());
  let count = 0;
  effect(() => {
    if (count >= n) return;
    out.value = source.value;
    count++;
  });
  return out;
}

/**
 * Skips the first `n` changes to `source`, then mirrors it. The initial value
 * is `initial` until the (n+1)th change.
 */
export function skip<T>(source: Signal<T>, n: number, initial: T): Signal<T> {
  const out = signal<T>(initial);
  let count = 0;
  effect(() => {
    const v = source.value;
    if (count < n) { count++; return; }
    out.value = v;
  });
  return out;
}

/**
 * Wrap an external mutable source (e.g. a Pinia store, a Redux store, a class
 * with subscribe semantics) as a writable signal.
 *
 * @example
 * const themeSignal = bridge(
 *   () => muiTheme.mode,
 *   (m) => muiTheme.setMode(m),
 *   (cb) => muiTheme.subscribe(cb),
 * );
 */
export function bridge<T>(
  getter: () => T,
  setter: (v: T) => void,
  subscribe: (cb: (v: T) => void) => () => void,
): Signal<T> {
  const out = signal<T>(getter());
  effect(() => subscribe((v) => { out.value = v; }));
  return {
    [SIGNAL_BRAND]: true as const,
    get value() { return out.value; },
    set value(v: T) { setter(v); out.value = v; },
    peek: () => out.peek(),
    subscribe: (cb: (v: T) => void, opts?: SubscribeOptions) => out.subscribe(cb, opts),
  } as unknown as Signal<T>;
}
