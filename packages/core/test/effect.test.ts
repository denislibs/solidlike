import { describe, it, expect, vi } from 'vitest';
import { signal, effect } from '../src/signal.js';

describe('effect', () => {
  it('runs immediately on creation', () => {
    const fn = vi.fn();
    effect(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('re-runs when a tracked signal changes (after microtask)', async () => {
    const a = signal(0);
    let last = -1;
    effect(() => { last = a.value; });
    a.value = 5;
    await Promise.resolve();
    expect(last).toBe(5);
  });

  it('batches multiple writes in one microtask', async () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    effect(() => { void a.value; void b.value; runs++; });
    expect(runs).toBe(1);
    a.value = 1;
    b.value = 2;
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('returns disposer that stops re-runs', async () => {
    const a = signal(0);
    let runs = 0;
    const dispose = effect(() => { void a.value; runs++; });
    dispose();
    a.value = 1;
    await Promise.resolve();
    expect(runs).toBe(1);
  });

  it('re-collects deps each run', async () => {
    const flag = signal(true);
    const a = signal(1);
    const b = signal(100);
    let last = 0;
    effect(() => { last = flag.value ? a.value : b.value; });
    expect(last).toBe(1);
    flag.value = false;
    await Promise.resolve();
    expect(last).toBe(100);
    a.value = 999;
    await Promise.resolve();
    expect(last).toBe(100);
  });
});

describe('cycle detection', () => {
  it('throws on direct self-write inside effect', () => {
    const a = signal(0);
    expect(() => effect(() => { a.value = a.value + 1; })).toThrow(/cycle/i);
  });

  it('catches mutual effect cycles (A writes to B, B writes to A) via MAX_RERUNS', async () => {
    // Without cross-wave rerunCount retention, mutual cycles bounce forever
    // — each effect's counter would reset before reaching MAX_RERUNS.
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let allLogs = '';
    let logCount = 0;
    try {
      effect(() => { runs++; if (a.value < 100000) b.value = a.value + 1; });
      effect(() => { runs++; if (b.value < 100000) a.value = b.value + 1; });
      a.value = 1;
      for (let i = 0; i < 500; i++) await Promise.resolve();
      // Read mock state BEFORE mockRestore — restore clears `mock.calls`.
      logCount = errSpy.mock.calls.length;
      allLogs = errSpy.mock.calls.flat().map(String).join('|');
    } finally {
      errSpy.mockRestore();
    }
    // Without the fix, `runs` would explode into the millions. MAX_RERUNS
    // = 100, so total runs stay bounded close to that.
    expect(runs).toBeLessThan(1000);
    expect(logCount).toBeGreaterThan(0);
    expect(allLogs).toMatch(/cycle|re-run limit/i);
  });

  it('disposes the effect when its initial run throws (no leaked trackers)', () => {
    const a = signal(0);
    expect(() => effect(() => { void a.value; throw new Error('boom'); })).toThrow(/boom/);
    // After the throw, writing to `a` must NOT throw again — if trackers
    // had leaked, the orphaned effect's rerun would re-throw on every
    // change to `a`.
    expect(() => { a.value = 1; }).not.toThrow();
  });
});
