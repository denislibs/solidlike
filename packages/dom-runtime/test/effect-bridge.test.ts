import { describe, it, expect, vi } from 'vitest';
import { _$effect, _$untrack } from '../src/effect-bridge.js';
import { signal, untrack } from '@flint/core';

describe('_$effect', () => {
  it('runs synchronously on creation', () => {
    const fn = vi.fn();
    _$effect(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('threads the previous return as `current` on the next run', () => {
    const a = signal(0);
    const seen: Array<number | undefined> = [];
    _$effect((current) => {
      seen.push(current);
      return a.value + 1;
    });
    expect(seen).toEqual([undefined]);
    a.value = 5;
    // renderEffect flushes synchronously — no microtask needed.
    expect(seen).toEqual([undefined, 1]);
    a.value = 10;
    expect(seen).toEqual([undefined, 1, 6]);
  });

  it('threads an initial value into the first run', () => {
    const seen: Array<number | undefined> = [];
    _$effect((current) => {
      seen.push(current);
      return (current ?? 0) + 1;
    }, 100);
    expect(seen).toEqual([100]);
  });

  it('returns a disposer that stops further runs', () => {
    const a = signal(0);
    let runs = 0;
    const dispose = _$effect(() => { void a.value; runs++; });
    expect(runs).toBe(1);
    dispose();
    a.value = 1;
    expect(runs).toBe(1);
  });

  it('flushes DOM-relevant work synchronously (no microtask wait needed)', () => {
    const a = signal('hello');
    const el = document.createElement('span');
    _$effect(() => { el.textContent = a.value; });
    expect(el.textContent).toBe('hello');
    a.value = 'world';
    // The whole point of renderEffect: no `await Promise.resolve()` here.
    expect(el.textContent).toBe('world');
  });
});

describe('_$untrack', () => {
  it('re-exports core untrack', () => {
    expect(_$untrack).toBe(untrack);
  });
});
