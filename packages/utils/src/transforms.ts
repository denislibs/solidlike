import { signal, derived, effect } from '@flint/core';
import type { Signal, SubscribeOptions } from '@flint/core';

/**
 * Same brand symbol used by core's Signal interface (`Symbol.for` keys are
 * shared globally), so writable proxies satisfy `Signal<T>` without exporting
 * the symbol from core.
 */
const SIGNAL_BRAND = Symbol.for('flint.signal');

/**
 * Wraps a writable signal so writes outside `[min, max]` are clamped to range.
 * Reads pass through.
 */
export function clamped(initial: number, min: number, max: number): Signal<number> {
  const inner = signal(Math.min(Math.max(initial, min), max));
  return {
    [SIGNAL_BRAND]: true as const,
    get value() { return inner.value; },
    set value(v: number) { inner.value = Math.min(Math.max(v, min), max); },
    peek: () => inner.peek(),
    subscribe: (cb: (v: number) => void, opts?: SubscribeOptions) => inner.subscribe(cb, opts),
  } as unknown as Signal<number>;
}

/**
 * Wraps a writable signal so writes that fail `isValid` are silently dropped.
 */
export function validated<T>(initial: T, isValid: (v: T) => boolean): Signal<T> {
  const inner = signal(initial);
  return {
    [SIGNAL_BRAND]: true as const,
    get value() { return inner.value; },
    set value(next: T) { if (isValid(next)) inner.value = next; },
    peek: () => inner.peek(),
    subscribe: (cb: (v: T) => void, opts?: SubscribeOptions) => inner.subscribe(cb, opts),
  } as unknown as Signal<T>;
}

/**
 * A read-only signal that only updates when the source's new value passes
 * `predicate`. Otherwise the previous value is kept.
 */
export function filtered<T>(
  source: Signal<T>,
  predicate: (v: T) => boolean,
  initial: T,
): Signal<T> {
  const out = signal<T>(initial);
  effect(() => {
    const v = source.value;
    if (predicate(v)) out.value = v;
  });
  return out;
}

/**
 * A read-only signal that mirrors `source` but skips updates equal to the
 * previous value according to `equals`. Useful when a source emits identical
 * objects you want treated as no-ops.
 */
export function distinctUntilChanged<T>(
  source: Signal<T>,
  equals: (a: T, b: T) => boolean,
): Signal<T> {
  const out = signal<T>(source.peek());
  effect(() => {
    const v = source.value;
    if (!equals(out.peek(), v)) out.value = v;
  });
  return out;
}

/**
 * A read-only signal whose value is `fn(source.value)`. Just `derived`, but
 * with a one-argument signature.
 */
export function mapped<S, T>(source: Signal<S>, fn: (s: S) => T): Signal<T> {
  return derived(() => fn(source.value));
}

/**
 * A bidirectional view: reads through `read`, writes through `write`.
 *
 * @example
 * const cents = signal(2599);
 * const dollars = derivedWritable(cents, c => c / 100, d => Math.round(d * 100));
 * dollars.value = 30; // cents.value === 3000
 */
export function derivedWritable<S, T>(
  source: Signal<S>,
  read: (s: S) => T,
  write: (t: T) => S,
): Signal<T> {
  return {
    [SIGNAL_BRAND]: true as const,
    get value() { return read(source.value); },
    set value(t: T) { source.value = write(t); },
    peek: () => read(source.peek()),
    subscribe: (cb: (v: T) => void, opts?: SubscribeOptions) =>
      source.subscribe((s) => cb(read(s)), opts),
  } as unknown as Signal<T>;
}

/**
 * Replaces nullish (undefined / null) values from `source` with `fallback`.
 */
export function withDefault<T>(
  source: Signal<T | null | undefined>,
  fallback: T,
): Signal<T> {
  return derived(() => {
    const v = source.value;
    return v == null ? fallback : v;
  });
}
