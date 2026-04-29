import { describe, it, expect, beforeEach } from 'vitest';
import { Component, html, define } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterContext, RouteContext } from '../src/contexts.js';
import { RouterOutlet } from '../src/router-outlet.js';
import type { RouteRecord } from '../src/types.js';

class HomePage extends Component {
  static override tagName = 'home-page';
  protected override render() { return html`<h1>Home</h1>`; }
}
class AboutPage extends Component {
  static override tagName = 'about-page';
  protected override render() { return html`<h1>About</h1>`; }
}
define(HomePage);
define(AboutPage);
define(RouterOutlet);

const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: HomePage },
  { path: '/about', name: 'about', component: AboutPage }
];

beforeEach(() => { history.replaceState({}, '', '/'); });

describe('<router-outlet>', () => {
  it('renders matched component', async () => {
    const router = createRouter(routes);
    await router.push('/');  // ensure initial _resolved is cached

    class App extends Component {
      static override tagName = 'app-root-1';
      protected override onMount() {
        this.provide(RouterContext, router);
        this.provide(RouteContext, router.route);
      }
      protected override render() { return html`<router-outlet></router-outlet>`; }
    }
    define(App);

    const el = new App();
    document.body.appendChild(el);
    await Promise.resolve();
    expect(el.shadowRoot!.querySelector('home-page')).toBeTruthy();

    await router.push('/about');
    await Promise.resolve();
    expect(el.shadowRoot!.querySelector('about-page')).toBeTruthy();
    expect(el.shadowRoot!.querySelector('home-page')).toBeNull();

    el.remove();
  });
});
