import { signal, provideRoot, type Signal } from '@flint/core';
import { RouterService } from './router-service.js';
import { matchRoute } from './match.js';
import { getCurrentLocation } from './history.js';
import { navigate, resolveLocation } from './navigation.js';
import { applyScroll } from './scroll.js';
import type {
  Route, RouteRecord, RouteLocation, NavigationResult,
  NavigationGuard, AfterNavigationHook, ScrollBehavior, ScrollPosition
} from './types.js';

export interface RouterOptions {
  scrollBehavior?: ScrollBehavior;
  viewTransitions?: boolean;
}

export class Router {
  readonly route: Signal<Route>;
  /** True while one or more navigations are in flight (lazy load, async guard, etc.). */
  readonly isPending: Signal<boolean>;
  readonly routes: RouteRecord[];
  readonly options: RouterOptions;
  readonly _beforeEachHooks: NavigationGuard[] = [];
  readonly _afterEachHooks: AfterNavigationHook[] = [];
  /** True until the first explicit push/replace call or the initial microtask fires. */
  _initialNavPending = true;
  private _pendingCount = 0;

  _pendingStart(): void {
    this._pendingCount++;
    if (this._pendingCount === 1) (this.isPending as Signal<boolean>).value = true;
  }
  _pendingEnd(): void {
    this._pendingCount--;
    if (this._pendingCount === 0) (this.isPending as Signal<boolean>).value = false;
  }

  constructor(routes: RouteRecord[], options: RouterOptions = {}) {
    this.routes = routes;
    this.options = options;
    this.route = signal<Route>(this._buildInitial());
    this.isPending = signal(false);
    // Kick off the initial navigation so lazy components are resolved.
    // Use queueMicrotask so the caller can finish setup (e.g. App.setRouter)
    // before the outlet effect runs and tries to render.
    // Skipped if an explicit push/replace was already called (e.g. in tests).
    queueMicrotask(() => {
      if (!this._initialNavPending) return;
      this._initialNavPending = false;
      void navigate(this, getCurrentLocation().fullPath, 'replace');
    });
    // popstate listener
    window.addEventListener('popstate', (e) => {
      const stateScroll = (e.state as { scroll?: ScrollPosition })?.scroll ?? null;
      const next = resolveLocation(
        this.routes,
        window.location.pathname + window.location.search + window.location.hash
      );
      if (next) {
        const from = this.route.peek();
        this.route.value = next;
        applyScroll(next, from, stateScroll, this.options.scrollBehavior);
      }
    });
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

  resolve(to: string | RouteLocation): Route | null {
    return resolveLocation(this.routes, to);
  }

  push(to: string | RouteLocation): Promise<NavigationResult> {
    this._initialNavPending = false;
    return navigate(this, to, 'push');
  }

  replace(to: string | RouteLocation): Promise<NavigationResult> {
    this._initialNavPending = false;
    return navigate(this, to, 'replace');
  }

  back(): void { history.back(); }
  forward(): void { history.forward(); }
  go(delta: number): void { history.go(delta); }
}

export function createRouter(routes: RouteRecord[], options?: RouterOptions): RouterService {
  const router = new Router(routes, options);
  const service = new RouterService(router);
  provideRoot(RouterService, service);
  return service;
}
