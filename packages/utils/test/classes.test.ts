import { describe, it, expect } from 'vitest';
import { cn } from '../src/classes.js';

describe('cn', () => {
  it('joins string arguments', () => {
    expect(cn('a', 'b', 'c')).toBe('a b c');
  });

  it('skips falsy values', () => {
    expect(cn('a', false, null, undefined, '', 0, 'b')).toBe('a b');
  });

  it('honours && short-circuits', () => {
    const active = true;
    const disabled = false;
    expect(cn('btn', active && 'is-active', disabled && 'is-disabled')).toBe('btn is-active');
  });

  it('flattens arrays recursively', () => {
    expect(cn(['a', ['b', ['c', false, ['d']]], 'e'])).toBe('a b c d e');
  });

  it('reads truthy keys from objects', () => {
    expect(cn({ a: true, b: false, c: 1, d: 0, e: 'yes' })).toBe('a c e');
  });

  it('mixes types in a single call', () => {
    expect(cn('btn', { primary: true, large: false }, ['icon', null], 'rounded'))
      .toBe('btn primary icon rounded');
  });

  it('returns empty string for no truthy input', () => {
    expect(cn()).toBe('');
    expect(cn(null, undefined, false, '')).toBe('');
    expect(cn({}, [])).toBe('');
  });

  it('preserves number values when truthy', () => {
    expect(cn(1, 2, 3)).toBe('1 2 3');
    expect(cn(0)).toBe('');
  });

  it('does not deduplicate (caller decides)', () => {
    expect(cn('a', 'a', 'b')).toBe('a a b');
  });

  it('object values respect arbitrary truthiness', () => {
    expect(cn({ a: 'something', b: 0, c: [], d: null })).toBe('a c');
  });
});
