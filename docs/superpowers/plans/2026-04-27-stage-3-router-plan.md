# Flint Stage 3 Router Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `@flint/router` — client-side router as a separate package over `@flint/core`. Includes nested config routes, reactive params/query, lazy loading, History API, view transitions, scroll restoration, guards (beforeEach/beforeEnter/afterEach), `<router-link>`, 404 catch-all. Demonstrate via a mini-blog example.

**Architecture:** Self-contained package depending on `@flint/core`. Two contexts (`RouterContext` + `RouteContext`) — Router instance for navigation methods, reactive `Signal<Route>` for state. Path matcher without regex. `<router-outlet>` custom element with depth tracking via internal context. `<router-link>` custom element wrapping `<a>` with click interception. Navigation flow: resolve → beforeEach → beforeEnter → lazy load → view-transition wrap → commit (history + signal) → scroll → afterEach.

**Tech Stack:** TypeScript with strict + verbatimModuleSyntax + isolatedModules + exactOptionalPropertyTypes; Vitest + happy-dom for unit; Playwright for e2e (chromium + firefox + webkit); pnpm workspaces; esbuild bundle; size-limit (≤ 4 KB min+gzip).

**Source spec:** `docs/superpowers/specs/2026-04-27-stage-3-router-design.md` (read first; this plan implements that design).

---

## File Structure

```
packages/router/
  package.json        [NEW]
  tsconfig.json       [NEW]
  vitest.config.ts    [NEW]
  size-limit.config.cjs [NEW]
  scripts/build.mjs   [NEW]
  src/
    index.ts          [NEW] public exports
    types.ts          [NEW] Route, RouteRecord, RouteLocation, NavigationGuard, NavigationResult, ScrollPosition
    contexts.ts       [NEW] RouterContext, RouteContext, OutletDepthContext
    match.ts          [NEW] path matcher
    create-router.ts  [NEW] createRouter() + Router class state
    navigation.ts     [NEW] navigation flow (resolve, run guards, lazy load, commit)
    history.ts        [NEW] History API wrapper, popstate listener
    scroll.ts         [NEW] scrollBehavior default, applyScroll
    view-transitions.ts [NEW] startViewTransition wrapper
    router-outlet.ts  [NEW] <router-outlet> custom element
    router-link.ts    [NEW] <router-link> custom element
  test/
    match.test.ts
    create-router.test.ts
    navigation.test.ts
    guards.test.ts
    router-link.test.ts
    router-outlet.test.ts
    scroll.test.ts
  e2e/
    blog.spec.ts
  playwright.config.ts

examples/blog/
  package.json
  index.html
  src/
    main.ts          entry: createRouter + provide
    routes.ts        route config
    app.ts           root with <router-outlet>
    layout.ts        header + nav + outlet + footer
    home.ts
    post.ts
    about.ts
    not-found.ts

docs/superpowers/specs/2026-04-26-framework-roadmap-design.md  [MOD] mark Stage 3 done
docs/superpowers/specs/2026-04-27-stage-3-router-design.md     [MOD] add status section
```

---

## Phase 0: Package scaffold

### Task 1: Bootstrap `@flint/router` package

**Files:**
- Create: `packages/router/package.json`
- Create: `packages/router/tsconfig.json`
- Create: `packages/router/vitest.config.ts`
- Create: `packages/router/src/index.ts`

- [ ] **Step 1: Create `packages/router/package.json`**

```json
{
  "name": "@flint/router",
  "version": "0.0.0",
  "type": "module",
  "main": "./dist/index.js",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  },
  "files": ["dist", "src"],
  "sideEffects": false,
  "scripts": {
    "build": "node ./scripts/build.mjs && tsc -p tsconfig.json --emitDeclarationOnly --outDir dist",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "tsc -p tsconfig.json --noEmit",
    "size": "size-limit"
  },
  "dependencies": {
    "@flint/core": "workspace:*"
  }
}
```

- [ ] **Step 2: Create `packages/router/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist" },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Create `packages/router/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    coverage: { provider: 'v8', include: ['src/**/*.ts'], exclude: ['src/index.ts'] }
  }
});
```

- [ ] **Step 4: Empty `packages/router/src/index.ts`**

```ts
export {};
```

- [ ] **Step 5: Install workspace + verify**

```
pnpm install
pnpm --filter @flint/router typecheck
```

Expected: success, no errors.

- [ ] **Step 6: Commit**

```
git add packages/router pnpm-lock.yaml
git commit -m "$(cat <<'EOF'
chore(router): scaffold @flint/router package

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Phase 1: Types + matcher

### Task 2: Types and contexts

**Files:**
- Create: `packages/router/src/types.ts`
- Create: `packages/router/src/contexts.ts`

- [ ] **Step 1: Create `packages/router/src/types.ts`**

```ts
import type { Component } from '@flint/core';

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
  | typeof Component
  | (() => Promise<{ default: typeof Component }>);

export interface RouteRecord {
  path: string;
  name?: string;
  component: ComponentFactory;
  beforeEnter?: NavigationGuard;
  children?: RouteRecord[];
  /** Internal: cached resolved component class after first lazy load */
  _resolved?: typeof Component;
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
```

- [ ] **Step 2: Create `packages/router/src/contexts.ts`**

```ts
import { context, type Signal } from '@flint/core';
import type { Route } from './types.js';
import type { Router } from './create-router.js';

/** Router instance providing navigation methods. */
export const RouterContext = context<Router>('flint-router');

/** Reactive current Route signal. */
export const RouteContext = context<Route>('flint-route');

/** Internal: tracks `<router-outlet>` depth in nested layouts. Provided by each outlet, incremented for descendants. */
export const OutletDepthContext = context<number>('flint-outlet-depth', 0);

// Re-export for convenience
export type { Signal };
```

- [ ] **Step 3: Run typecheck**

```
pnpm --filter @flint/router typecheck
```

Note: `Router` is declared but `create-router.ts` doesn't exist yet. TypeScript will warn unless we use a type-only import. Update `contexts.ts` to use a `type-only import` of `Router` (Step 2's import already does this — verify after creating `create-router.ts` in Task 4).

For now, comment out the `Router` import to make typecheck pass:

```ts
// import type { Router } from './create-router.js';  // re-enable in Task 4
import type { Component } from '@flint/core';
// Replace `context<Router>` with `context<unknown>` temporarily — re-typed in Task 4.
export const RouterContext = context<unknown>('flint-router');
```

We will fix this in Task 4 when `create-router.ts` is created.

- [ ] **Step 4: Run typecheck**

```
pnpm --filter @flint/router typecheck
```

Expected: clean.

- [ ] **Step 5: Commit**

```
git add packages/router/src/types.ts packages/router/src/contexts.ts
git commit -m "$(cat <<'EOF'
feat(router): types + contexts

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Path matcher

**Files:**
- Create: `packages/router/src/match.ts`
- Create: `packages/router/test/match.test.ts`

- [ ] **Step 1: Failing tests in `packages/router/test/match.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { matchRoute } from '../src/match.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;

const routes: RouteRecord[] = [
  {
    path: '/',
    component: Stub,
    children: [
      { path: '', name: 'home', component: Stub },
      { path: 'about', name: 'about', component: Stub },
      {
        path: 'posts',
        component: Stub,
        children: [
          { path: '', name: 'posts.index', component: Stub },
          { path: ':id', name: 'post', component: Stub }
        ]
      }
    ]
  },
  { path: '*', name: '404', component: Stub }
];

