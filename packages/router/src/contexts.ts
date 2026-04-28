import { context } from '@flint/core';
import type { Route } from './types.js';

/** Router instance — methods (push, replace, beforeEach, afterEach, etc.). Re-typed in Task 4. */
export const RouterContext = context<unknown>('flint-router');

/** Reactive current Route signal. */
export const RouteContext = context<Route>('flint-route');

/** Internal: tracks `<router-outlet>` depth in nested layouts. */
export const OutletDepthContext = context<number>('flint-outlet-depth', 0);
