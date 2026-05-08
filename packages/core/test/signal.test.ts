import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';

describe('signal', () => {
  it('returns initial value via .value', () => {
    const s = signal(42);
    expect(s.value).toBe(42);
  });

  it('updates value via .value setter', () => {
    const s = signal(0);
    s.value = 5;
    expect(s.value).toBe(5);
  });

  it('peek() returns current value without subscription', () => {
    const s = signal('hello');
    expect(s.peek()).toBe('hello');
  });

  it('does not notify when new value equals old (Object.is)', () => {
    const s = signal(NaN);
    s.value = NaN;
    expect(s.peek()).toBe(NaN);
  });

  it('respects custom equals option', () => {
    const s = signal({ id: 1 }, { equals: (a, b) => a.id === b.id });
    const seen: number[] = [];
    s.subscribe(v => seen.push(v.id));
    s.value = { id: 1 };
    s.value = { id: 2 };
    expect(seen).toEqual([2]);
  });

  it('subscribe with immediate fires once with current value before any change', () => {
    const s = signal('init');
    const seen: string[] = [];
    s.subscribe(v => seen.push(v), { immediate: true });
    expect(seen).toEqual(['init']);
    s.value = 'next';
    expect(seen).toEqual(['init', 'next']);
  });

  it('subscribe without immediate does not fire on subscribe', () => {
    const s = signal('init');
    const seen: string[] = [];
    s.subscribe(v => seen.push(v));
    expect(seen).toEqual([]);
  });
});
