/**
 * Bridges the Flint `effect()` (from @flint/core) to Solid's `effect(fn, initial)`
 * shape used everywhere in dom-expressions. The key difference is "current value
 * threading" — Solid's effect callback receives the previous return as argument,
 * which is how `insert()` carries the "previously mounted children" between runs
 * without an external bookkeeping data structure (i.e. our Parts).
 */
import { effect, untrack } from '@flint/core';

/**
 * Run `fn` reactively. On each run `fn(current)` receives the previous return
 * value; the new return becomes `current` for the next run. Returns a disposer.
 */
export function _$effect<T>(fn: (current: T | undefined) => T, initial?: T): () => void {
  let current: T | undefined = initial;
  return effect(() => {
    current = fn(current);
  });
}

export { untrack as _$untrack };
