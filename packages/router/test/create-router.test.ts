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
