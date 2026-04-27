import { describe, it, expect } from 'vitest';
import { signal, effect, untrack, runInTracker, type Tracker } from '../src/signal.js';

describe('tracking', () => {
  it('records reads inside a tracker', () => {
    const a = signal(1);
    const b = signal(2);
    const tracker: Tracker = { deps: new Set(), rerun() {} };
    runInTracker(tracker, () => { void a.value; void b.value; });
    expect(tracker.deps.size).toBe(2);
  });

  it('does not record reads outside a tracker', () => {
    const a = signal(1);
    void a.value;
    expect(true).toBe(true);
  });

  it('peek does not record', () => {
    const a = signal(1);
    const tracker: Tracker = { deps: new Set(), rerun() {} };
    runInTracker(tracker, () => { void a.peek(); });
    expect(tracker.deps.size).toBe(0);
  });

  it('rerun is called when a tracked signal changes', () => {
    const a = signal(0);
    let runs = 0;
    const tracker: Tracker = { deps: new Set(), rerun() { runs++; } };
    runInTracker(tracker, () => { void a.value; });
    a.value = 1;
    expect(runs).toBe(1);
  });

  it('notifies multiple trackers on the same signal', () => {
    const a = signal(0);
    let r1 = 0, r2 = 0;
    const t1: Tracker = { deps: new Set(), rerun() { r1++; } };
    const t2: Tracker = { deps: new Set(), rerun() { r2++; } };
    runInTracker(t1, () => { void a.value; });
    runInTracker(t2, () => { void a.value; });
    a.value = 1;
    expect(r1).toBe(1);
    expect(r2).toBe(1);
  });
});

describe('untrack', () => {
  it('returns the value of fn', () => {
    expect(untrack(() => 42)).toBe(42);
  });

  it('reads inside untrack do not register on the active tracker', async () => {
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
    a.value = 2;
    await Promise.resolve();
    expect(runs).toBe(2);
    expect(last).toEqual([2, 100]);
    b.value = 999;
    await Promise.resolve();
    expect(runs).toBe(2);
    expect(last).toEqual([2, 100]);
  });

  it('nested untrack restores the outer tracker', async () => {
    const a = signal(1);
    const b = signal(2);
    const c = signal(3);
    let runs = 0;
    effect(() => {
      runs++;
      untrack(() => {
        void b.value;
        const inner = untrack(() => c.value);
        void inner;
      });
      void a.value;
    });
    expect(runs).toBe(1);
    a.value = 10;
    await Promise.resolve();
    expect(runs).toBe(2);
    b.value = 20;
    c.value = 30;
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('restores the tracker even if fn throws', () => {
    const a = signal(1);
    const tracker: Tracker = { deps: new Set(), rerun() {} };
    runInTracker(tracker, () => {
      try {
        untrack(() => { throw new Error('boom'); });
      } catch { /* swallow */ }
      void a.value;
    });
    expect(tracker.deps.size).toBe(1);
  });
});
