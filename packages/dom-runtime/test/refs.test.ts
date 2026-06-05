import { describe, it, expect, vi } from 'vitest';
import { _$ref } from '../src/refs.js';
import { signal } from '@flint/core';

describe('_$ref', () => {
  it('calls a function ref with the element', () => {
    const el = document.createElement('input');
    const ref = vi.fn();
    _$ref(el, ref);
    expect(ref).toHaveBeenCalledTimes(1);
    expect(ref).toHaveBeenCalledWith(el);
  });

  it('writes to an object ref ({ current })', () => {
    const el = document.createElement('input');
    const ref: { current: Element | null } = { current: null };
    _$ref(el, ref);
    expect(ref.current).toBe(el);
  });

  it('writes to a signal ref via .value', () => {
    const el = document.createElement('input');
    const sig = signal<Element | null>(null);
    _$ref(el, sig);
    expect(sig.value).toBe(el);
  });

  it('is a no-op for null/undefined refs', () => {
    const el = document.createElement('input');
    expect(() => _$ref(el, null)).not.toThrow();
    expect(() => _$ref(el, undefined)).not.toThrow();
  });
});
