import type { Signal } from '@flint/core';
import type { Router as InternalRouter } from './create-router.js';
import type { Route, RouteLocation, NavigationGuard, AfterNavigationHook, NavigationResult } from './types.js';

export class RouterService {
  constructor(private readonly _router: InternalRouter) {}

  get route(): Signal<Route> {
    return this._router.route;
  }

  /** True while a navigation is in flight (lazy component load, async guard, etc.). */
  get isPending(): Signal<boolean> {
    return this._router.isPending;
  }

  push(to: string | RouteLocation): Promise<NavigationResult> {
    return this._router.push(to);
  }

  replace(to: string | RouteLocation): Promise<NavigationResult> {
    return this._router.replace(to);
  }

  resolve(to: string | RouteLocation): Route | null {
    return this._router.resolve(to);
  }

  beforeEach(guard: NavigationGuard): () => void {
    return this._router.beforeEach(guard);
  }

  afterEach(hook: AfterNavigationHook): () => void {
    return this._router.afterEach(hook);
  }

  back(): void { this._router.back(); }
  forward(): void { this._router.forward(); }
  go(delta: number): void { this._router.go(delta); }
}
