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
    let resolved = false;
    void navP.then(() => { resolved = true; });
    await Promise.resolve();
    expect(resolved).toBe(false);

    resolveImport({ default: Stub });
    const result = await navP;
    expect(result).toBe('success');
    expect(r.route.peek().matched.at(-1)!._resolved).toBe(Stub);
  });
});

describe('isPending', () => {
  it('starts false and is set true while a navigation is in flight', async () => {
    let resolveImport: (mod: { default: typeof import('@flint/core').Component }) => void = () => {};
    const lazy: () => Promise<{ default: typeof import('@flint/core').Component }> =
      () => new Promise((resolve) => { resolveImport = resolve; });
    const r = createRouter([
      { path: '/', name: 'home', component: Stub },
      { path: '/lazy', name: 'lazy', component: lazy },
    ]);
    expect(r.isPending.peek()).toBe(false);
    const navP = r.push('/lazy');
    expect(r.isPending.peek()).toBe(true);
    resolveImport({ default: Stub });
    await navP;
    expect(r.isPending.peek()).toBe(false);
  });

  it('stays true across redirect chains', async () => {
    const r = createRouter([
      { path: '/', name: 'home', component: Stub },
      { path: '/a', name: 'a', component: Stub, beforeEnter: () => '/b' },
      { path: '/b', name: 'b', component: Stub },
    ]);
    const states: boolean[] = [];
    r.isPending.subscribe(v => states.push(v));
    await r.push('/a');
    // Pending toggled true once at start, false once at end.
    expect(states).toEqual([true, false]);
  });
});
