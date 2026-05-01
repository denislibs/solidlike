import { Component, html, define, signal, derived } from '@flint/core';
import { RouterContext, RouteContext, type Router } from '@flint/router';

// Router signal lives outside the class so it is NOT an instance field and
// therefore is NOT picked up by discoverReflected / attribute-reflection.
const _routerSig = signal<Router>(null!);

export class App extends Component {
  static override tagName = 'app-root';

  /** Written by main.ts after define(App). Works before or after onMount. */
  static setRouter(router: Router): void {
    _routerSig.value = router;
  }

  protected override onMount(): void {
    // Provide router signal — context consumers get the Router reactively.
    this.provide(RouterContext, _routerSig);
    // Derive Route reactively from _routerSig.
    const routeSig = derived(() => _routerSig.value?.route.value ?? null!);
    this.provide(RouteContext, routeSig);
  }

  protected override render() {
    return html`<router-outlet></router-outlet>`;
  }
}
define(App);
