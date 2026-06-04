/**
 * Function-component lifecycle hooks: `onMount` and `onCleanup`.
 *
 * No Custom Element required — these are scope-based, not instance-based:
 *   - `onCleanup(fn)` registers a disposer with the current injector. Fires
 *     when the parent component unmounts (or the root render disposer runs).
 *   - `onMount(fn)` schedules a microtask that runs after the synchronous
 *     render returns — by which point the produced DOM has been inserted
 *     into the live tree by the caller (`render()` or a parent component).
 *
 * Mental model: the component function runs once per mount; it builds DOM
 * and wires up effects. Effects re-run as signals change. `onMount` is
 * "the moment the DOM is in the document"; `onCleanup` is "the moment my
 * scope is going away".
 *
 * Both must be called synchronously inside the component body (or in
 * something the body called synchronously). After the function returns,
 * `getCurrentInjector()` may point elsewhere — calling `onCleanup` then
 * would attach to the wrong scope.
 */
import { getCurrentInjector } from './injector.js';

/**
 * Register a function to run when the current reactive scope disposes.
 * If called outside any scope (e.g. at module top level), the cleanup
 * never fires — and `console.warn`s in dev to surface the mistake.
 */
export function onCleanup(fn: () => void): void {
  const injector = getCurrentInjector();
  if (!injector) {
    if (typeof console !== 'undefined') {
      console.warn(
        'Flint: onCleanup() called outside a reactive scope — cleanup will never fire. ' +
        'Call onCleanup from inside a function component or effect.',
      );
    }
    return;
  }
  injector.registerCleanup(fn);
}

/**
 * Schedule `fn` to run after the current render pass completes — i.e.
 * after the DOM produced by the component has been inserted into its
 * parent. Useful for measuring layout, focusing inputs, registering
 * resize observers, etc.
 *
 * Implementation: queue a microtask. Caller is expected to have inserted
 * the returned DOM before the microtask flushes. This holds for the two
 * supported callers: `render()` (synchronous append in same tick) and
 * `_$createComponent` via `_$insert` (synchronous as well — `_$insert`
 * runs the parent's effect immediately on first registration).
 *
 * If the scope is disposed before the microtask runs, `fn` is skipped.
 */
export function onMount(fn: () => void): void {
  const injector = getCurrentInjector();
  let disposed = false;
  if (injector) {
    injector.registerCleanup(() => { disposed = true; });
  }
  queueMicrotask(() => {
    if (disposed) return;
    try { fn(); } catch (err) {
      if (typeof console !== 'undefined') {
        console.error('Flint: onMount handler threw', err);
      }
    }
  });
}
