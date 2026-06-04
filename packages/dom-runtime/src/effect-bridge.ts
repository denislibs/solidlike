/**
 * Bridges the Flint `renderEffect()` (from @flint/core) to Solid's
 * `effect(fn, initial)` shape used throughout dom-expressions. Two
 * design choices baked in:
 *
 *   - **Sync, not async.** Compiler-emitted DOM bindings need the DOM to
 *     match signals before the writer regains control — otherwise a
 *     test that does `sig.value = 5; expect(el.textContent).toBe('5')`
 *     would have to await a microtask. Using `renderEffect` (sync) here
 *     matches Solid's `createRenderEffect` semantics.
 *
 *   - **Current-value threading.** Solid's `effect(fn, initial)`
 *     callback receives the previous return as its first arg; the new
 *     return becomes `current` for next run. That's how `insert()`
 *     carries the "previously mounted children" between runs without an
 *     external Parts bookkeeping structure.
 *
 * `_$untrack` is just a re-export — same semantics either way.
 */
import { renderEffect, untrack } from '@flint/core';

/**
 * Run `fn` reactively in render-effect mode (sync flush). On each run
 * `fn(current)` receives the previous return value; the new return
 * becomes `current` for the next run. Returns a disposer.
 */
export function _$effect<T>(fn: (current: T | undefined) => T, initial?: T): () => void {
  let current: T | undefined = initial;
  return renderEffect(() => {
    current = fn(current);
  });
}

export { untrack as _$untrack };
