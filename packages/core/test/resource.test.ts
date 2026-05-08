import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { resource } from '../src/resource.js';
import { Injector, setCurrentInjector, getCurrentInjector } from '../src/injector.js';

const tick = () => Promise.resolve();
// Effects batch via queueMicrotask AND fetcher chains add their own .then steps.
// `settle` drains enough microtasks for both layers to fire deterministically.
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await tick(); };

describe('resource', () => {
  it('starts loading immediately and data is initialValue', async () => {
    const r = resource(() => Promise.resolve('hello'), { initialValue: 'pending' });
    expect(r.loading.peek()).toBe(true);
    expect(r.data.peek()).toBe('pending');
    expect(r.error.peek()).toBeNull();

    await settle();
    expect(r.loading.peek()).toBe(false);
    expect(r.data.peek()).toBe('hello');
  });

  it('stores error and clears loading on rejection', async () => {
    const r = resource<number>(() => Promise.reject(new Error('boom')));
    await settle();
    expect(r.error.peek()).toBeInstanceOf(Error);
    expect((r.error.peek() as Error).message).toBe('boom');
    expect(r.loading.peek()).toBe(false);
    expect(r.data.peek()).toBeUndefined();
  });

  it('refetch re-runs the fetcher', async () => {
    let n = 0;
    const r = resource(() => Promise.resolve(++n));
    await settle();
    expect(r.data.peek()).toBe(1);

    r.refetch();
    await settle();
    expect(r.data.peek()).toBe(2);
  });

  it('refetches automatically when a tracked signal changes', async () => {
    const id = signal(1);
    let calls = 0;
    const r = resource(() => {
      calls++;
      const v = id.value; // tracked
      return Promise.resolve(`item-${v}`);
    });
    await settle();
    expect(r.data.peek()).toBe('item-1');
    expect(calls).toBe(1);

    id.value = 2;
    await settle();
    expect(r.data.peek()).toBe('item-2');
    expect(calls).toBe(2);
  });

  it('ignores stale results when a newer fetch starts before the old one resolves', async () => {
    let resolveFirst!: (v: string) => void;
    const slow = new Promise<string>((res) => { resolveFirst = res; });
    const fast = Promise.resolve('fast');

    const id = signal('a');
    const r = resource(() => id.value === 'a' ? slow : fast);

    // Bump id so fetch #2 starts before #1 resolves.
    id.value = 'b';
    await settle();
    expect(r.data.peek()).toBe('fast');

    // Now resolve the first (stale) fetch — must NOT overwrite.
    resolveFirst('stale');
    await settle();
    expect(r.data.peek()).toBe('fast');
  });

  it('passes AbortSignal to fetcher and aborts on refetch', async () => {
    const id = signal(1);
    const seen: AbortSignal[] = [];
    const r = resource((s) => {
      seen.push(s);
      void id.value;
      return Promise.resolve(seen.length);
    });
    await settle();
    expect(seen.length).toBe(1);
    expect(seen[0]!.aborted).toBe(false);

    id.value = 2;
    await settle();
    expect(seen.length).toBe(2);
    // The first fetch's signal must now be aborted (the second is still live).
    expect(seen[0]!.aborted).toBe(true);
    expect(seen[1]!.aborted).toBe(false);
    r.dispose();
    expect(seen[1]!.aborted).toBe(true);
  });

  it('auto-disposes when its surrounding non-root injector is disposed', async () => {
    const inj = new Injector(null, new Map());
    const prev = setCurrentInjector(inj);
    let resolveFn!: (v: number) => void;
    let r: ReturnType<typeof resource<number>>;
    try {
      r = resource(() => new Promise<number>((res) => { resolveFn = res; }));
    } finally {
      setCurrentInjector(prev);
    }
    expect(r.loading.peek()).toBe(true);

    inj.dispose();

    // Resolution after dispose must be ignored.
    resolveFn(42);
    await settle();
    expect(r.data.peek()).toBeUndefined();
  });

  it('does NOT auto-register on the root injector', async () => {
    // Root is the default current injector — calling resource here should not
    // attach to it (otherwise we'd accumulate entries forever).
    expect(getCurrentInjector()).not.toBeNull();
    const r = resource(() => Promise.resolve(1));
    await settle();
    expect(r.data.peek()).toBe(1);
    // No assertion on root state — just that we got here without leaking.
    r.dispose();
  });

  it('dispose stops further reactive refetches and ignores in-flight results', async () => {
    const id = signal(1);
    let resolveFn!: (v: number) => void;
    const r = resource(() => {
      void id.value;
      return new Promise<number>((res) => { resolveFn = res; });
    });
    r.dispose();

    // After dispose: changing id should not trigger another fetch.
    id.value = 2;
    await settle();
    // The pending first promise resolves; should be ignored.
    resolveFn(99);
    await settle();
    expect(r.data.peek()).toBeUndefined();
    expect(r.loading.peek()).toBe(true); // never flipped because result ignored
  });
});
