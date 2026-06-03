import { describe, it, expect, beforeEach } from 'vitest';
import { html, setCurrentInjector, getRootInjector, ensureRegistered } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { createRouter } from '../src/create-router.js';
import { RouterLink } from '../src/router-link.js';
import type { RouteRecord } from '../src/types.js';

// Microtask drain helper for any code that schedules via queueMicrotask
// (e.g. derived effects).
function flushMicrotasks(): Promise<void> {
  return new Promise(r => queueMicrotask(() => r(undefined)));
}

@Component({ selector: 'stub-page-link', shadow: 'none' })
class StubPage extends FlintElement {
  render() { return html`<span></span>`; }
}

// Explicit registration: no auto-define on import. Tests below construct
// these classes via document.createElement(selector).
ensureRegistered(RouterLink);
ensureRegistered(StubPage);

const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: StubPage },
  { path: '/about', name: 'about', component: StubPage },
];

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
  history.replaceState({}, '', '/');
});

describe('<router-link>', () => {
  it('renders <a> with proper href', async () => {
    const router = createRouter(routes);
    await router.push('/');

    await flushMicrotasks();

    @Component({ selector: 'app-root-link-1', shadow: 'open' })
    class App extends FlintElement {
      render() { return html`<router-link to="/about">About</router-link>`; }
    }
    ensureRegistered(App);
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
    await router.push('/');

    await flushMicrotasks();

    @Component({ selector: 'app-root-link-2', shadow: 'open' })
    class App extends FlintElement {
      render() { return html`<router-link to="/about">About</router-link>`; }
    }
    ensureRegistered(App);
    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();

    const a = el.shadowRoot!.querySelector('router-link')!.shadowRoot!.querySelector('a')!;
    a.click();
    await Promise.resolve();
    expect(router.route.peek().path).toBe('/about');
    el.remove();
  });

  it('applies active-class when route matches', async () => {
    const router = createRouter(routes);
    await router.push('/about');

    await flushMicrotasks();

    @Component({ selector: 'app-root-link-3', shadow: 'open' })
    class App extends FlintElement {
      render() { return html`<router-link to="/about" active-class="active">About</router-link>`; }
    }
    ensureRegistered(App);
    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();

    const a = el.shadowRoot!.querySelector('router-link')!.shadowRoot!.querySelector('a')!;
    expect(a.getAttribute('class')).toBe('active');
    el.remove();
  });

  it('does not apply active-class when route does not match', async () => {
    const router = createRouter(routes);
    await router.push('/');

    await flushMicrotasks();

    @Component({ selector: 'app-root-link-4', shadow: 'open' })
    class App extends FlintElement {
      render() { return html`<router-link to="/about" active-class="active">About</router-link>`; }
    }
    ensureRegistered(App);
    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();

    const a = el.shadowRoot!.querySelector('router-link')!.shadowRoot!.querySelector('a')!;
    expect(a.getAttribute('class') ?? '').toBe('');
    el.remove();
  });
});
