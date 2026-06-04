import { describe, it, expect } from 'vitest';
import * as flint from '../src/index.js';

describe('@flint/core public API', () => {
  it('exports the documented surface', () => {
    // Signals
    expect(typeof flint.signal).toBe('function');
    expect(typeof flint.derived).toBe('function');
    expect(typeof flint.effect).toBe('function');
    expect(typeof flint.untrack).toBe('function');
    expect(typeof flint.catchError).toBe('function');

    // Template factory / styles
    expect(typeof flint.html).toBe('function');
    expect(typeof flint.css).toBe('function');

    // DI
    expect(typeof flint.inject).toBe('function');
    expect(typeof flint.provideRoot).toBe('function');
    expect(typeof flint.InjectionToken).toBe('function');
    expect(typeof flint.Injector).toBe('function');

    // Ref
    expect(typeof flint.ref).toBe('function');

    // Function-component model
    expect(typeof flint.render).toBe('function');
    expect(typeof flint.onMount).toBe('function');
    expect(typeof flint.onCleanup).toBe('function');

    // Control flow
    expect(typeof flint.Show).toBe('function');
    expect(typeof flint.For).toBe('function');
    expect(typeof flint.Index).toBe('function');
    expect(typeof flint.Switch).toBe('function');
    expect(typeof flint.Match).toBe('function');
    expect(typeof flint.Otherwise).toBe('function');
    expect(typeof flint.Dynamic).toBe('function');
    expect(typeof flint.ErrorBoundary).toBe('function');

    // Stores / resources
    expect(typeof flint.store).toBe('function');
    expect(typeof flint.resource).toBe('function');

    // CE-machinery moved to @flint/element — these should NOT be on core
    expect((flint as Record<string, unknown>).Component).toBeUndefined();
    expect((flint as Record<string, unknown>).FlintElement).toBeUndefined();
    expect((flint as Record<string, unknown>).bootstrap).toBeUndefined();
    expect((flint as Record<string, unknown>).input).toBeUndefined();
    expect((flint as Record<string, unknown>).output).toBeUndefined();
  });
});
