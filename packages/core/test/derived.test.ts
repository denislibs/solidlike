import { describe, it, expect, vi } from 'vitest';
import { signal, derived, effect } from '../src/signal.js';

describe('derived', () => {
  it('computes from signal dependencies', () => {
    const a = signal(2);
    const b = signal(3);
    const sum = derived(() => a.value + b.value);
    expect(sum.value).toBe(5);
  });

  it('updates when a dependency changes', () => {
    const a = signal(1);
    const doubled = derived(() => a.value * 2);
    expect(doubled.value).toBe(2);
    a.value = 5;
    expect(doubled.value).toBe(10);
  });

  it('is lazy — fn does not run until first read', () => {
    const fn = vi.fn(() => 1);
    derived(fn);
    expect(fn).not.toHaveBeenCalled();
  });

  it('caches result while deps unchanged', () => {
    const fn = vi.fn(() => 1);
    const a = signal(0);
    const d = derived(() => { void a.value; return fn(); });
    void d.value; void d.value; void d.value;
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('recomputes after dep change', () => {
    const fn = vi.fn(() => 1);
    const a = signal(0);
    const d = derived(() => { void a.value; return fn(); });
    void d.value;
    a.value = 1;
    void d.value;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws on attempt to write .value', () => {
    const d = derived(() => 1);
    expect(() => { (d as unknown as { value: number }).value = 2; }).toThrow();
  });

  it('chains: derived can depend on derived', () => {
    const a = signal(2);
    const b = derived(() => a.value * 2);
    const c = derived(() => b.value + 1);
    expect(c.value).toBe(5);
    a.value = 3;
    expect(c.value).toBe(7);
  });

  it('notifies subscribers when dependency changes', () => {
    const a = signal(1);
    const d = derived(() => a.value * 2);
    void d.value; // access value to establish dependency
    const cb = vi.fn();
    d.subscribe(cb);
    a.value = 5;
    expect(cb).toHaveBeenCalledWith(10);
  });

  it('subscribe with immediate fires synchronously with current cached value', () => {
    const a = signal(2);
    const d = derived(() => a.value * 10);
    const seen: number[] = [];
    d.subscribe(v => seen.push(v), { immediate: true });
    expect(seen).toEqual([20]);
    a.value = 3;
    expect(seen).toEqual([20, 30]);
  });

  it('throws on self-referential derived', () => {
    // we'll declare a holder so we can reference it inside fn
    let holder: { value: unknown } | undefined;
    const d = derived(() => (holder!.value));
    holder = d as unknown as { value: unknown };
    expect(() => d.value).toThrow(/cycle|self-reference/i);
  });
});

describe('derived — custom equality', () => {
  it('skips propagation when the new value is equal-by-user-rule', async () => {
    const source = signal({ items: [1, 2, 3] });
    const shallowArrayEq = <T>(a: T[], b: T[]) =>
      a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
    const items = derived(() => [...source.value.items], { equals: shallowArrayEq });
    let runs = 0;
    effect(() => { runs++; void items.value; });
    expect(runs).toBe(1);
    // New reference, structurally equal — derived should suppress.
    source.value = { items: [1, 2, 3] };
    await Promise.resolve();
    expect(runs).toBe(1);
    // Actually different — propagate.
    source.value = { items: [1, 2, 4] };
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('first read always populates the cache (equals not consulted)', () => {
    const source = signal(0);
    const d = derived(() => source.value, { equals: () => true });
    expect(d.value).toBe(0);
  });

  it('without equals, every dep change re-runs subscribers (default behaviour)', async () => {
    const source = signal({ items: [1, 2, 3] });
    const items = derived(() => [...source.value.items]);   // no equals
    let runs = 0;
    effect(() => { runs++; void items.value; });
    source.value = { items: [1, 2, 3] };
    await Promise.resolve();
    expect(runs).toBe(2);
  });
});
