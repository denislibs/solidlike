import { describe, it, expect, beforeEach } from 'vitest';
import { signal } from '@flint/core';
import { persisted } from '../src/persisted.js';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('persisted', () => {
  it('writes value to localStorage on subscribe-time and on every change', () => {
    const s = persisted(signal(0), { key: 'count' });
    // First write happens when caller mutates.
    s.value = 5;
    expect(localStorage.getItem('count')).toBe('5');
    s.value = 7;
    expect(localStorage.getItem('count')).toBe('7');
  });

  it('hydrates from existing storage value with matching version', () => {
    localStorage.setItem('count', '42');
    localStorage.setItem('count__v', '1');
    const s = persisted(signal(0), { key: 'count', version: 1 });
    expect(s.peek()).toBe(42);
  });

  it('drops stored value when version mismatches', () => {
    localStorage.setItem('count', '999');
    localStorage.setItem('count__v', '0');
    const s = persisted(signal(7), { key: 'count', version: 1 });
    // Version mismatch → keeps fresh signal value, removes stale entry.
    expect(s.peek()).toBe(7);
    expect(localStorage.getItem('count')).toBeNull();
  });

  it('uses sessionStorage when storage: "session"', () => {
    const s = persisted(signal('x'), { key: 'k', storage: 'session' });
    s.value = 'y';
    expect(sessionStorage.getItem('k')).toBe('"y"');
    expect(localStorage.getItem('k')).toBeNull();
  });

  it('uses custom serialize/deserialize when provided', () => {
    type Date = { iso: string };
    const sig = persisted<Date>(signal({ iso: '2026-01-01' }), {
      key: 'd',
      serialize: (v) => v.iso,
      deserialize: (s) => ({ iso: s }),
    });
    sig.value = { iso: '2026-12-31' };
    expect(localStorage.getItem('d')).toBe('2026-12-31');
  });

  it('survives a corrupt stored value by ignoring it', () => {
    localStorage.setItem('count', '{not valid json');
    const s = persisted(signal(7), { key: 'count' });
    expect(s.peek()).toBe(7); // fell back to signal default
  });
});
