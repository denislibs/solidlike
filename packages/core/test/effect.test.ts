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
});
