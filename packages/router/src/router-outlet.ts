import { Component, FlintElement, html, untrack, inject, getComponentSelector } from '@flint/core';
import type { OnMount } from '@flint/core';
import { OutletDepthContext } from './contexts.js';
import { RouterService } from './router-service.js';

@Component({ selector: 'router-outlet', shadow: 'none' })
export class RouterOutlet extends FlintElement implements OnMount {
  #router = inject(RouterService);
  #parentDepth = this.useContext(OutletDepthContext);
  #currentChild: Element | null = null;

  onMount(): void {
    const d = this.#parentDepth.value;
    this.provide(OutletDepthContext, d + 1);

    this.effect(() => {
      const route = this.#router.route.value;
      const record = route?.matched[d];

      untrack(() => {
        if (this.#currentChild) {
          this.#currentChild.remove();
          this.#currentChild = null;
        }
        if (!record) return;
        const Comp = record._resolved;
        if (!Comp || typeof Comp !== 'function' || !Comp.prototype) return;
        const selector = getComponentSelector(Comp);
        if (!selector) return;
        const el = document.createElement(selector);
        this.appendChild(el);
        this.#currentChild = el;
      });
    });
  }

  render() {
    return html`<slot></slot>`;
  }
}
