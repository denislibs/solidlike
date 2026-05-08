import { describe, it, expect } from 'vitest';
import { signal, effect } from '@flint/core';
import { flushEffects } from '../src/flush.js';

describe('flushEffects', () => {
  it('drains a chain of effect updates', async () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    effect(() => {
      runs++;
      // chain: read a, write b → another effect reacts
      const v = a.value;
      if (v > 0) b.value = v * 2;
    });
    let bDoubled = -1;
    effect(() => { bDoubled = b.value; });
    a.value = 5;
    await flushEffects();
    expect(runs).toBeGreaterThan(1);
    expect(bDoubled).toBe(10);
  });
});
