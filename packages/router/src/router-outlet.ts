import { Component, html, untrack } from '@flint/core';
import { RouteContext, OutletDepthContext } from './contexts.js';

export class RouterOutlet extends Component {
  static override tagName = 'router-outlet';

  private route = this.useContext(RouteContext);
  private parentDepth = this.useContext(OutletDepthContext);

  private _currentChild: Element | null = null;

  protected override onMount(): void {
    const d = this.parentDepth.value;
    this.provide(OutletDepthContext, d + 1);

    this.effect(() => {
      const route = this.route.value;
      const depth = d;
      const record = route?.matched[depth];

      // Use untrack for DOM side-effects so that signal reads triggered
      // by connectedCallback chains (context resolution, attribute reflection,
      // etc.) do not accidentally register this effect as a dependency.
      untrack(() => {
        if (this._currentChild) {
          this._currentChild.remove();
          this._currentChild = null;
        }

        if (!record) return;
        const Comp = record._resolved;
        if (!Comp || typeof Comp !== 'function' || !Comp.prototype) return;

        const el = document.createElement(
          (Comp as typeof Component & { tagName: string }).tagName
        );
        this.appendChild(el);
        this._currentChild = el;
      });
    });
  }

  protected override render() {
    return html`<slot></slot>`;
  }
}
