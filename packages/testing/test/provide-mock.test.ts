import { describe, it, expect, afterEach } from 'vitest';
import { inject, InjectionToken } from '@flint/core';
import { provideMock, resetMocks } from '../src/provide-mock.js';

const TOKEN = new InjectionToken<{ greet(): string }>('GREETER');

afterEach(() => resetMocks());

describe('provideMock + resetMocks', () => {
  it('binds a mock to a DI token visible from inject()', () => {
    provideMock(TOKEN, { greet: () => 'mocked' });
    expect(inject(TOKEN).greet()).toBe('mocked');
  });

  it('resetMocks removes all provided tokens', () => {
    provideMock(TOKEN, { greet: () => 'first' });
    expect(inject(TOKEN).greet()).toBe('first');
    resetMocks();
    expect(() => inject(TOKEN)).toThrow(/no provider/i);
  });

  it('replacing a mock between tests works without leakage', () => {
    provideMock(TOKEN, { greet: () => 'A' });
    expect(inject(TOKEN).greet()).toBe('A');
    resetMocks();
    provideMock(TOKEN, { greet: () => 'B' });
    expect(inject(TOKEN).greet()).toBe('B');
  });
});
