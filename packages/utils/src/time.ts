import { signal, derived, effect } from '@flint/core';
import type { Signal } from '@flint/core';

/**
 * Returns a read-only signal that follows `source` after `ms` milliseconds of
 * inactivity. Resets the timer on every change to `source`.
 *
 * @example
 * const search = signal('');
 * const debouncedSearch = debounced(search, 300);
 */
export function debounced<T>(source: Signal<T>, ms: number): Signal<T> {
  const out = signal(source.peek());
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const v = source.value;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { out.value = v; }, ms);
    return () => { if (timer) clearTimeout(timer); };
  });
  return out;
}

/**
 * Emits at most once per `ms`. Trailing edge included so the last value is
 * never dropped.
 */
export function throttled<T>(source: Signal<T>, ms: number): Signal<T> {
  const out = signal(source.peek());
  let last = 0;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingValue: T | undefined;

  effect(() => {
    const v = source.value;
    const now = Date.now();
    const elapsed = now - last;

    if (elapsed >= ms) {
      out.value = v;
      last = now;
    } else {
      pendingValue = v;
      if (!pendingTimer) {
        pendingTimer = setTimeout(() => {
          out.value = pendingValue!;
          last = Date.now();
          pendingTimer = undefined;
        }, ms - elapsed);
      }
    }
    return () => { if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = undefined; } };
  });

  return out;
}

/**
 * A read-only signal that lags `source` by exactly `ms`. Unlike `debounced`,
 * every change still propagates — it just arrives later.
 */
export function delayed<T>(source: Signal<T>, ms: number): Signal<T> {
  const out = signal(source.peek());
  effect(() => {
    const v = source.value;
    const id = setTimeout(() => { out.value = v; }, ms);
    return () => clearTimeout(id);
  });
  return out;
}

/**
 * A counter signal that increments every `ms` milliseconds. Useful as a
 * "tick" dependency for periodic refreshes.
 */
export function interval(ms: number): Signal<number> {
  const out = signal(0);
  effect(() => {
    const id = setInterval(() => { out.value = out.peek() + 1; }, ms);
    return () => clearInterval(id);
  });
  return out;
}

/**
 * A reactive `Date.now()` that ticks at the given resolution.
 *
 * @param updateMs interval in ms between updates (default 1000)
 */
export function now(updateMs = 1000): Signal<number> {
  const out = signal(Date.now());
  effect(() => {
    const id = setInterval(() => { out.value = Date.now(); }, updateMs);
    return () => clearInterval(id);
  });
  return out;
}

export interface Countdown {
  readonly remaining: Signal<number>;
  readonly running: Signal<boolean>;
  start(seconds: number): void;
  pause(): void;
  resume(): void;
  reset(): void;
}

/** A controllable countdown timer with start/pause/resume/reset. */
export function countdown(): Countdown {
  const remaining = signal(0);
  const running = signal(false);

  effect(() => {
    if (!running.value) return;
    const id = setInterval(() => {
      const r = remaining.peek();
      if (r <= 0) { running.value = false; return; }
      remaining.value = r - 1;
    }, 1000);
    return () => clearInterval(id);
  });

  return {
    remaining, running,
    start(seconds) { remaining.value = seconds; running.value = true; },
    pause() { running.value = false; },
    resume() { if (remaining.peek() > 0) running.value = true; },
    reset() { running.value = false; remaining.value = 0; },
  };
}

export interface Stopwatch {
  readonly elapsed: Signal<number>;
  readonly running: Signal<boolean>;
  start(): void;
  pause(): void;
  reset(): void;
}

/** Counts UP every second from when `start()` is called. */
export function stopwatch(): Stopwatch {
  const elapsed = signal(0);
  const running = signal(false);

  effect(() => {
    if (!running.value) return;
    const id = setInterval(() => { elapsed.value = elapsed.peek() + 1; }, 1000);
    return () => clearInterval(id);
  });

  return {
    elapsed, running,
    start() { running.value = true; },
    pause() { running.value = false; },
    reset() { running.value = false; elapsed.value = 0; },
  };
}

/**
 * A formatted clock string updated every second (or as `updateMs` dictates).
 * @example
 * const time = clock(d => d.toLocaleTimeString());
 */
export function clock(format: (d: Date) => string, updateMs = 1000): Signal<string> {
  const t = now(updateMs);
  return derived(() => format(new Date(t.value)));
}