describe('matchRoute', () => {
  it('matches root', () => {
    const m = matchRoute(routes, '/');
    expect(m).not.toBeNull();
    expect(m!.params).toEqual({});
    expect(m!.matched.length).toBe(2); // / + ''
    expect(m!.matched[m!.matched.length - 1]!.name).toBe('home');
  });

  it('matches a flat path', () => {
    const m = matchRoute(routes, '/about');
    expect(m!.matched.at(-1)!.name).toBe('about');
  });

  it('matches a nested layout + index', () => {
    const m = matchRoute(routes, '/posts');
    expect(m!.matched.length).toBe(3);
    expect(m!.matched.at(-1)!.name).toBe('posts.index');
  });

  it('captures :id param', () => {
    const m = matchRoute(routes, '/posts/123');
    expect(m!.params).toEqual({ id: '123' });
    expect(m!.matched.at(-1)!.name).toBe('post');
  });

  it('falls back to catch-all for unknown paths', () => {
    const m = matchRoute(routes, '/this/does/not/exist');
    expect(m!.matched.at(-1)!.name).toBe('404');
  });

  it('returns null when there is no catch-all and no match', () => {
    const onlyHome: RouteRecord[] = [{ path: '/', name: 'home', component: Stub }];
    const m = matchRoute(onlyHome, '/missing');
    expect(m).toBeNull();
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```
pnpm --filter @flint/router test match
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `packages/router/src/match.ts`**

```ts
import type { RouteRecord } from './types.js';

export interface MatchResult {
  params: Record<string, string>;
  matched: RouteRecord[];
}

/**
 * Match a pathname against nested routes. Returns the matched chain (root → leaf)
 * with captured params, or null if no match (excluding catch-all which is always
 * tried last).
 */
export function matchRoute(routes: RouteRecord[], pathname: string): MatchResult | null {
  const segments = splitPath(pathname);
  const result = matchInChildren(routes, segments, [], {}, '');
  if (result) return result;
  // catch-all
  for (const r of routes) {
    if (r.path === '*') return { matched: [r], params: {} };
  }
  return null;
}

function splitPath(p: string): string[] {
  if (p === '/' || p === '') return [];
  return p.replace(/^\//, '').replace(/\/$/, '').split('/');
}

function joinPath(parent: string, child: string): string {
  if (child === '') return parent;
  if (child.startsWith('/')) return child;
  return parent === '/' ? '/' + child : parent + '/' + child;
}

function matchInChildren(
  routes: RouteRecord[],
  segments: string[],
  matchedSoFar: RouteRecord[],
  params: Record<string, string>,
  parentPath: string
): MatchResult | null {
  for (const r of routes) {
    if (r.path === '*') continue;
    const fullPath = joinPath(parentPath, r.path);
    const routeSegments = splitPath(fullPath);
    const matched = tryMatchSegments(routeSegments, segments);
    if (!matched) {
      // partial match for layout? — try as parent of children
      if (r.children) {
        const partial = tryMatchPartial(routeSegments, segments);
        if (partial) {
          const remaining = segments.slice(routeSegments.length);
          const childMatch = matchInChildren(
            r.children,
            remaining,
            [...matchedSoFar, r],
            { ...params, ...partial },
            fullPath
          );
          if (childMatch) return childMatch;
        }
      }
      continue;
    }
    // exact match at this level
    const newMatched = [...matchedSoFar, r];
    const newParams = { ...params, ...matched };
    if (r.children) {
      // try empty-path child
      const idx = r.children.find((c) => c.path === '');
      if (idx) return { matched: [...newMatched, idx], params: newParams };
    }
    return { matched: newMatched, params: newParams };
  }
  return null;
}

function tryMatchSegments(routeSegs: string[], pathSegs: string[]): Record<string, string> | null {
  if (routeSegs.length !== pathSegs.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < routeSegs.length; i++) {
    const r = routeSegs[i]!;
    const p = pathSegs[i]!;
    if (r.startsWith(':')) {
      params[r.slice(1)] = p;
    } else if (r !== p) {
      return null;
    }
  }
  return params;
}

function tryMatchPartial(routeSegs: string[], pathSegs: string[]): Record<string, string> | null {
  if (routeSegs.length > pathSegs.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < routeSegs.length; i++) {
    const r = routeSegs[i]!;
    const p = pathSegs[i]!;
    if (r.startsWith(':')) {
      params[r.slice(1)] = p;
    } else if (r !== p) {
      return null;
    }
  }
  return params;
}
```

- [ ] **Step 4: Run tests**

```
pnpm --filter @flint/router test match
```

Expected: 6/6 PASS.

- [ ] **Step 5: Commit**

```
git add packages/router/src/match.ts packages/router/test/match.test.ts
git commit -m "$(cat <<'EOF'
feat(router): path matcher with nested + :param + catch-all

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Phase 2: Router class + history wrapper

### Task 4: Router class state + history wrapper

**Files:**
- Create: `packages/router/src/history.ts`
- Create: `packages/router/src/create-router.ts`
- Modify: `packages/router/src/contexts.ts` (un-stub Router type)
- Create: `packages/router/test/create-router.test.ts`

- [ ] **Step 1: Failing tests `packages/router/test/create-router.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createRouter } from '../src/create-router.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;
const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: Stub },
  { path: '/about', name: 'about', component: Stub }
];

describe('createRouter', () => {
  it('returns a Router with route signal', () => {
    const r = createRouter(routes);
    expect(r.route).toBeDefined();
    expect(typeof r.push).toBe('function');
  });

  it('initial route is /', () => {
    history.replaceState({}, '', '/');
    const r = createRouter(routes);
    expect(r.route.peek().path).toBe('/');
    expect(r.route.peek().matched.at(-1)!.name).toBe('home');
  });

  it('parses query and hash on initial route', () => {
    history.replaceState({}, '', '/about?from=test#section');
    const r = createRouter(routes);
    const route = r.route.peek();
    expect(route.path).toBe('/about');
    expect(route.query).toEqual({ from: 'test' });
    expect(route.hash).toBe('#section');
    expect(route.fullPath).toBe('/about?from=test#section');
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```
pnpm --filter @flint/router test create-router
```

Expected: FAIL.

- [ ] **Step 3: Create `packages/router/src/history.ts`**

```ts
import type { ScrollPosition } from './types.js';

export interface HistoryState {
  scroll?: ScrollPosition;
}

export function getCurrentLocation(): { path: string; fullPath: string; query: Record<string, string>; hash: string } {
  const { pathname, search, hash } = window.location;
  return {
    path: pathname,
    fullPath: pathname + search + hash,
    query: parseQuery(search),
    hash: hash || ''
  };
}

export function parseQuery(search: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!search || search === '?') return result;
  const s = search.startsWith('?') ? search.slice(1) : search;
  for (const part of s.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq < 0) result[decodeURIComponent(part)] = '';
    else result[decodeURIComponent(part.slice(0, eq))] = decodeURIComponent(part.slice(eq + 1));
  }
  return result;
}

export function stringifyQuery(query: Record<string, string>): string {
  const entries = Object.entries(query).filter(([_, v]) => v !== undefined);
  if (entries.length === 0) return '';
  return '?' + entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

export function pushUrl(fullPath: string, state: HistoryState = {}): void {
  history.pushState(state, '', fullPath);
}

export function replaceUrl(fullPath: string, state: HistoryState = {}): void {
  history.replaceState(state, '', fullPath);
}
```

- [ ] **Step 4: Create `packages/router/src/create-router.ts`**

```ts
import { signal, type Signal } from '@flint/core';
import { matchRoute } from './match.js';
import { getCurrentLocation } from './history.js';
import type {
  Route, RouteRecord, RouteLocation, NavigationResult,
  NavigationGuard, AfterNavigationHook
} from './types.js';

export interface RouterOptions {
  scrollBehavior?: import('./types.js').ScrollBehavior;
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
    const initial = this._buildInitial();
    this.route = signal<Route>(initial);
  }

  private _buildInitial(): Route {
    const loc = getCurrentLocation();
    const m = matchRoute(this.routes, loc.path);
    return {
      path: loc.path,
      fullPath: loc.fullPath,
      params: m?.params ?? {},
      query: loc.query,
      hash: loc.hash,
      matched: m?.matched ?? [],
      ...(m?.matched.at(-1)?.name && { name: m.matched.at(-1)!.name })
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
    // Will be implemented in Task 5
    return null;
  }

  push(_to: string | RouteLocation): Promise<NavigationResult> {
    // Will be implemented in Task 5
    return Promise.resolve('success' as const);
  }

  replace(_to: string | RouteLocation): Promise<NavigationResult> {
    return Promise.resolve('success' as const);
  }

  back(): void { history.back(); }
  forward(): void { history.forward(); }
  go(delta: number): void { history.go(delta); }
}

export function createRouter(routes: RouteRecord[], options?: RouterOptions): Router {
  return new Router(routes, options);
}
```

- [ ] **Step 5: Update `packages/router/src/contexts.ts`**

Replace the temporary `context<unknown>` with proper typing:

```ts
import { context } from '@flint/core';
import type { Route } from './types.js';
import type { Router } from './create-router.js';

export const RouterContext = context<Router>('flint-router');
export const RouteContext = context<Route>('flint-route');
export const OutletDepthContext = context<number>('flint-outlet-depth', 0);
```

- [ ] **Step 6: Run tests**

```
pnpm --filter @flint/router test
```

Expected: 6 + 3 = **9/9 PASS**. Typecheck clean.

- [ ] **Step 7: Commit**

```
git add packages/router/src/history.ts packages/router/src/create-router.ts packages/router/src/contexts.ts packages/router/test/create-router.test.ts
git commit -m "$(cat <<'EOF'
feat(router): Router class state + history wrapper + initial route

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Navigation flow (push/replace + popstate)

**Files:**
- Create: `packages/router/src/navigation.ts`
- Modify: `packages/router/src/create-router.ts`
- Create: `packages/router/test/navigation.test.ts`

- [ ] **Step 1: Failing tests `packages/router/test/navigation.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { createRouter } from '../src/create-router.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;
const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: Stub },
  { path: '/about', name: 'about', component: Stub },
  { path: '/posts/:id', name: 'post', component: Stub },
  { path: '*', name: '404', component: Stub }
];

beforeEach(() => {
  history.replaceState({}, '', '/');
});

describe('Router navigation', () => {
  it('push updates route and history', async () => {
    const r = createRouter(routes);
    await r.push('/about');
    expect(r.route.peek().path).toBe('/about');
    expect(window.location.pathname).toBe('/about');
  });

  it('push parses query and hash', async () => {
    const r = createRouter(routes);
    await r.push('/posts/42?from=home#top');
    expect(r.route.peek().path).toBe('/posts/42');
    expect(r.route.peek().params).toEqual({ id: '42' });
    expect(r.route.peek().query).toEqual({ from: 'home' });
    expect(r.route.peek().hash).toBe('#top');
  });

  it('replace does not add a new history entry', async () => {
    const r = createRouter(routes);
    const before = history.length;
    await r.replace('/about');
    expect(history.length).toBe(before);
    expect(r.route.peek().path).toBe('/about');
  });

  it('push by named route with params', async () => {
    const r = createRouter(routes);
    await r.push({ name: 'post', params: { id: '7' } });
    expect(r.route.peek().path).toBe('/posts/7');
  });

  it('popstate updates route signal', async () => {
    const r = createRouter(routes);
    await r.push('/about');
    history.replaceState({}, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    await Promise.resolve();
    expect(r.route.peek().path).toBe('/');
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```
pnpm --filter @flint/router test navigation
```

Expected: FAIL — push doesn't actually update the route signal.

- [ ] **Step 3: Create `packages/router/src/navigation.ts`**

```ts
import { matchRoute } from './match.js';
import { parseQuery, pushUrl, replaceUrl, stringifyQuery } from './history.js';
import type {
  Route, RouteLocation, RouteRecord, NavigationResult
} from './types.js';
import type { Router } from './create-router.js';

export function resolveLocation(routes: RouteRecord[], to: string | RouteLocation): Route | null {
  let path: string;
  let query: Record<string, string> = {};
  let hash = '';

  if (typeof to === 'string') {
    const u = parseUrlString(to);
    path = u.path;
    query = u.query;
    hash = u.hash;
  } else {
    if (to.name) {
      const built = pathByName(routes, to.name, to.params ?? {});
      if (!built) return null;
      path = built;
    } else if (to.path) {
      path = to.path;
    } else {
      return null;
    }
    query = to.query ?? {};
    hash = to.hash ?? '';
  }

  const match = matchRoute(routes, path);
  if (!match) return null;

  const fullPath = path + stringifyQuery(query) + hash;
  const name = match.matched.at(-1)?.name;
  return {
    path,
    fullPath,
    params: match.params,
    query,
    hash,
    matched: match.matched,
    ...(name ? { name } : {})
  } as Route;
}

function parseUrlString(s: string): { path: string; query: Record<string, string>; hash: string } {
  const hashIdx = s.indexOf('#');
  const hash = hashIdx >= 0 ? s.slice(hashIdx) : '';
  const beforeHash = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
  const queryIdx = beforeHash.indexOf('?');
  const path = queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash;
  const search = queryIdx >= 0 ? beforeHash.slice(queryIdx) : '';
  return { path, query: parseQuery(search), hash };
}

function pathByName(routes: RouteRecord[], name: string, params: Record<string, string>, parentPath = ''): string | null {
  for (const r of routes) {
    const fullPath = joinPath(parentPath, r.path);
    if (r.name === name) {
      return fillParams(fullPath, params);
    }
    if (r.children) {
      const childMatch = pathByName(r.children, name, params, fullPath);
      if (childMatch) return childMatch;
    }
  }
  return null;
}

function joinPath(parent: string, child: string): string {
  if (child === '') return parent === '' ? '/' : parent;
  if (child.startsWith('/')) return child;
  return (parent === '/' ? '/' : parent + '/') + child;
}

function fillParams(template: string, params: Record<string, string>): string {
  return template
    .split('/')
    .map((seg) => seg.startsWith(':') ? (params[seg.slice(1)] ?? seg) : seg)
    .join('/');
}

export async function navigate(
  router: Router,
  to: string | RouteLocation,
  mode: 'push' | 'replace'
): Promise<NavigationResult> {
  const target = resolveLocation(router.routes, to);
  if (!target) return 'cancelled';
  const from = router.route.peek();

  if (mode === 'push') pushUrl(target.fullPath);
  else replaceUrl(target.fullPath);

  router.route.value = target;
  void from;
  return 'success';
}
```

- [ ] **Step 4: Wire `push`/`replace`/`resolve` + popstate listener in `create-router.ts`**

Modify `packages/router/src/create-router.ts`:

Add import at top:

```ts
import { navigate, resolveLocation } from './navigation.js';
```

Replace `resolve`, `push`, `replace`, and add a popstate listener in constructor:

```ts
constructor(routes: RouteRecord[], options: RouterOptions = {}) {
  this.routes = routes;
  this.options = options;
  this.route = signal<Route>(this._buildInitial());
  // popstate listener
  window.addEventListener('popstate', () => {
    const next = resolveLocation(this.routes, window.location.pathname + window.location.search + window.location.hash);
    if (next) this.route.value = next;
  });
}

resolve(to: string | RouteLocation): Route | null {
  return resolveLocation(this.routes, to);
}

push(to: string | RouteLocation): Promise<NavigationResult> {
  return navigate(this, to, 'push');
}

replace(to: string | RouteLocation): Promise<NavigationResult> {
  return navigate(this, to, 'replace');
}
```

- [ ] **Step 5: Run tests**

```
pnpm --filter @flint/router test
```

Expected: 9 prior + 5 new = **14/14 PASS**. Typecheck clean.

- [ ] **Step 6: Commit**

```
git add packages/router/src/navigation.ts packages/router/src/create-router.ts packages/router/test/navigation.test.ts
git commit -m "$(cat <<'EOF'
feat(router): push/replace navigation + popstate listener + named routes

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Lazy loading

**Files:**
- Modify: `packages/router/src/navigation.ts`
- Modify: `packages/router/test/navigation.test.ts`

- [ ] **Step 1: Add failing test**

Append to `navigation.test.ts`:

```ts
describe('lazy loading', () => {
  it('awaits a lazy component before completing navigation', async () => {
    let resolveImport: (mod: { default: typeof import('@flint/core').Component }) => void = () => {};
    const lazy: () => Promise<{ default: typeof import('@flint/core').Component }> =
      () => new Promise((resolve) => { resolveImport = resolve; });

    const lazyRoutes: RouteRecord[] = [
      { path: '/', name: 'home', component: Stub },
      { path: '/lazy', name: 'lazy', component: lazy }
    ];
    const r = createRouter(lazyRoutes);

    history.replaceState({}, '', '/');
    const navP = r.push('/lazy');
    // Promise should not yet resolve — still loading
    let resolved = false;
    void navP.then(() => { resolved = true; });
    await Promise.resolve();
    expect(resolved).toBe(false);

    // resolve the lazy import
    resolveImport({ default: Stub });
    const result = await navP;
    expect(result).toBe('success');
    expect(r.route.peek().matched.at(-1)!._resolved).toBe(Stub);
  });
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Update `navigate` in `navigation.ts`**

Modify the `navigate` function — add lazy resolution before the URL update:

```ts
export async function navigate(
  router: Router,
  to: string | RouteLocation,
  mode: 'push' | 'replace'
): Promise<NavigationResult> {
  const target = resolveLocation(router.routes, to);
  if (!target) return 'cancelled';
  const from = router.route.peek();

  // Lazy load all components in matched chain
  for (const record of target.matched) {
    if (record._resolved) continue;
    const comp = record.component;
    if (typeof comp === 'function' && !('prototype' in comp && comp.prototype)) {
      // it's a lazy factory: () => Promise<{default: ComponentClass}>
      try {
        const mod = await (comp as () => Promise<{ default: typeof import('@flint/core').Component }>)();
        record._resolved = mod.default;
      } catch {
        return 'cancelled';
      }
    } else {
      record._resolved = comp as typeof import('@flint/core').Component;
    }
  }

  if (mode === 'push') pushUrl(target.fullPath);
  else replaceUrl(target.fullPath);
  router.route.value = target;
  void from;
  return 'success';
}
```

- [ ] **Step 4: Run tests** — 15/15 PASS.

- [ ] **Step 5: Commit**

```
git add packages/router/src/navigation.ts packages/router/test/navigation.test.ts
git commit -m "$(cat <<'EOF'
feat(router): lazy component loading in navigation flow

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Guards (beforeEach + beforeEnter + afterEach + redirects)

**Files:**
- Modify: `packages/router/src/navigation.ts`
- Create: `packages/router/test/guards.test.ts`

- [ ] **Step 1: Failing tests in `packages/router/test/guards.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { createRouter } from '../src/create-router.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;

beforeEach(() => { history.replaceState({}, '', '/'); });

describe('guards', () => {
  const routes: RouteRecord[] = [
    { path: '/', name: 'home', component: Stub },
    { path: '/login', name: 'login', component: Stub },
    {
      path: '/admin',
      name: 'admin',
      component: Stub,
      beforeEnter: () => '/login'
    },
    { path: '/about', name: 'about', component: Stub }
  ];

  it('beforeEach can cancel navigation', async () => {
    const r = createRouter(routes);
    r.beforeEach(() => false);
    const result = await r.push('/about');
    expect(result).toBe('cancelled');
    expect(r.route.peek().path).toBe('/');
  });

  it('beforeEach can redirect', async () => {
    const r = createRouter(routes);
    r.beforeEach((to) => to.path === '/about' ? '/' : true);
    const result = await r.push('/about');
    expect(result).toBe('redirected');
    expect(r.route.peek().path).toBe('/');
  });

  it('per-route beforeEnter can redirect', async () => {
    const r = createRouter(routes);
    const result = await r.push('/admin');
    expect(result).toBe('redirected');
    expect(r.route.peek().path).toBe('/login');
  });

  it('async beforeEach', async () => {
    const r = createRouter(routes);
    let fired = false;
    r.beforeEach(async (to) => { await Promise.resolve(); fired = true; return true; });
    await r.push('/about');
    expect(fired).toBe(true);
    expect(r.route.peek().path).toBe('/about');
  });

  it('afterEach fires on success', async () => {
    const r = createRouter(routes);
    const calls: string[] = [];
    r.afterEach((to) => { calls.push(to.path); });
    await r.push('/about');
    expect(calls).toEqual(['/about']);
  });

  it('afterEach does not fire on cancel', async () => {
    const r = createRouter(routes);
    r.beforeEach(() => false);
    const calls: string[] = [];
    r.afterEach((to) => { calls.push(to.path); });
    await r.push('/about');
    expect(calls).toEqual([]);
  });

  it('multiple beforeEach run in order', async () => {
    const r = createRouter(routes);
    const calls: string[] = [];
    r.beforeEach(() => { calls.push('a'); });
    r.beforeEach(() => { calls.push('b'); });
    await r.push('/about');
    expect(calls).toEqual(['a', 'b']);
  });
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Update `navigate` to run guards**

Replace `navigate` in `navigation.ts`:

```ts
export async function navigate(
  router: Router,
  to: string | RouteLocation,
  mode: 'push' | 'replace',
  redirected = false
): Promise<NavigationResult> {
  const target = resolveLocation(router.routes, to);
  if (!target) return 'cancelled';
  const from = router.route.peek();

  // 1. Global beforeEach
  for (const guard of router._beforeEachHooks) {
    const result = await guard(target, from);
    if (result === false) return 'cancelled';
    if (typeof result === 'string' || (result && typeof result === 'object')) {
      return navigate(router, result, mode, true).then(() => 'redirected' as NavigationResult);
    }
  }

  // 2. Per-route beforeEnter (deepest first, only newly entering)
  const fromMatchedSet = new Set(from.matched);
  const entering = target.matched.filter((r) => !fromMatchedSet.has(r));
  for (const record of entering) {
    if (record.beforeEnter) {
      const result = await record.beforeEnter(target, from);
      if (result === false) return 'cancelled';
      if (typeof result === 'string' || (result && typeof result === 'object')) {
        return navigate(router, result, mode, true).then(() => 'redirected' as NavigationResult);
      }
    }
  }

  // 3. Lazy load components
  for (const record of target.matched) {
    if (record._resolved) continue;
    const comp = record.component;
    if (typeof comp === 'function' && !('prototype' in comp && comp.prototype)) {
      try {
        const mod = await (comp as () => Promise<{ default: typeof import('@flint/core').Component }>)();
        record._resolved = mod.default;
      } catch {
        return 'cancelled';
      }
    } else {
      record._resolved = comp as typeof import('@flint/core').Component;
    }
  }

  // 4. Commit (history + signal)
  if (mode === 'push') pushUrl(target.fullPath);
  else replaceUrl(target.fullPath);
  router.route.value = target;

  // 5. afterEach
  for (const hook of router._afterEachHooks) {
    hook(target, from);
  }

  return redirected ? 'redirected' : 'success';
}
```

- [ ] **Step 4: Run all tests** — 22/22 PASS.

- [ ] **Step 5: Commit**

```
git add packages/router/src/navigation.ts packages/router/test/guards.test.ts
git commit -m "$(cat <<'EOF'
feat(router): guards orchestration (beforeEach, beforeEnter, afterEach, redirects)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Phase 3: Effects

### Task 8: View transitions wrapper

**Files:**
- Create: `packages/router/src/view-transitions.ts`
- Modify: `packages/router/src/navigation.ts`

- [ ] **Step 1: Create `packages/router/src/view-transitions.ts`**

```ts
/**
 * Run `commit` inside `document.startViewTransition` if available, else call directly.
 * Returns a Promise that resolves after the transition's `updateCallbackDone`.
 */
export function withViewTransition(commit: () => void, enabled: boolean): Promise<void> {
  type StartViewTransition = (cb: () => void) => { updateCallbackDone: Promise<void> };
  const doc = document as unknown as { startViewTransition?: StartViewTransition };
  if (enabled && typeof doc.startViewTransition === 'function') {
    const transition = doc.startViewTransition(commit);
    return transition.updateCallbackDone.catch(() => {});
  }
  commit();
  return Promise.resolve();
}
```

- [ ] **Step 2: Wire into `navigation.ts`**

Replace the commit block in `navigate`:

```ts
import { withViewTransition } from './view-transitions.js';

// ... in navigate, replace the "Commit" block:

// 4. Commit wrapped in view transition
const useTransition = router.options.viewTransitions !== false;
await withViewTransition(() => {
  if (mode === 'push') pushUrl(target.fullPath);
  else replaceUrl(target.fullPath);
  router.route.value = target;
}, useTransition);
```

- [ ] **Step 3: Run all tests**

```
pnpm --filter @flint/router test
```

Expected: 22/22 PASS (existing tests don't depend on transitions; happy-dom doesn't have `startViewTransition` so the fallback path runs).

- [ ] **Step 4: Commit**

```
git add packages/router/src/view-transitions.ts packages/router/src/navigation.ts
git commit -m "$(cat <<'EOF'
feat(router): view transitions wrapper with feature-detect

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: Scroll restoration

**Files:**
- Create: `packages/router/src/scroll.ts`
- Modify: `packages/router/src/navigation.ts`
- Modify: `packages/router/src/create-router.ts`
- Create: `packages/router/test/scroll.test.ts`

- [ ] **Step 1: Failing tests in `packages/router/test/scroll.test.ts`**

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRouter } from '../src/create-router.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;
const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: Stub },
  { path: '/about', name: 'about', component: Stub }
];

beforeEach(() => { history.replaceState({}, '', '/'); });

describe('scroll restoration', () => {
  it('default behavior: new push scrolls to top', async () => {
    const spy = vi.spyOn(window, 'scrollTo' as keyof Window);
    const r = createRouter(routes);
    await r.push('/about');
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith({ top: 0, left: 0 });
    spy.mockRestore();
  });

  it('custom scrollBehavior is invoked', async () => {
    const calls: Array<[string, string]> = [];
    const r = createRouter(routes, {
      scrollBehavior: (to, from) => {
        calls.push([from.path, to.path]);
        return { top: 100, left: 0 };
      }
    });
    const spy = vi.spyOn(window, 'scrollTo' as keyof Window);
    await r.push('/about');
    await Promise.resolve();
    expect(calls).toEqual([['/', '/about']]);
    expect(spy).toHaveBeenCalledWith({ top: 100, left: 0 });
    spy.mockRestore();
  });

  it('returning false from scrollBehavior skips scrolling', async () => {
    const r = createRouter(routes, { scrollBehavior: () => false });
    const spy = vi.spyOn(window, 'scrollTo' as keyof Window);
    await r.push('/about');
    await Promise.resolve();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Create `packages/router/src/scroll.ts`**

```ts
import type { Route, ScrollBehavior, ScrollPosition } from './types.js';

export const defaultScrollBehavior: ScrollBehavior = (to, _from, savedPosition) => {
  if (savedPosition) return savedPosition;
  if (to.hash) return { el: to.hash };
  return { top: 0, left: 0 };
};

export function applyScroll(
  to: Route,
  from: Route,
  savedPosition: ScrollPosition | null,
  behavior: ScrollBehavior | undefined
): void {
  const fn = behavior ?? defaultScrollBehavior;
  const pos = fn(to, from, savedPosition);
  if (pos === false || pos === undefined) return;
  if ('el' in pos) {
    const el = document.querySelector(pos.el);
    if (el) el.scrollIntoView();
    return;
  }
  window.scrollTo({ top: pos.top, left: pos.left });
}
```

- [ ] **Step 4: Wire into `navigate`**

In `navigation.ts`, after the commit block (and `afterEach` runs), add:

```ts
import { applyScroll } from './scroll.js';

// ... after view transition + signal update, but BEFORE afterEach:

// 5. Scroll restoration
applyScroll(target, from, /* savedPosition */ null, router.options.scrollBehavior);

// 6. afterEach (existing)
for (const hook of router._afterEachHooks) hook(target, from);
```

- [ ] **Step 5: For popstate scroll restore — modify `create-router.ts`**

Update the popstate listener to read `state.scroll` from history state:

```ts
window.addEventListener('popstate', (e) => {
  const stateScroll = (e.state as { scroll?: ScrollPosition })?.scroll ?? null;
  const next = resolveLocation(this.routes, window.location.pathname + window.location.search + window.location.hash);
  if (next) {
    const from = this.route.peek();
    this.route.value = next;
    applyScroll(next, from, stateScroll, this.options.scrollBehavior);
  }
});
```

(Add imports for `applyScroll` and `ScrollPosition`.)

Also save scroll on push: in `navigation.ts`, before `pushUrl`, capture current scroll into history state:

```ts
import { type HistoryState } from './history.js';

// inside navigate, before commit:
const currentScroll: ScrollPosition = { top: window.scrollY, left: window.scrollX };
// Store on EXISTING state via replaceState (so back returns to this position)
history.replaceState({ ...history.state, scroll: currentScroll } satisfies HistoryState, '');

// Then pushState with empty scroll for the NEW state:
// (existing pushUrl call) — pushUrl already passes default state
```

Update `history.ts` `pushUrl` to accept state with `scroll` field — already does via `HistoryState` type.

- [ ] **Step 6: Run all tests** — 25/25 PASS.

- [ ] **Step 7: Commit**

```
git add packages/router/src/scroll.ts packages/router/src/navigation.ts packages/router/src/create-router.ts packages/router/test/scroll.test.ts
git commit -m "$(cat <<'EOF'
feat(router): scroll restoration with scrollBehavior + savedPosition on popstate

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Phase 4: Custom elements

### Task 10: `<router-outlet>`

**Files:**
- Create: `packages/router/src/router-outlet.ts`
- Create: `packages/router/test/router-outlet.test.ts`

- [ ] **Step 1: Failing tests `packages/router/test/router-outlet.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { Component, html, define } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterContext, RouteContext } from '../src/contexts.js';
import { RouterOutlet } from '../src/router-outlet.js';
import type { RouteRecord } from '../src/types.js';

class HomePage extends Component {
  static override tagName = 'home-page';
  protected override render() { return html`<h1>Home</h1>`; }
}
class AboutPage extends Component {
  static override tagName = 'about-page';
  protected override render() { return html`<h1>About</h1>`; }
}
define(HomePage);
define(AboutPage);
define(RouterOutlet);

const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: HomePage },
  { path: '/about', name: 'about', component: AboutPage }
];

beforeEach(() => { history.replaceState({}, '', '/'); });

describe('<router-outlet>', () => {
  it('renders matched component', async () => {
    const router = createRouter(routes);

    class App extends Component {
      static override tagName = 'app-root-1';
      protected override onMount() {
        this.provide(RouterContext, router);
        this.provide(RouteContext, router.route);
      }
      protected override render() { return html`<router-outlet></router-outlet>`; }
    }
    define(App);

    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();
    expect(el.shadowRoot!.querySelector('home-page')).toBeTruthy();

    await router.push('/about');
    await Promise.resolve();
    expect(el.shadowRoot!.querySelector('about-page')).toBeTruthy();
    expect(el.shadowRoot!.querySelector('home-page')).toBeNull();

    el.remove();
  });
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Create `packages/router/src/router-outlet.ts`**

```ts
import { Component, html, signal } from '@flint/core';
import { RouteContext, OutletDepthContext } from './contexts.js';

export class RouterOutlet extends Component {
  static override tagName = 'router-outlet';

  private depth = signal(0);
  private route = this.useContext(RouteContext);
  private parentDepth = this.useContext(OutletDepthContext);

  protected override onMount(): void {
    const d = this.parentDepth.value;
    this.depth.value = d;
    this.provide(OutletDepthContext, d + 1);
  }

  protected override render() {
    return html`${() => {
      const route = this.route.value;
      const depth = this.depth.value;
      const record = route.matched[depth];
      if (!record) return null;
      const Comp = record._resolved;
      if (!Comp || typeof Comp !== 'function' || !Comp.prototype) return null;
      return document.createElement(Comp.tagName);
    }}`;
  }
}
```

- [ ] **Step 4: Run tests** — 26/26 PASS.

- [ ] **Step 5: Commit**

```
git add packages/router/src/router-outlet.ts packages/router/test/router-outlet.test.ts
git commit -m "$(cat <<'EOF'
feat(router): <router-outlet> custom element with nested depth tracking

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 11: `<router-link>`

**Files:**
- Create: `packages/router/src/router-link.ts`
- Create: `packages/router/test/router-link.test.ts`

- [ ] **Step 1: Failing tests `packages/router/test/router-link.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { Component, html, define } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterContext, RouteContext } from '../src/contexts.js';
import { RouterLink } from '../src/router-link.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class extends Component {
  static override tagName = 'stub-page';
  protected override render() { return html`<span></span>`; }
};
define(Stub);
define(RouterLink);

const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: Stub },
  { path: '/about', name: 'about', component: Stub }
];

beforeEach(() => { history.replaceState({}, '', '/'); });

describe('<router-link>', () => {
  it('renders <a> with proper href', async () => {
    const router = createRouter(routes);
    class App extends Component {
      static override tagName = 'app-root-link-1';
      protected override onMount() {
        this.provide(RouterContext, router);
        this.provide(RouteContext, router.route);
      }
      protected override render() {
        return html`<router-link to="/about">About</router-link>`;
      }
    }
    define(App);
    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();
    const link = el.shadowRoot!.querySelector('router-link');
    const a = link!.shadowRoot!.querySelector('a');
    expect(a!.getAttribute('href')).toBe('/about');
    el.remove();
  });

  it('click triggers router.push', async () => {
    const router = createRouter(routes);
    class App extends Component {
      static override tagName = 'app-root-link-2';
      protected override onMount() {
        this.provide(RouterContext, router);
        this.provide(RouteContext, router.route);
      }
      protected override render() {
        return html`<router-link to="/about">About</router-link>`;
      }
    }
    define(App);
    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();
    const a = el.shadowRoot!.querySelector('router-link')!.shadowRoot!.querySelector('a')!;
    a.click();
    await Promise.resolve();
    expect(router.route.peek().path).toBe('/about');
    el.remove();
  });
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Create `packages/router/src/router-link.ts`**

```ts
import { Component, html, signal } from '@flint/core';
import { RouterContext, RouteContext } from './contexts.js';
import type { RouteLocation } from './types.js';

export class RouterLink extends Component {
  static override tagName = 'router-link';

  to = signal<string | RouteLocation>('');
  replace = signal(false);
  exact = signal(false);
  activeClass = signal('');

  router = this.useContext(RouterContext);
  route = this.useContext(RouteContext);

  protected override render() {
    const computeHref = () => {
      const r = this.router.value;
      if (!r) return '#';
      const resolved = r.resolve(this.to.value);
      return resolved?.fullPath ?? '#';
    };

    const computeClass = () => {
      const r = this.router.value;
      if (!r || !this.activeClass.value) return '';
      const target = r.resolve(this.to.value);
      if (!target) return '';
      const current = this.route.value.path;
      const matches = this.exact.value
        ? current === target.path
        : current.startsWith(target.path);
      return matches ? this.activeClass.value : '';
    };

    const onClick = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      const r = this.router.value;
      if (!r) return;
      if (this.replace.value) void r.replace(this.to.value);
      else void r.push(this.to.value);
    };

    return html`
      <a
        href=${computeHref}
        class=${computeClass}
        @click=${onClick}
      ><slot></slot></a>
    `;
  }
}
```

- [ ] **Step 4: Run tests** — 28/28 PASS.

- [ ] **Step 5: Commit**

```
git add packages/router/src/router-link.ts packages/router/test/router-link.test.ts
git commit -m "$(cat <<'EOF'
feat(router): <router-link> with click interception, active-class, exact

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Phase 5: Public API + Build

### Task 12: Public exports + define custom elements

**Files:**
- Modify: `packages/router/src/index.ts`
- Create: `packages/router/test/index.test.ts`

- [ ] **Step 1: Add tests `packages/router/test/index.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import * as router from '../src/index.js';

describe('public API', () => {
  it('exports the documented surface', () => {
    expect(typeof router.createRouter).toBe('function');
    expect(typeof router.RouterContext).toBe('object');
    expect(typeof router.RouteContext).toBe('object');
    expect(typeof router.RouterOutlet).toBe('function');
    expect(typeof router.RouterLink).toBe('function');
  });
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Populate `packages/router/src/index.ts`**

```ts
import { define } from '@flint/core';
import { RouterOutlet } from './router-outlet.js';
import { RouterLink } from './router-link.js';

// Auto-register custom elements on import
define(RouterOutlet);
define(RouterLink);

export { createRouter, Router, type RouterOptions } from './create-router.js';
export { RouterContext, RouteContext } from './contexts.js';
export { RouterOutlet } from './router-outlet.js';
export { RouterLink } from './router-link.js';
export type {
  Route, RouteRecord, RouteLocation, ComponentFactory,
  NavigationGuard, AfterNavigationHook, NavigationGuardReturn,
  NavigationResult, ScrollPosition, ScrollBehavior
} from './types.js';
```

- [ ] **Step 4: Run all tests** — 29/29 PASS.

- [ ] **Step 5: Commit**

```
git add packages/router/src/index.ts packages/router/test/index.test.ts
git commit -m "$(cat <<'EOF'
feat(router): public exports + auto-register custom elements

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 13: Production build + size budget

**Files:**
- Create: `packages/router/scripts/build.mjs`
- Create: `packages/router/size-limit.config.cjs`
- Modify: `package.json` (root, add router to scripts)

- [ ] **Step 1: Create `packages/router/scripts/build.mjs`**

```js
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/index.js',
  minify: true,
  sourcemap: true,
  treeShaking: true,
  external: ['@flint/core']
});

console.log('Built dist/index.js');
```

(`external: ['@flint/core']` — peer dep, not bundled.)

- [ ] **Step 2: Create `packages/router/size-limit.config.cjs`**

```js
module.exports = [
  {
    name: '@flint/router',
    path: 'dist/index.js',
    limit: '4 KB',
    gzip: true,
    ignore: ['@flint/core']
  }
];
```

- [ ] **Step 3: Update root `package.json` `size` script**

Modify the root `package.json` `size` script to also check router:

```json
"size": "size-limit --config packages/core/size-limit.config.cjs && size-limit --config packages/router/size-limit.config.cjs"
```

- [ ] **Step 4: Build + check size**

```
pnpm --filter @flint/core build
pnpm --filter @flint/router build
pnpm size
```

Expected: both bundles within budget. **Record the actual measured size of @flint/router.**

- [ ] **Step 5: Commit**

```
git add packages/router/scripts packages/router/size-limit.config.cjs package.json
git commit -m "$(cat <<'EOF'
build(router): esbuild ESM bundle + size-limit (4 KB)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Phase 6: Mini-blog example + E2E

### Task 14: Blog example scaffold + pages

**Files:**
- Create: `examples/blog/package.json`
- Create: `examples/blog/index.html`
- Create: `examples/blog/src/main.ts`
- Create: `examples/blog/src/routes.ts`
- Create: `examples/blog/src/app.ts`
- Create: `examples/blog/src/layout.ts`
- Create: `examples/blog/src/home.ts`
- Create: `examples/blog/src/post.ts`
- Create: `examples/blog/src/about.ts`
- Create: `examples/blog/src/not-found.ts`

- [ ] **Step 1: `examples/blog/package.json`**

```json
{
  "name": "@flint/example-blog",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "esbuild src/main.ts --bundle --format=esm --outfile=dist/main.js --sourcemap"
  },
  "dependencies": {
    "@flint/core": "workspace:*",
    "@flint/router": "workspace:*"
  }
}
```

- [ ] **Step 2: `examples/blog/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Flint Blog</title>
  <style>
    ::view-transition-old(root), ::view-transition-new(root) {
      animation-duration: 0.2s;
    }
  </style>
</head>
<body>
  <app-root></app-root>
  <script type="module" src="./dist/main.js"></script>
</body>
</html>
```

- [ ] **Step 3: `examples/blog/src/home.ts`**

```ts
import { Component, html, css, define } from '@flint/core';

export class HomePage extends Component {
  static override tagName = 'home-page';
  static override styles = css`
    :host { display: block; padding: 16px; }
    ul { list-style: none; padding: 0; }
    li { margin: 8px 0; }
  `;
  protected override render() {
    return html`
      <h1>Posts</h1>
      <ul>
        <li><router-link to="/post/1">First post</router-link></li>
        <li><router-link to="/post/2">Second post</router-link></li>
        <li><router-link to="/post/3">Third post</router-link></li>
      </ul>
    `;
  }
}
define(HomePage);
export default HomePage;
```

- [ ] **Step 4: `examples/blog/src/post.ts`**

```ts
import { Component, html, css, define } from '@flint/core';
import { RouteContext, RouterContext } from '@flint/router';

const POSTS: Record<string, { title: string; body: string }> = {
  '1': { title: 'First post', body: 'Hello world.' },
  '2': { title: 'Second post', body: 'Routing works!' },
  '3': { title: 'Third post', body: 'Nested + lazy + transitions.' }
};

export class PostPage extends Component {
  static override tagName = 'post-page';
  static override styles = css`:host { display: block; padding: 16px; }`;
  route = this.useContext(RouteContext);
  router = this.useContext(RouterContext);

  protected override render() {
    return html`
      ${() => {
        const id = this.route.value.params.id ?? '';
        const post = POSTS[id];
        if (!post) return html`<p>Post not found.</p>`;
        return html`
          <h1>${post.title}</h1>
          <p>${post.body}</p>
          <button @click=${() => this.router.value.push({ name: 'home' })}>Back home</button>
        `;
      }}
    `;
  }
}
define(PostPage);
export default PostPage;
```

- [ ] **Step 5: `examples/blog/src/about.ts`**

```ts
import { Component, html, css, define } from '@flint/core';

export class AboutPage extends Component {
  static override tagName = 'about-page';
  static override styles = css`:host { display: block; padding: 16px; }`;
  protected override render() {
    return html`<h1>About</h1><p>Demo of Flint Router.</p>`;
  }
}
define(AboutPage);
export default AboutPage;
```

- [ ] **Step 6: `examples/blog/src/not-found.ts`**

```ts
import { Component, html, css, define } from '@flint/core';

export class NotFoundPage extends Component {
  static override tagName = 'not-found-page';
  static override styles = css`:host { display: block; padding: 16px; }`;
  protected override render() {
    return html`<h1>404</h1><p>Not found.</p>`;
  }
}
define(NotFoundPage);
export default NotFoundPage;
```

- [ ] **Step 7: `examples/blog/src/layout.ts`**

```ts
import { Component, html, css, define } from '@flint/core';

export class BlogLayout extends Component {
  static override tagName = 'blog-layout';
  static override styles = css`
    :host { display: block; max-width: 720px; margin: 0 auto; font-family: system-ui, sans-serif; }
    nav { display: flex; gap: 16px; padding: 16px; border-bottom: 1px solid #ddd; }
    nav a { text-decoration: none; color: #06c; }
    nav a.active { font-weight: bold; text-decoration: underline; }
    footer { padding: 16px; color: #888; border-top: 1px solid #eee; }
  `;
  protected override render() {
    return html`
      <nav>
        <router-link to="/" exact active-class="active">Home</router-link>
        <router-link to="/about" active-class="active">About</router-link>
      </nav>
      <main>
        <router-outlet></router-outlet>
      </main>
      <footer>Built with Flint.</footer>
    `;
  }
}
define(BlogLayout);
export default BlogLayout;
```

- [ ] **Step 8: `examples/blog/src/routes.ts`**

```ts
import type { RouteRecord } from '@flint/router';

export const routes: RouteRecord[] = [
  {
    path: '/',
    component: () => import('./layout.js'),
    children: [
      { path: '', name: 'home', component: () => import('./home.js') },
      { path: 'about', name: 'about', component: () => import('./about.js') },
      { path: 'post/:id', name: 'post', component: () => import('./post.js') }
    ]
  },
  { path: '*', name: '404', component: () => import('./not-found.js') }
];
```

- [ ] **Step 9: `examples/blog/src/app.ts`**

```ts
import { Component, html, define } from '@flint/core';
import { RouterContext, RouteContext, type Router } from '@flint/router';

export class App extends Component {
  static override tagName = 'app-root';
  router!: Router;

  protected override onMount(): void {
    this.provide(RouterContext, this.router);
    this.provide(RouteContext, this.router.route);
  }

  protected override render() {
    return html`<router-outlet></router-outlet>`;
  }
}
define(App);
```

- [ ] **Step 10: `examples/blog/src/main.ts`**

```ts
import { createRouter } from '@flint/router';
import { App } from './app.js';
import { routes } from './routes.js';

const router = createRouter(routes);

const app = document.querySelector('app-root') as App;
app.router = router;
```

- [ ] **Step 11: Build and verify by hand**

```
pnpm install
pnpm --filter @flint/core build
pnpm --filter @flint/router build
pnpm --filter @flint/example-blog build
```

Expected: succeeds.

Open `examples/blog/index.html` in a browser. Verify:
- Home shows posts list.
- Click "First post" — URL is `/post/1`, page shows "First post" content.
- Click "Back home" — back to home.
- Browser back/forward — works.
- Click "About" — `/about` navigates.
- Visit `/wrong-url` — 404 shown.
- View transitions visible in Chromium (subtle fade).

- [ ] **Step 12: Commit**

```
git add examples/blog
git commit -m "$(cat <<'EOF'
feat(examples): blog mini-app with nested routes, lazy loading, links, 404

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 15: E2E + roadmap update

**Files:**
- Create: `packages/router/playwright.config.ts`
- Create: `packages/router/e2e/blog.spec.ts`
- Modify: `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`
- Modify: `docs/superpowers/specs/2026-04-27-stage-3-router-design.md`

- [ ] **Step 1: Create `packages/router/playwright.config.ts`**

```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://127.0.0.1:5174' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox',  use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit',   use: { ...devices['Desktop Safari'] } }
  ],
  webServer: {
    command: 'pnpm --filter @flint/example-blog build && npx http-server ../../examples/blog -p 5174 -s',
    port: 5174,
    reuseExistingServer: true,
    timeout: 60_000
  }
});
```

- [ ] **Step 2: Create `packages/router/e2e/blog.spec.ts`**

```ts
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('home renders posts list', async ({ page }) => {
  await expect(page.locator('app-root home-page h1')).toHaveText('Posts');
});

test('clicking a post navigates and shows post content', async ({ page }) => {
  await page.locator('home-page router-link[to="/post/1"] a').click();
  await expect(page).toHaveURL(/\/post\/1$/);
  await expect(page.locator('post-page h1')).toHaveText('First post');
});

test('back button returns to home', async ({ page }) => {
  await page.locator('home-page router-link[to="/post/2"] a').click();
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('home-page h1')).toBeVisible();
});

test('catch-all renders 404', async ({ page }) => {
  await page.goto('/this/does/not/exist');
  await expect(page.locator('not-found-page h1')).toHaveText('404');
});

test('about link active-class applied on /about', async ({ page }) => {
  await page.locator('blog-layout router-link[to="/about"] a').click();
  const cls = await page.locator('blog-layout router-link[to="/about"] a').getAttribute('class');
  expect(cls).toContain('active');
});
```

- [ ] **Step 3: Run e2e**

```
pnpm --filter @flint/router test:e2e
```

Expected: 5 tests × 3 browsers = **15 PASS**.

- [ ] **Step 4: Update Stage 3 spec status**

Append to `docs/superpowers/specs/2026-04-27-stage-3-router-design.md` after "Критерии готовности этапа":

```markdown

## Статус выполнения

✅ `@flint/router` реализован: nested routes, lazy loading, reactive params/query, History API, view transitions, scroll restoration, guards (beforeEach/beforeEnter/afterEach), `<router-link>`, 404.

✅ Mini-blog (`examples/blog/`) работает: home + post/:id + about + 404, lazy chunks per route, view transitions в Chromium, scroll restoration, deep linking refresh, browser back/forward.

✅ Все Stage 1+2 тесты остаются зелёными. Stage 3 добавил ~30 unit + 5 e2e × 3 браузера = 15 e2e.

✅ Бюджет `@flint/router`: <ИЗМЕРЕННЫЙ_РАЗМЕР> КБ min+gzip (бюджет 4 КБ). *(Подставить фактическое из `pnpm size`.)*

✅ Cross-browser e2e (Chromium + Firefox + WebKit) проходит на blog example.
```

- [ ] **Step 5: Update roadmap**

In `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`, find Этап 3, add status line:

```markdown

**Статус:** ✅ Завершён 2026-04-27. См. `docs/superpowers/specs/2026-04-27-stage-3-router-design.md`. Бюджет обновлён с +3 КБ на ≤ 4 КБ — полный набор инструментов (включая view transitions, scroll restoration, guards, `<router-link>`, 404) не вмещался в 3 КБ. Фактический размер: <ИЗМЕРЕННЫЙ>.
```

- [ ] **Step 6: Commit**

```
git add packages/router/playwright.config.ts packages/router/e2e docs/
git commit -m "$(cat <<'EOF'
test(router): playwright e2e for blog example; Stage 3 status update

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Self-Review Notes

**Spec coverage check:**

| Spec section | Tasks |
|---|---|
| API: createRouter, Router class | 4, 5 |
| API: Route, RouteRecord, RouteLocation | 2 |
| API: navigation methods (push/replace/back/forward/go) | 5 |
| API: guards (beforeEach/beforeEnter/afterEach) | 7 |
| API: `<router-outlet>` | 10 |
| API: `<router-link>` | 11 |
| Internal: path matcher | 3 |
| Internal: navigation flow | 5, 6, 7 |
| Internal: history wrapper | 4 |
| Internal: lazy loading | 6 |
| Internal: view transitions | 8 |
| Internal: scroll restoration | 9 |
| Internal: outlet depth tracking | 10 |
| Public exports | 12 |
| Bundle budget | 13 |
| Mini-blog example | 14 |
| E2E + status | 15 |

No spec section uncovered.

## Open Questions Carried Forward

- **Initial render race:** outlet may show empty until lazy components resolve on first paint. Acceptable; documented.
- **Promise rejection from guards:** if `beforeEach` throws, currently `push` returns rejected Promise — same as Vue Router. Documented in spec status.
- **`<router-link>` self-navigation:** clicking a link to current route currently calls push (no-op-ish). Acceptable in v1.
- **Type safety for named routes:** runtime check only; TS-level routes-as-const helper deferred.
- **Lazy load failure UI:** current behavior is `cancelled`; better error UX deferred to Stage 5 with `resource()`.
