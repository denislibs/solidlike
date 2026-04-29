import { Component, html, define } from '@flint/core';
import { RouterContext, RouteContext, type Router } from '@flint/router';

export class App extends Component {
  static override tagName = 'app-root';
  router!: Router;

  protected override onMount(): void {
    this.provide(RouterContext, this.router);
    this.provide(RouteContext, this.router.route);
  }

  protected override render() {
    return html`<router-outlet></router-outlet>`;
  }
}
define(App);
