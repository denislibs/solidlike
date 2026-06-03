import { html, inject } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import { RouterService } from './router-service.js';
import type { RouteLocation } from './types.js';

const linkStyles = new CSSStyleSheet();
linkStyles.replaceSync(`
  :host { display: inline; }
  a {
    color: inherit;
    text-decoration: inherit;
    cursor: pointer;
  }
`);

@Component({ selector: 'router-link', styles: linkStyles })
export class RouterLink extends FlintElement {
  to          = input<string | RouteLocation>('');
  replace     = input(false);
  exact       = input(false);
  activeClass = input('');

  #router = inject(RouterService);

  render() {
    const computeHref = () => {
      const resolved = this.#router.resolve(this.to.value);
      return resolved?.fullPath ?? '#';
    };
    const computeClass = () => {
      const ac = this.activeClass.value;
      if (!ac) return '';
      const target = this.#router.resolve(this.to.value);
      if (!target) return '';
      const current = this.#router.route.value?.path ?? '';
      const matches = this.exact.value ? current === target.path : current.startsWith(target.path);
      return matches ? ac : '';
    };
    const onClick = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (this.replace.value) void this.#router.replace(this.to.value);
      else void this.#router.push(this.to.value);
    };
    return html`
      <a href=${computeHref} class=${computeClass} @click=${onClick}><slot></slot></a>
    `;
  }
}
