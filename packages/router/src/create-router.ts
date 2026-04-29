import { signal, type Signal } from '@flint/core';
import { matchRoute } from './match.js';
import { getCurrentLocation } from './history.js';
import type {
  Route, RouteRecord, RouteLocation, NavigationResult,
  NavigationGuard, AfterNavigationHook, ScrollBehavior
} from './types.js';

export interface RouterOptions {
  scrollBehavior?: ScrollBehavior;
  viewTransitions?: boolean;
}

export class Router {
  readonly route: Signal<Route>;
  readonly routes: RouteRecord[];
  readonly options: RouterOptions;
  readonly _beforeEachHooks: NavigationGuard[] = [];
  readonly _afterEachHooks: AfterNavigationHook[] = [];

  constructor(routes: RouteRecord[], options: RouterOptions = {}) {
    this.routes = routes;
    this.options = options;
    this.route = signal<Route>(this._buildInitial());
  }

  private _buildInitial(): Route {
    const loc = getCurrentLocation();
    const m = matchRoute(this.routes, loc.path);
    const name = m?.matched.at(-1)?.name;
    return {
      path: loc.path,
      fullPath: loc.fullPath,
      params: m?.params ?? {},
      query: loc.query,
      hash: loc.hash,
      matched: m?.matched ?? [],
      ...(name ? { name } : {})
    } as Route;
  }

  beforeEach(guard: NavigationGuard): () => void {
    this._beforeEachHooks.push(guard);
    return () => {
      const idx = this._beforeEachHooks.indexOf(guard);
      if (idx >= 0) this._beforeEachHooks.splice(idx, 1);
    };
  }

  afterEach(hook: AfterNavigationHook): () => void {
    this._afterEachHooks.push(hook);
    return () => {
      const idx = this._afterEachHooks.indexOf(hook);
      if (idx >= 0) this._afterEachHooks.splice(idx, 1);
    };
  }

  resolve(_to: string | RouteLocation): Route | null {
    return null; // Implemented in Task 5
  }

  push(_to: string | RouteLocation): Promise<NavigationResult> {
    return Promise.resolve('success'); // Implemented in Task 5
  }

  replace(_to: string | RouteLocation): Promise<NavigationResult> {
    return Promise.resolve('success'); // Implemented in Task 5
  }

  back(): void { history.back(); }
  forward(): void { history.forward(); }
  go(delta: number): void { history.go(delta); }
}

export function createRouter(routes: RouteRecord[], options?: RouterOptions): Router {
  return new Router(routes, options);
}
