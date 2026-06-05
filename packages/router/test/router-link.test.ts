import { describe, it, expect, beforeEach } from 'vitest';
import { render, getRootInjector, setCurrentInjector } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterLink } from '../src/router-link.js';
import type { RouteRecord } from '../src/types.js';

// RouterLink is a function component since the no-custom-elements rewrite.
// Mounting goes through render() — no shadow DOM, no @Component decorator.

function flushMicrotasks(): Promise<void> {
  return new Promise(r => queueMicrotask(() => r(undefined)));
}

const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: () => document.createElement('div') },
  { path: '/about', name: 'about', component: () => document.createElement('div') },
];

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
  history.replaceState({}, '', '/');
});

describe('RouterLink (function component)', () => {
  it('renders an <a> with the resolved href', async () => {
    const router = createRouter(routes);
    await router.push('/');
    await flushMicrotasks();

    const host = document.createElement('div');
    render(() => RouterLink({ to: '/about', children: document.createTextNode('About') }), host);
    const a = host.querySelector('a')!;
    expect(a).toBeTruthy();
    expect(a.getAttribute('href')).toBe('/about');
    expect(a.textContent).toBe('About');
  });

  it('intercepts a plain left-click and calls router.push', async () => {
    const router = createRouter(routes);
    await router.push('/');
    await flushMicrotasks();

    const host = document.createElement('div');
    render(() => RouterLink({ to: '/about' }), host);
    const a = host.querySelector('a')!;
    a.click();
    await flushMicrotasks();
    expect(router.route.peek().path).toBe('/about');
  });

  it('uses router.replace when `replace` prop is true', async () => {
    const router = createRouter(routes);
    await router.push('/');
    await flushMicrotasks();

    let replaceCalled = false;
    const originalReplace = router.replace.bind(router);
    router.replace = (to: unknown) => {
      replaceCalled = true;
      return originalReplace(to as Parameters<typeof originalReplace>[0]);
    };

    const host = document.createElement('div');
    render(() => RouterLink({ to: '/about', replace: true }), host);
    host.querySelector('a')!.click();
    await flushMicrotasks();
    expect(replaceCalled).toBe(true);
  });

  it('applies activeClass when the current path matches `to`', async () => {
    const router = createRouter(routes);
    await router.push('/about');
    await flushMicrotasks();

    const host = document.createElement('div');
    render(() => RouterLink({ to: '/about', activeClass: 'is-active' }), host);
    await flushMicrotasks();
    expect(host.querySelector('a')!.className).toBe('is-active');
  });

  it('omits activeClass when path does not match', async () => {
    const router = createRouter(routes);
    await router.push('/');
    await flushMicrotasks();

    const host = document.createElement('div');
    render(() => RouterLink({ to: '/about', activeClass: 'is-active' }), host);
    await flushMicrotasks();
    expect(host.querySelector('a')!.className).toBe('');
  });
});
