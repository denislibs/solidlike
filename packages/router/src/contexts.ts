import { context } from '@flint/core';
import type { Route } from './types.js';
import type { Router } from './create-router.js';

export const RouterContext = context<Router>('flint-router');
export const RouteContext = context<Route>('flint-route');
export const OutletDepthContext = context<number>('flint-outlet-depth', 0);
