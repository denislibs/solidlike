import type { FlintElement } from '@flint/element';

/** Either a component class or a lazy factory returning one. */
export type ComponentClass = new (...args: any[]) => FlintElement;

export interface Route {
  /** pathname e.g. '/posts/123' */
  path: string;
  /** path + query + hash (full URL portion after origin) */
  fullPath: string;
  /** matched route name, if any */
  name?: string;
  /** dynamic param values: `:id` → params.id */
  params: Readonly<Record<string, string>>;
  /** query string parsed: `?from=home` → query.from === 'home' */
  query: Readonly<Record<string, string>>;
  /** hash including leading `#`, or '' */
  hash: string;
  /** matched chain root → leaf, used by outlet to pick component per depth */
  matched: RouteRecord[];
}

export type ComponentFactory =
  | ComponentClass
  | (() => Promise<{ default: ComponentClass }>);

export interface RouteRecord {
  path: string;
  name?: string;
  component: ComponentFactory;
  beforeEnter?: NavigationGuard;
  children?: RouteRecord[];
  /** Internal: cached resolved component class after first lazy load */
  _resolved?: ComponentClass;
}

export interface RouteLocation {
  name?: string;
  path?: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  hash?: string;
}

export type NavigationGuardReturn =
  | void | true
  | false
  | string
  | RouteLocation;

export type NavigationGuard = (to: Route, from: Route) =>
  | NavigationGuardReturn
  | Promise<NavigationGuardReturn>;

export type AfterNavigationHook = (to: Route, from: Route) => void;

export type NavigationResult = 'success' | 'cancelled' | 'redirected';

export interface ScrollPosition { top: number; left: number; }
export type ScrollBehavior = (
  to: Route,
  from: Route,
  savedPosition: ScrollPosition | null
) => ScrollPosition | { el: string } | false | undefined;
