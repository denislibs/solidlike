/**
 * `viewTransition(fn)` — thin helper over `document.startViewTransition`.
 *
 * Wraps the DOM mutation in a View Transition when the browser supports
 * the API (Chromium 111+, Safari 18+); falls back to a plain synchronous
 * call elsewhere. Returns a promise that resolves when the transition
 * (or the synchronous mutation, in the fallback) is complete.
 *
 * @example
 * ```ts
 * import { viewTransition } from '@flint/animations';
 *
 * <button onClick={() => viewTransition(() => store.page = 'next')}>
 *   Next
 * </button>
 * ```
 *
 * For per-element transitions, mark the elements with
 * `view-transition-name: <unique-name>` in CSS. The browser snapshots them
 * individually and crossfades / morphs old→new automatically.
 */

interface ViewTransition {
  finished: Promise<void>;
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition(): void;
}

interface DocumentWithVT {
  startViewTransition?(cb: () => void | Promise<void>): ViewTransition;
}

export function viewTransition(fn: () => void | Promise<void>): Promise<void> {
  const doc = document as Document & DocumentWithVT;
  if (typeof doc.startViewTransition === 'function') {
    const transition = doc.startViewTransition(fn);
    return transition.finished;
  }
  // Fallback: run the mutation synchronously, resolve immediately.
  const result = fn();
  return Promise.resolve(result).then(() => undefined);
}

/** True when the browser supports the View Transitions API. Useful for
 *  conditional behaviour (e.g. only attach `view-transition-name` styles
 *  if you know they'll be honoured). */
export function supportsViewTransitions(): boolean {
  return typeof (document as Document & DocumentWithVT).startViewTransition === 'function';
}
