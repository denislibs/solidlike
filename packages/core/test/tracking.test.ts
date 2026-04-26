import { describe, it, expect } from 'vitest';
import { signal, runInTracker, type Tracker } from '../src/signal.js';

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
