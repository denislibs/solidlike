import { describe, it, expect } from 'vitest';
import * as flint from '../src/index.js';

describe('public API', () => {
  it('exports the documented surface', () => {
    expect(typeof flint.signal).toBe('function');
    expect(typeof flint.derived).toBe('function');
    expect(typeof flint.effect).toBe('function');
    expect(typeof flint.html).toBe('function');
    expect(typeof flint.css).toBe('function');
    expect(typeof flint.define).toBe('function');
    expect(typeof flint.Component).toBe('function');
  });
});
