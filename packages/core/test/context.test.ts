import { describe, it, expect } from 'vitest';
import { context } from '../src/context.js';

describe('context() factory', () => {
  it('creates a token with name', () => {
    const t = context<string>('theme');
    expect(t._name).toBe('theme');
    expect(t._hasDefault).toBe(false);
  });

  it('records default value when provided', () => {
    const t = context<string>('theme', 'light');
    expect(t._hasDefault).toBe(true);
    expect(t._default).toBe('light');
  });

  it('two calls with same name produce different tokens', () => {
    const a = context<string>('theme');
    const b = context<string>('theme');
    expect(a).not.toBe(b);
  });
});
