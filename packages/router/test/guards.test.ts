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
    r.beforeEach(async () => { await Promise.resolve(); fired = true; return true; });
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
