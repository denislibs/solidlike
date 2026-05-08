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
  return p.replace(/^\//, '').replace(/\/$/, '').split('/').map(decodeSegment);
}

function decodeSegment(s: string): string {
  // Decode percent-encoded segment so params and literals are compared in the
  // same form. Falls back to the raw segment on malformed input.
  try { return decodeURIComponent(s); } catch { return s; }
}

function joinPath(parent: string, child: string): string {
  if (child === '') return parent;
  if (child.startsWith('/')) return child;
  return parent === '/' ? '/' + child : parent + '/' + child;
}

/**
 * `segments` is the remaining pathname segments to consume.
 * `isRelative` indicates that routes' paths should be matched relative-only
 * (not joined with a parentPath), used when recursing into children.
 */
function matchInChildren(
  routes: RouteRecord[],
  segments: string[],
  matchedSoFar: RouteRecord[],
  params: Record<string, string>,
  parentPath: string,
  isRelative = false
): MatchResult | null {
  for (const r of routes) {
    if (r.path === '*') continue;

    // Compute the segments that THIS route node consumes from `segments`.
    // When isRelative, r.path is matched relative to the remaining segments;
    // otherwise we build the full path and split it.
    let routeSegments: string[];
    if (isRelative) {
      routeSegments = splitPath(r.path);
    } else {
      const fullPath = joinPath(parentPath, r.path);
      routeSegments = splitPath(fullPath);
    }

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
            '',
            true  // children are now relative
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
