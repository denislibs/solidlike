import { describe, it, expect } from 'vitest';
import { signal, effect, Injector, getRootInjector, setCurrentInjector } from '../src/index.js';

describe('topological effect scheduler', () => {
  it('runs parent-scope effects before child-scope effects in same wave', async () => {
    const order: string[] = [];
    const trigger = signal(0);

    // Set up a deliberate injector chain — parent (depth=1) and child (depth=2).
    const root = getRootInjector();
    const parentInj = new Injector(root, new Map());
    const childInj = new Injector(parentInj, new Map());

    const prev1 = setCurrentInjector(childInj);
    let initial = true;
    effect(() => {
      void trigger.value;
      if (initial) return;
      order.push('child');
    });
    setCurrentInjector(prev1);

    const prev2 = setCurrentInjector(parentInj);
    initial = true;
    effect(() => {
      void trigger.value;
      if (initial) return;
      order.push('parent');
    });
    setCurrentInjector(prev2);

    // Both effects' first runs have completed; reset the latch.
    initial = false;

    // Trigger both effects in the same wave.
    trigger.value = 1;
    await new Promise(r => queueMicrotask(r));

    // Topological order: parent (depth 1) before child (depth 2).
    expect(order).toEqual(['parent', 'child']);
  });

  it('preserves FIFO between effects of equal depth', async () => {
    const order: string[] = [];
    const trigger = signal(0);

    // Both effects share the root injector (depth 0) — Array.prototype.sort
    // is stable since 2019 so equal-depth keys keep insertion order.
    let initial = true;
    effect(() => { void trigger.value; if (!initial) order.push('A'); });
    effect(() => { void trigger.value; if (!initial) order.push('B'); });
    effect(() => { void trigger.value; if (!initial) order.push('C'); });
    initial = false;

    trigger.value = 1;
    await new Promise(r => queueMicrotask(r));
    expect(order).toEqual(['A', 'B', 'C']);
  });

  it('runs cascading writes in topo order across waves', async () => {
    const order: string[] = [];
    const src = signal(0);
    const mid = signal(0);

    const root = getRootInjector();
    const parentInj = new Injector(root, new Map());
    const childInj = new Injector(parentInj, new Map());

    // Child effect mirrors `src` into `mid` (creates a cascade).
    const prevC = setCurrentInjector(childInj);
    let firstC = true;
    effect(() => {
      const v = src.value;
      if (firstC) { firstC = false; return; }
      mid.value = v * 10;
    });
    setCurrentInjector(prevC);

    // Parent effect observes the cascaded value.
    const prevP = setCurrentInjector(parentInj);
    let firstP = true;
    effect(() => {
      const v = mid.value;
      if (firstP) { firstP = false; return; }
      order.push('parent saw ' + v);
    });
    setCurrentInjector(prevP);

    src.value = 5;
    await new Promise(r => queueMicrotask(r));
    await new Promise(r => queueMicrotask(r));

    // Wave 1: child runs (writes mid = 50). Wave 2: parent's mid-observer
    // runs and sees 50. The cascade-flush loop in flushEffects handles
    // this without an extra microtask, but two awaits flush any further
    // queued microtasks just to be safe.
    expect(order).toEqual(['parent saw 50']);
  });
});
