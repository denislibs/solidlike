import { signal } from '@flint/core';
import type { Signal } from '@flint/core';

export interface MockSignal<T> extends Signal<T> {
  /** Number of `.value =` writes performed (including no-op writes). */
  readonly writeCount: number;
  /** Number of `.subscribe()` calls performed. */
  readonly subscribeCount: number;
  /** Reset both counters to zero (does not affect the value or active subscriptions). */
  resetCounts(): void;
}

/**
 * Wrap a real reactive signal with spy counters for `.value` writes and
 * `.subscribe()` calls. The signal stays fully reactive — derived/effect
 * still react to its changes — but tests can assert how many times something
 * read or wrote it.
 *
 * @example
 * ```ts
 * const counter = mockSignal(0);
 * provideMock(CounterService, { count: counter });
 * mount(MyButton);
 * expect(counter.subscribeCount).toBe(1);
 * counter.value = 5;
 * expect(counter.writeCount).toBe(1);
 * ```
 */
export function mockSignal<T>(initial: T): MockSignal<T> {
  const inner = signal(initial);
  let writes = 0;
  let subs = 0;

  const handler: ProxyHandler<typeof inner> = {
    get(target, prop, receiver) {
      if (prop === 'writeCount')     return writes;
      if (prop === 'subscribeCount') return subs;
      if (prop === 'resetCounts')    return () => { writes = 0; subs = 0; };
      if (prop === 'subscribe') {
        return (cb: (v: T) => void, opts?: { immediate?: boolean }) => {
          subs++;
          return target.subscribe(cb, opts);
        };
      }
      // Forward .value (and any other prop) to the inner signal with the
      // inner as receiver so its getter sees the correct `this`.
      return Reflect.get(target, prop, target);
    },
    set(target, prop, value) {
      if (prop === 'value') writes++;
      return Reflect.set(target, prop, value, target);
    },
  };

  return new Proxy(inner, handler) as unknown as MockSignal<T>;
}
