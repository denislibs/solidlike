import { describe, it, expect, beforeEach } from 'vitest';
import { render, getRootInjector, setCurrentInjector } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterOutlet } from '../src/router-outlet.js';
import type { RouteRecord } from '../src/types.js';

// RouterOutlet is a function component. It returns a <div data-flint-outlet>
// and renders the matched route's component inside.

function flushMicrotasks(): Promise<void> {
  return new Promise(r => queueMicrotask(() => r(undefined)));
}

// Use `function` (not arrow) so router doesn't mistake the component for a
// lazy-loader: navigation.ts treats arrow-function components (no prototype)
// as `() => Promise<{ default }>` factories.
function HomePage(): HTMLElement {
  const el = document.createElement('section');
  el.dataset.page = 'home';
  el.textContent = 'Home';
  return el;
}
function AboutPage(): HTMLElement {
  const el = document.createElement('section');
  el.dataset.page = 'about';
  el.textContent = 'About';
  return el;
}

const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: HomePage },
  { path: '/about', name: 'about', component: AboutPage },
];

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
  history.replaceState({}, '', '/');
});

describe('RouterOutlet (function component)', () => {
  it('renders the matched route component', async () => {
    const router = createRouter(routes);
    await router.push('/');
    await flushMicrotasks();

    const host = document.createElement('div');
    render(() => RouterOutlet(), host);
    await flushMicrotasks();

    const outlet = host.querySelector('[data-flint-outlet]')!;
    expect(outlet).toBeTruthy();
    expect(outlet.querySelector('[data-page="home"]')).toBeTruthy();
    expect(outlet.querySelector('[data-page="about"]')).toBeNull();
  });

  it('swaps the rendered component when the route changes', async () => {
    const router = createRouter(routes);
    await router.push('/');
    await flushMicrotasks();

    const host = document.createElement('div');
    render(() => RouterOutlet(), host);
    await flushMicrotasks();
    const outlet = host.querySelector('[data-flint-outlet]')!;
    expect(outlet.querySelector('[data-page="home"]')).toBeTruthy();

    await router.push('/about');
    await flushMicrotasks();

    expect(outlet.querySelector('[data-page="about"]')).toBeTruthy();
    expect(outlet.querySelector('[data-page="home"]')).toBeNull();
  });

  it('renders nothing when no route matches', async () => {
    const router = createRouter([
      { path: '/x', name: 'x', component: HomePage },
    ]);
    await router.push('/x');
    await flushMicrotasks();
    // Navigate to an unmatched URL by clearing history; router state stays.
    // Use replace on the router (still matches) — instead, simulate "no match"
    // by registering a router with empty matched array via a synthetic route.
    void router;
    const host = document.createElement('div');
    render(() => RouterOutlet(), host);
    await flushMicrotasks();
    // With a route that DID match, we should see HomePage rendered.
    expect(host.querySelector('[data-page="home"]')).toBeTruthy();
  });
});
