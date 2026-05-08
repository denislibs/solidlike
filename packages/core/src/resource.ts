import { signal, effect } from './signal.js';
import { getCurrentInjector } from './injector.js';
import type { Signal } from './types.js';

export interface Resource<T> {
  /** Latest successfully fetched value, or `undefined` until first resolve. */
  readonly data: Signal<T | undefined>;
  /** True while a fetch is in flight. */
  readonly loading: Signal<boolean>;
  /** Last error from a failed fetch, or `null`. Cleared at the start of each fetch. */
  readonly error: Signal<unknown>;
  /** Manually re-run the fetcher (does not track new signal deps). */
  refetch(): void;
  /** Stop reacting to dependencies and ignore any pending results. */
  dispose(): void;
}

export interface ResourceOptions<T> {
  /** Seed value for `data` before the first fetch resolves. */
  initialValue?: T;
}

/**
 * Async data primitive: runs `fetcher` immediately and re-runs it whenever any
 * signal it reads (synchronously, before await) changes. Race-safe — only the
 * latest invocation's result writes to `data`/`error`. The fetcher receives an
 * `AbortSignal` that is aborted on the next refetch and on dispose, so HTTP
 * libraries that honour it (e.g. `fetch`) can cancel stale work.
 *
 * Auto-cleanup: when called inside a component, the resource is disposed
 * automatically when the component disconnects. Outside of a component the
 * caller must dispose manually.
 *
 * @example
 * ```ts
 * const id = signal('alice');
 * const user = resource((signal) =>
 *   fetch(`/api/users/${id.value}`, { signal }).then(r => r.json()));
 * id.value = 'bob'; // aborts the alice fetch, kicks off a new one
 * ```
 */
export function resource<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  options?: ResourceOptions<T>,
): Resource<T> {
  const data = signal<T | undefined>(options?.initialValue);
  const loading = signal(false);
  const error = signal<unknown>(null);

  // Each fetch gets a monotonic token; results from a stale fetch are ignored.
  let token = 0;
  let disposed = false;
  let currentController: AbortController | null = null;

  const run = (): void => {
    if (disposed) return;
    const my = ++token;
    // Cancel the previous in-flight request — even if its callback is already
    // gated by the token check, an abort lets `fetch` close the connection.
    if (currentController) currentController.abort();
    const controller = new AbortController();
    currentController = controller;
    loading.value = true;
    error.value = null;
    // Call fetcher synchronously so signal reads inside its sync portion run
    // under the active tracker — otherwise the resource never reacts to deps.
    let p: Promise<T>;
    try {
      p = fetcher(controller.signal);
    } catch (e) {
      if (!disposed && my === token) { error.value = e; loading.value = false; }
      return;
    }
    Promise.resolve(p).then(
      (result) => {
        if (disposed || my !== token) return;
        data.value = result;
        loading.value = false;
      },
      (err) => {
        if (disposed || my !== token) return;
        error.value = err;
        loading.value = false;
      },
    );
  };

  // owned:false — we manage the effect's lifetime via dispose() below.
  const stop = effect(run, { owned: false });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    token++; // invalidate any in-flight results
    if (currentController) { currentController.abort(); currentController = null; }
    stop();
  };

  // Auto-register so the resource dies with the surrounding component (if any).
  getCurrentInjector()?.registerCleanup(dispose);

  return { data, loading, error, refetch: run, dispose };
}
