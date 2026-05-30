import { describe, it, expect } from 'vitest';
import { signal, effect } from '../src/signal.js';
import { store } from '../src/store.js';

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('store()', () => {
  it('throws on non-object input', () => {
    expect(() => store(42 as unknown as object)).toThrow();
    expect(() => store('s' as unknown as object)).toThrow();
    expect(() => store(null as unknown as object)).toThrow();
  });

  it('reads track and writes notify (primitive value)', async () => {
    const s = store({ count: 0 });
    let runs = 0;
    let seen = -1;
    effect(() => { runs++; seen = s.count; });
    expect(runs).toBe(1);
    expect(seen).toBe(0);

    s.count = 5;
    await flush();
    expect(runs).toBe(2);
    expect(seen).toBe(5);
  });

  it('no-op assignment (Object.is equal) does NOT re-trigger', async () => {
    const s = store({ count: 0 });
    let runs = 0;
    effect(() => { runs++; void s.count; });
    s.count = 0;
    await flush();
    expect(runs).toBe(1);
  });

  it('nested objects are deeply reactive', async () => {
    const s = store({ user: { name: 'Ada', age: 30 } });
    let seen = '';
    effect(() => { seen = s.user.name; });
    expect(seen).toBe('Ada');

    s.user.name = 'Grace';
    await flush();
    expect(seen).toBe('Grace');
  });

  it('preserves identity across reads (same proxy returned)', () => {
    const s = store({ inner: { x: 1 } });
    const a = s.inner;
    const b = s.inner;
    expect(a).toBe(b);
  });

  it('reading an unrelated field does NOT re-trigger', async () => {
    const s = store({ a: 1, b: 1 });
    let runs = 0;
    effect(() => { runs++; void s.a; });
    s.b = 2;
    await flush();
    expect(runs).toBe(1);
  });

  it('array mutation: push fires length-based subscribers', async () => {
    const s = store({ items: [] as number[] });
    let seenLen = -1;
    effect(() => { seenLen = s.items.length; });
    expect(seenLen).toBe(0);

    s.items.push(1);
    await flush();
    expect(seenLen).toBe(1);
    s.items.push(2, 3);
    await flush();
    expect(seenLen).toBe(3);
  });

  it('array mutation: iteration sees fresh contents after push', async () => {
    const s = store({ items: ['a'] as string[] });
    let snapshot: string[] = [];
    effect(() => { snapshot = [...s.items]; });
    expect(snapshot).toEqual(['a']);

    s.items.push('b');
    await flush();
    expect(snapshot).toEqual(['a', 'b']);
  });

  it('array mutation: splice removes and re-indexes', async () => {
    const s = store({ items: ['a', 'b', 'c', 'd'] });
    let len = -1;
    let last = '';
    effect(() => { len = s.items.length; last = s.items[s.items.length - 1] ?? ''; });
    s.items.splice(1, 1);   // remove 'b'
    await flush();
    expect(len).toBe(3);
    expect([...s.items]).toEqual(['a', 'c', 'd']);
  });

  it('replacing an entire nested object swaps reactivity scope', async () => {
    const s = store({ user: { name: 'Ada' } });
    let seen = '';
    effect(() => { seen = s.user.name; });
    s.user = { name: 'Grace' };
    await flush();
    expect(seen).toBe('Grace');
  });

  it('delete removes a key and notifies subscribers', async () => {
    const s = store<Record<string, number>>({ a: 1, b: 2 });
    let seen: number | undefined = undefined;
    effect(() => { seen = s.a; });
    expect(seen).toBe(1);
    delete s.a;
    await flush();
    expect(seen).toBeUndefined();
    expect('a' in s).toBe(false);
  });

  it('can be combined with derived/effect through normal signal flow', async () => {
    const s = store({ items: [1, 2, 3] });
    const externalDouble = signal(2);
    let sum = 0;
    effect(() => {
      sum = s.items.reduce((acc, x) => acc + x, 0) * externalDouble.value;
    });
    expect(sum).toBe(12);

    s.items.push(4);
    await flush();
    expect(sum).toBe(20);

    externalDouble.value = 3;
    await flush();
    expect(sum).toBe(30);
  });

  it('functions stored as values are bound to the raw target', () => {
    const s = store({
      x: 10,
      getX() { return (this as { x: number }).x; },
    });
    // The bound function reads from the raw target — no proxy trap recursion.
    expect(s.getX()).toBe(10);
  });

  it('Symbol-keyed access is not tracked (Symbol.iterator etc.)', () => {
    const s = store({ items: [1, 2, 3] });
    // Should not throw, should iterate correctly.
    expect([...s.items]).toEqual([1, 2, 3]);
  });

  it('`key in store` tracks presence', async () => {
    const s = store<Record<string, number>>({ a: 1 });
    let hasB = false;
    effect(() => { hasB = 'b' in s; });
    expect(hasB).toBe(false);
    s['b'] = 2;
    await flush();
    expect(hasB).toBe(true);
  });
});
