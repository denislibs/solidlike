import { describe, it, expect } from 'vitest';
import { signal } from '@flint/core';
import { derivedAsync } from '../src/derived-async.js';

const tick = () => Promise.resolve();
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

describe('derivedAsync', () => {
  it('initial loading is true and resolves to value', async () => {
    const r = derivedAsync(() => Promise.resolve('hello'));
    expect(r.loading.peek()).toBe(true);
    expect(r.value.peek()).toBeUndefined();
    await settle();
    expect(r.loading.peek()).toBe(false);
    expect(r.value.peek()).toBe('hello');
  });

  it('uses initial value before first resolve', async () => {
    const r = derivedAsync(() => Promise.resolve('next'), 'placeholder');
    expect(r.value.peek()).toBe('placeholder');
    await settle();
    expect(r.value.peek()).toBe('next');
  });

  it('refetches automatically when a tracked signal changes', async () => {
    const id = signal(1);
    const r = derivedAsync(() => Promise.resolve(`item-${id.value}`));
    await settle();
    expect(r.value.peek()).toBe('item-1');
    id.value = 2;
    await settle();
    expect(r.value.peek()).toBe('item-2');
  });

  it('drops stale results when a newer fetch starts before an older one resolves', async () => {
    let resolveSlow!: (s: string) => void;
    const slow = new Promise<string>((res) => { resolveSlow = res; });
    const fast = Promise.resolve('fast');
    const which = signal<'slow' | 'fast'>('slow');
    const r = derivedAsync(() => which.value === 'slow' ? slow : fast);
    which.value = 'fast';
    await settle();
    expect(r.value.peek()).toBe('fast');
    resolveSlow('stale');
    await settle();
    expect(r.value.peek()).toBe('fast');
  });

  it('rejection clears loading without throwing', async () => {
    const r = derivedAsync(() => Promise.reject(new Error('boom')));
    await settle();
    expect(r.loading.peek()).toBe(false);
    expect(r.value.peek()).toBeUndefined();
  });
});
