import { signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

export interface DerivedAsync<T> {
  /** Latest resolved value, or `initial` (or `undefined`) before first resolve. */
  readonly value: Signal<T | undefined>;
  /** True while a fetch is in flight. */
  readonly loading: Signal<boolean>;
  /** Manually re-run the fetcher. */
  refetch(): void;
}

/**
 * Lightweight async signal: `value` + `loading` only.
 *
 * Use `resource()` from `@flint/core` if you also need `error`, `AbortSignal`,
 * or explicit `dispose()`. `derivedAsync` is appropriate when the fetch is
 * cheap, idempotent, and a transient failure can simply leave the previous
 * value in place.
 *
 * Race-safe via a token: stale resolutions never overwrite a newer fetch.
 * Auto-disposes with the surrounding component.
 *
 * @example
 * ```ts
 * const id = signal('alice');
 * const profile = derivedAsync(() => fetch(`/u/${id.value}`).then(r => r.json()));
 * ```
 */
export function derivedAsync<T>(fetcher: () => Promise<T>, initial?: T): DerivedAsync<T> {
  const value = signal<T | undefined>(initial);
  const loading = signal(false);
  let token = 0;

  const run = (): void => {
    const my = ++token;
    loading.value = true;
    let p: Promise<T>;
    try {
      // Synchronous call so signal reads in fetcher's sync portion are tracked.
      p = fetcher();
    } catch {
      if (my === token) loading.value = false;
      return;
    }
    Promise.resolve(p).then(
      (v) => { if (my === token) { value.value = v; loading.value = false; } },
      () => { if (my === token) { loading.value = false; } },
    );
  };

  // owned: true (default) — auto-cleans with the surrounding component injector.
  effect(run);

  return {
    value,
    loading,
    refetch: run,
  };
}
