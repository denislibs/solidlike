import { provideRoot, getRootInjector } from '@flint/core';
import type { ServiceToken } from '@flint/core';

const provided = new Set<unknown>();

/**
 * Bind a mock instance to a DI token at the root injector for the current test.
 * Use `resetMocks()` (typically in `afterEach`) to undo all mocks registered
 * via this function.
 *
 * @example
 * ```ts
 * import { afterEach } from 'vitest';
 * afterEach(() => resetMocks());
 *
 * provideMock(AuthService, { isAuthenticated: signal(true) } as any);
 * ```
 */
export function provideMock<T>(token: ServiceToken<T>, instance: T): void {
  provideRoot(token, instance);
  provided.add(token);
}

/** Remove all mocks registered through `provideMock` since the last reset. */
export function resetMocks(): void {
  const root = getRootInjector() as unknown as {
    providers: Map<unknown, unknown>;
    cache: Map<unknown, unknown>;
  };
  for (const token of provided) {
    root.providers.delete(token);
    root.cache.delete(token);
  }
  provided.clear();
}
