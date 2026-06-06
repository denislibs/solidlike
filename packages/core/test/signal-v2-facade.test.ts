/**
 * Tests for the Flint-API facade in signal-v2.ts (signal(), effect(),
 * renderEffect(), derived(), SignalImpl class, batch, flushSync, untrack,
 * catchError). These cover the same surface as the existing signal.test.ts
 * + effect.test.ts + derived.test.ts in v1, but go through the v2
 * internals.
 *
 * Phase 7 will swap the v1 implementations behind `signal.ts` to call these
 * adapters — at which point THE EXISTING TESTS in signal.test.ts/effect/
 * derived will validate the same behaviour through the public API. This
 * file just locks v2 in place sooner.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  signal,
  derived,
  effect,
  renderEffect,
  batch,
  flushSync,
  untrack,
  catchError,
  SignalImpl,
  createRoot,
} from '../src/signal-v2.js';

describe('signal() facade', () => {
  it('initial value via .value', () => {
    createRoot(() => {
      const s = signal(42);
      expect(s.value).toBe(42);
    });
  });

  it('updates via .value =', () => {
    createRoot(() => {
      const s = signal(0);
      s.value = 5;
      expect(s.value).toBe(5);
    });
  });

  it('peek() reads without subscribing', () => {
    createRoot(() => {
      const s = signal('hi');
      let runs = 0;
      renderEffect(() => { void s.peek(); runs++; });
      s.value = 'bye';
      expect(runs).toBe(1);  // didn't re-run — peek doesn't track
    });
  });

  it('respects equals option', () => {
    createRoot(() => {
      const s = signal({ id: 1 }, { equals: (a, b) => a.id === b.id });
      let runs = 0;
      renderEffect(() => { void s.value; runs++; });
      s.value = { id: 1 };
      expect(runs).toBe(1);
      s.value = { id: 2 };
      expect(runs).toBe(2);
    });
  });

  it('subscribe fires on .value =', () => {
    createRoot(() => {
      const s = signal('a');
      const seen: string[] = [];
      s.subscribe(v => seen.push(v));
      s.value = 'b';
      s.value = 'c';
      expect(seen).toEqual(['b', 'c']);
    });
  });

  it('subscribe immediate option fires once with current value', () => {
    createRoot(() => {
      const s = signal('init');
      const seen: string[] = [];
      s.subscribe(v => seen.push(v), { immediate: true });
      expect(seen).toEqual(['init']);
      s.value = 'next';
      expect(seen).toEqual(['init', 'next']);
    });
  });

  it('subscribe returns unsubscribe', () => {
    createRoot(() => {
      const s = signal(0);
      const cb = vi.fn();
      const off = s.subscribe(cb);
      s.value = 1;
      expect(cb).toHaveBeenCalledTimes(1);
      off();
      s.value = 2;
      expect(cb).toHaveBeenCalledTimes(1);
    });
  });
});

describe('SignalImpl class (subclassable)', () => {
  it('is the class returned by signal()', () => {
    createRoot(() => {
      const s = signal(0);
      expect(s).toBeInstanceOf(SignalImpl);
    });
  });

  it('subclass can override the setter (read-only pattern)', () => {
    class ReadOnly<T> extends SignalImpl<T> {
      override set value(_v: T) {
        throw new TypeError('read-only');
      }
      // Re-declare getter — TS classes require both halves matched
      override get value(): T { return super.value; }
      writeBypass(next: T): void { super.value = next; }
    }
    createRoot(() => {
      const s = new ReadOnly(0);
      expect(() => { s.value = 5; }).toThrow(TypeError);
      s.writeBypass(5);
      expect(s.value).toBe(5);
    });
  });
});

describe('derived()', () => {
  it('reactive value via .value', () => {
    createRoot(() => {
      const a = signal(1);
      const d = derived(() => a.value * 2);
      expect(d.value).toBe(2);
      a.value = 5;
      expect(d.value).toBe(10);
    });
  });

  it('peek() is non-tracking', () => {
    createRoot(() => {
      const a = signal(1);
      const d = derived(() => a.value * 2);
      let runs = 0;
      renderEffect(() => { void d.peek(); runs++; });
      a.value = 99;
      expect(runs).toBe(1);
    });
  });

  it('writing throws', () => {
    createRoot(() => {
      const a = signal(1);
      const d = derived(() => a.value);
      expect(() => { (d as { value: number }).value = 5; }).toThrow(TypeError);
    });
  });

  it('equals dedup blocks downstream notification', () => {
    createRoot(() => {
      const a = signal({ id: 1 });
      const d = derived(() => ({ id: a.value.id }), {
        equals: (x, y) => x.id === y.id,
      });
      let runs = 0;
      renderEffect(() => { void d.value; runs++; });
      a.value = { id: 1 };
      expect(runs).toBe(1);  // structurally equal
      a.value = { id: 2 };
      expect(runs).toBe(2);
    });
  });

  it('subscribe fires on dependency change (immediate=true delivers initial)', () => {
    createRoot(() => {
      const a = signal(10);
      const d = derived(() => a.value + 1);
      const seen: number[] = [];
      d.subscribe(v => seen.push(v), { immediate: true });
      expect(seen).toEqual([11]);
      a.value = 20;
      expect(seen).toEqual([11, 21]);
    });
  });
});

describe('effect() returns disposer', () => {
  it('runs once on creation', () => {
    createRoot(() => {
      const fn = vi.fn();
      effect(fn);
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  it('re-runs on signal change (microtask-batched)', async () => {
    createRoot(() => {
      const a = signal(0);
      let last = -1;
      effect(() => { last = a.value; });
      a.value = 5;
      // user `effect` is async-batched (matches v1 contract)
      expect(last).toBe(0);
      // After microtask drains:
      return new Promise<void>((r) => queueMicrotask(() => {
        expect(last).toBe(5);
        r();
      }));
    });
  });

  it('multiple writes coalesce into ONE re-run', async () => {
    createRoot(() => {
      const a = signal(0);
      const b = signal(0);
      let runs = 0;
      effect(() => { void a.value; void b.value; runs++; });
      expect(runs).toBe(1);
      a.value = 1;
      b.value = 2;
      // both writes pending — effect not re-run yet
      expect(runs).toBe(1);
      return new Promise<void>((r) => queueMicrotask(() => {
        expect(runs).toBe(2);  // batched to single re-run
        r();
      }));
    });
  });

  it('flushSync drains the async queue immediately', () => {
    createRoot(() => {
      const a = signal(0);
      let last = -1;
      effect(() => { last = a.value; });
      flushSync(() => { a.value = 5; });
      expect(last).toBe(5);
    });
  });

  it('disposer stops re-runs', async () => {
    createRoot(() => {
      const a = signal(0);
      let last = -1;
      const off = effect(() => { last = a.value; });
      flushSync(() => { a.value = 5; });
      expect(last).toBe(5);
      off();
      a.value = 10;
      return new Promise<void>((r) => queueMicrotask(() => {
        expect(last).toBe(5);  // didn't re-run
        r();
      }));
    });
  });

  it('parent dispose auto-disposes the effect', async () => {
    const a = signal(0);
    const fn = vi.fn();
    const dispose = createRoot((d) => {
      effect(() => { void a.value; fn(); });
      return d;
    });
    expect(fn).toHaveBeenCalledTimes(1);
    flushSync(() => { a.value = 1; });
    expect(fn).toHaveBeenCalledTimes(2);
    dispose();
    a.value = 2;
    await Promise.resolve();
    expect(fn).toHaveBeenCalledTimes(2);  // didn't re-run after parent dispose
  });

  it('owned: false detaches from parent — only manual dispose stops it', () => {
    const a = signal(0);
    const fn = vi.fn();
    let off: (() => void) | undefined;
    const dispose = createRoot((d) => {
      off = effect(() => { void a.value; fn(); }, { owned: false });
      return d;
    });
    flushSync(() => { a.value = 1; });
    expect(fn).toHaveBeenCalledTimes(2);
    dispose();
    flushSync(() => { a.value = 2; });
    expect(fn).toHaveBeenCalledTimes(3);
    off!();
    a.value = 3;
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe('renderEffect()', () => {
  it('runs sync on creation and on writes', () => {
    createRoot(() => {
      const a = signal('hi');
      let last = '';
      renderEffect(() => { last = a.value; });
      expect(last).toBe('hi');
      a.value = 'bye';
      expect(last).toBe('bye');
    });
  });
});

describe('batch() with renderEffect (sync observer)', () => {
  it('multiple writes coalesce — observer runs once per batch', () => {
    createRoot(() => {
      const a = signal(0);
      const b = signal(0);
      let runs = 0;
      renderEffect(() => { void a.value; void b.value; runs++; });
      runs = 0;
      batch(() => { a.value = 1; b.value = 2; });
      expect(runs).toBe(1);
    });
  });
});

describe('flushSync()', () => {
  it('drains pending work synchronously', () => {
    createRoot(() => {
      const a = signal(0);
      let last = -1;
      effect(() => { last = a.value; });
      flushSync(() => { a.value = 5; });
      expect(last).toBe(5);
    });
  });
});

describe('untrack()', () => {
  it('reads inside untrack do not subscribe', () => {
    createRoot(() => {
      const a = signal(1);
      const b = signal(100);
      let runs = 0;
      let last: [number, number] = [-1, -1];
      effect(() => {
        runs++;
        last = [a.value, untrack(() => b.value)];
      });
      expect(runs).toBe(1);
      expect(last).toEqual([1, 100]);
      flushSync(() => { a.value = 2; });
      expect(runs).toBe(2);
      expect(last).toEqual([2, 100]);
      flushSync(() => { b.value = 999; });
      expect(runs).toBe(2);  // didn't re-run
    });
  });

  it('returns the value of fn', () => {
    expect(untrack(() => 42)).toBe(42);
  });
});

describe('catchError() facade', () => {
  it('catches sync throw', () => {
    createRoot(() => {
      const handler = vi.fn();
      catchError(() => { throw new Error('x'); }, handler);
      expect(handler).toHaveBeenCalledOnce();
    });
  });

  it('catches throw in re-run of a child effect', () => {
    createRoot(() => {
      const a = signal(0);
      const handler = vi.fn();
      catchError(() => {
        effect(() => {
          if (a.value === 1) throw new Error('bad');
        });
      }, handler);
      flushSync(() => { a.value = 1; });
      expect(handler).toHaveBeenCalledOnce();
    });
  });
});
