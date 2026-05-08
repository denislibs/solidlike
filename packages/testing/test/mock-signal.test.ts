import { describe, it, expect } from 'vitest';
import { effect } from '@flint/core';
import { mockSignal } from '../src/mock-signal.js';

describe('mockSignal', () => {
  it('stays fully reactive — derived/effect react to changes', async () => {
    const m = mockSignal(0);
    let seen = -1;
    effect(() => { seen = m.value; }, { owned: false });
    expect(seen).toBe(0); // first run is synchronous
    m.value = 5;
    await Promise.resolve(); // effect rerun batched in a microtask
    expect(seen).toBe(5);
  });

  it('counts .value writes (including no-op writes)', () => {
    const m = mockSignal('a');
    expect(m.writeCount).toBe(0);
    m.value = 'b';
    m.value = 'c';
    m.value = 'c'; // no-op write — but the setter was still invoked
    expect(m.writeCount).toBe(3);
  });

  it('counts .subscribe() calls', () => {
    const m = mockSignal(0);
    const off1 = m.subscribe(() => {});
    const off2 = m.subscribe(() => {});
    expect(m.subscribeCount).toBe(2);
    off1(); off2();
  });

  it('resetCounts clears both counters', () => {
    const m = mockSignal(0);
    m.value = 1;
    m.subscribe(() => {});
    m.resetCounts();
    expect(m.writeCount).toBe(0);
    expect(m.subscribeCount).toBe(0);
  });
});
