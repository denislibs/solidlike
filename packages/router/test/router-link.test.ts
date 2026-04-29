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
