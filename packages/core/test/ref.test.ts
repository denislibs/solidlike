import { describe, it, expect } from 'vitest';
import { ref } from '../src/ref.js';

describe('ref() factory', () => {
  it('returns an object with current: null', () => {
    const r = ref<HTMLDivElement>();
    expect(r).toEqual({ current: null });
  });

  it('current is mutable', () => {
    const r = ref<HTMLDivElement>();
    const el = document.createElement('div');
    r.current = el;
    expect(r.current).toBe(el);
  });
});
