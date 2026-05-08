import { signal, effect, resource } from '@flint/core';
import type { Signal, Resource } from '@flint/core';

/**
 * Wrap a `resource` with periodic auto-refresh. Calls `refetch()` every
 * `intervalMs`. The interval is paused while the surrounding component is
 * unmounted (resource disposes itself).
 *
 * @example
 * const status = polled(s => fetch('/api/status', { signal: s }).then(r => r.json()), 10_000);
 */
export function polled<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  intervalMs: number,
): Resource<T> {
  const r = resource(fetcher);
  effect(() => {
    const id = setInterval(() => r.refetch(), intervalMs);
    return () => clearInterval(id);
  });
  return r;
}

/**
 * Turn a Promise into a tagged-union signal. Stays at `'loading'` until the
 * promise settles, then transitions to `'success'` or `'error'`.
 *
 * Note: this fires only once. For repeated work, use `resource` from core
 * or `asyncState` from `./collections`.
 */
export type Loadable<T, E = unknown> =
  | { state: 'loading' }
  | { state: 'success'; value: T }
  | { state: 'error'; error: E };

export function loadable<T, E = unknown>(promise: Promise<T>): Signal<Loadable<T, E>> {
  const out = signal<Loadable<T, E>>({ state: 'loading' });
  promise.then(
    (value) => { out.value = { state: 'success', value }; },
    (error: E) => { out.value = { state: 'error', error }; },
  );
  return out;
}

export interface RetryOptions {
  /** Total attempts (default 3). */
  retries?: number;
  /** Base delay in ms (default 200). Each retry doubles the wait. */
  baseDelayMs?: number;
  /** Optional predicate — return true to retry on this error, false to give up. */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
}

/**
 * Run `fetcher`, retry on rejection with exponential backoff. Not a signal
 * factory — a function utility intended for use inside `resource` fetchers.
 */
export async function retried<T>(
  fetcher: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const { retries = 3, baseDelayMs = 200, shouldRetry } = options;
  let lastErr: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await fetcher();
    } catch (err) {
      lastErr = err;
      if (attempt === retries - 1) break;
      if (shouldRetry && !shouldRetry(err, attempt)) break;
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

/**
 * Wrap an async function so identical argument tuples within `ttlMs` return
 * the cached result. Cache keys are computed via `JSON.stringify(args)` —
 * pass values that JSON-serialise stably.
 */
export function cached<Args extends unknown[], T>(
  fn: (...args: Args) => Promise<T>,
  ttlMs: number,
): (...args: Args) => Promise<T> {
  const store = new Map<string, { at: number; value: T }>();
  return async (...args: Args): Promise<T> => {
    const key = JSON.stringify(args);
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await fn(...args);
    store.set(key, { at: Date.now(), value });
    return value;
  };
}
