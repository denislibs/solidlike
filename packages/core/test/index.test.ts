import { describe, it, expect } from 'vitest';
import * as flint from '../src/index.js';

describe('public API', () => {
  it('exports the documented surface', () => {
    // Signals
    expect(typeof flint.signal).toBe('function');
    expect(typeof flint.derived).toBe('function');
    expect(typeof flint.effect).toBe('function');
    expect(typeof flint.untrack).toBe('function');

    // Template / styles
    expect(typeof flint.html).toBe('function');
    expect(typeof flint.css).toBe('function');

    // Component decorator and base class
    expect(typeof flint.Component).toBe('function');
    expect(typeof flint.FlintElement).toBe('function');

    // Helpers from decorator
    expect(typeof flint.getComponentConfig).toBe('function');
    expect(typeof flint.getComponentSelector).toBe('function');

    // Input / output
    expect(typeof flint.input).toBe('function');
    expect(typeof flint.output).toBe('function');

    // DI
    expect(typeof flint.inject).toBe('function');
    expect(typeof flint.provideRoot).toBe('function');
    expect(typeof flint.InjectionToken).toBe('function');

    // Ref
    expect(typeof flint.ref).toBe('function');

    // context() is removed in favor of inject()
    expect((flint as Record<string, unknown>).context).toBeUndefined();

    // define() is removed
    expect((flint as Record<string, unknown>).define).toBeUndefined();
  });
});
