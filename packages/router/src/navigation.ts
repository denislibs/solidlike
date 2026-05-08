import { matchRoute } from './match.js';
import { parseQuery, pushUrl, replaceUrl, stringifyQuery } from './history.js';
import { withViewTransition } from './view-transitions.js';
import { applyScroll } from './scroll.js';
import type {
  Route, RouteLocation, RouteRecord, NavigationResult, ScrollPosition
} from './types.js';
import type { Router } from './create-router.js';
import { ensureRegisteredDeep } from '@flint/core';
import type { Component } from '@flint/core';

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
  mode: 'push' | 'replace',
  redirected = false
): Promise<NavigationResult> {
  router._pendingStart();
  try {
    return await navigateImpl(router, to, mode, redirected);
  } finally {
    router._pendingEnd();
  }
}

async function navigateImpl(
  router: Router,
  to: string | RouteLocation,
  mode: 'push' | 'replace',
  redirected: boolean,
): Promise<NavigationResult> {
  const target = resolveLocation(router.routes, to);
  if (!target) return 'cancelled';
  const from = router.route.peek();

  // 1. Global beforeEach
  for (const guard of router._beforeEachHooks) {
    const result = await guard(target, from);
    if (result === false) return 'cancelled';
    if (typeof result === 'string' || (result && typeof result === 'object')) {
      await navigate(router, result, mode, true);
      return 'redirected';
    }
  }

  // 2. Per-route beforeEnter (only newly entering records)
  const fromMatchedSet = new Set(from.matched);
  const entering = target.matched.filter((r) => !fromMatchedSet.has(r));
  for (const record of entering) {
    if (record.beforeEnter) {
      const result = await record.beforeEnter(target, from);
      if (result === false) return 'cancelled';
      if (typeof result === 'string' || (result && typeof result === 'object')) {
        await navigate(router, result, mode, true);
        return 'redirected';
      }
    }
  }

  // 3. Lazy-load components in matched chain (sequential; parallel possible if needed)
  for (const record of target.matched) {
    if (record._resolved) continue;
    const comp = record.component;
    // Component class has a prototype property; lazy factory (arrow fn) does not.
    if (typeof comp === 'function' && !('prototype' in comp && (comp as { prototype: unknown }).prototype)) {
      try {
        const mod = await (comp as () => Promise<{ default: typeof Component }>)();
        record._resolved = mod.default;
      } catch {
        return 'cancelled';
      }
    } else {
      record._resolved = comp as typeof Component;
    }
    // Force-register the resolved component (and its imports). Route targets
    // aren't listed in any parent's `imports`, so we anchor them here at
    // resolve time. Idempotent — no-op if already registered.
    if (record._resolved) ensureRegisteredDeep(record._resolved);
  }

  // 4. Save current scroll on history.state so back-nav can restore it.
  const currentScroll: ScrollPosition = { top: window.scrollY, left: window.scrollX };
  const currentState = (history.state ?? {}) as { scroll?: ScrollPosition };
  history.replaceState({ ...currentState, scroll: currentScroll }, '');

  // 5. Commit wrapped in view transition
  const useTransition = router.options.viewTransitions !== false;
  await withViewTransition(() => {
    if (mode === 'push') pushUrl(target.fullPath);
    else replaceUrl(target.fullPath);
    router.route.value = target;
  }, useTransition);

  // 6. Scroll restoration
  applyScroll(target, from, null, router.options.scrollBehavior);

  // 7. afterEach
  for (const hook of router._afterEachHooks) {
    hook(target, from);
  }

  return redirected ? 'redirected' : 'success';
}
