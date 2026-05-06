import { describe, it, expect, beforeEach } from 'vitest';
import { Component, FlintElement, html, setCurrentInjector, getRootInjector } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterOutlet } from '../src/router-outlet.js';
import type { RouteRecord } from '../src/types.js';

// Wait for @Component queueMicrotask registrations to complete
function flushMicrotasks(): Promise<void> {
  return new Promise(r => queueMicrotask(() => r(undefined)));
}

@Component({ selector: 'home-page-outlet', shadow: 'none' })
class HomePage extends FlintElement {
  render() { return html`<h1>Home</h1>`; }
}

@Component({ selector: 'about-page-outlet', shadow: 'none' })
class AboutPage extends FlintElement {
  render() { return html`<h1>About</h1>`; }
}

// Ensure router-outlet custom element is registered via its decorator
void RouterOutlet;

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

describe('<router-outlet>', () => {
  it('renders matched component', async () => {
    // createRouter registers RouterService via provideRoot so inject() works
    const router = createRouter(routes);
    await router.push('/'); // ensure initial _resolved is cached

    // Wait for @Component decorator microtasks (custom element registration)
    await flushMicrotasks();

    @Component({ selector: 'app-root-outlet-1', shadow: 'open' })
    class App extends FlintElement {
      render() { return html`<router-outlet></router-outlet>`; }
    }

    await flushMicrotasks();

    const el = new App();
    document.body.appendChild(el);
    // Wait for connectedCallback + effect to run
    await Promise.resolve();

    expect(el.shadowRoot!.querySelector('router-outlet')).toBeTruthy();
    const outlet = el.shadowRoot!.querySelector('router-outlet')!;
    expect(outlet.querySelector('home-page-outlet')).toBeTruthy();

    await router.push('/about');
    await Promise.resolve();
    expect(outlet.querySelector('about-page-outlet')).toBeTruthy();
    expect(outlet.querySelector('home-page-outlet')).toBeNull();

    el.remove();
  });
});
