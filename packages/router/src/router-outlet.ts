import { html, untrack, inject, getComponentSelector, effect } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { OutletDepth } from './outlet-depth.js';
import { RouterService } from './router-service.js';

@Component({
  selector: 'router-outlet',
  shadow: 'none',
  providers: [
    {
      provide: OutletDepth,
      useFactory: () => {
        const parent = inject(OutletDepth, { optional: true, skipSelf: true });
        return new OutletDepth((parent?.value ?? -1) + 1);
      },
    },
  ],
})
export class RouterOutlet extends FlintElement implements OnMount {
  #router = inject(RouterService);
  #depth = inject(OutletDepth);
  #currentChild: Element | null = null;

  onMount(): void {
    const d = this.#depth.value;
    effect(() => {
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

  render() { return html`<slot></slot>`; }
}
