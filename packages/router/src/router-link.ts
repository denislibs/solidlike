import { Component, html, signal } from '@flint/core';
import { RouterContext, RouteContext } from './contexts.js';
import type { RouteLocation } from './types.js';

export class RouterLink extends Component {
  static override tagName = 'router-link';

  to = signal<string | RouteLocation>('');
  replace = signal(false);
  exact = signal(false);
  activeClass = signal('');

  router = this.useContext(RouterContext);
  route = this.useContext(RouteContext);

  protected override render() {
    const computeHref = () => {
      const r = this.router.value;
      if (!r) return '#';
      const resolved = r.resolve(this.to.value);
      return resolved?.fullPath ?? '#';
    };

    const computeClass = () => {
      const r = this.router.value;
      if (!r || !this.activeClass.value) return '';
      const target = r.resolve(this.to.value);
      if (!target) return '';
      const current = this.route.value?.path ?? '';
      const matches = this.exact.value
        ? current === target.path
        : current.startsWith(target.path);
      return matches ? this.activeClass.value : '';
    };

    const onClick = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      const r = this.router.value;
      if (!r) return;
      if (this.replace.value) void r.replace(this.to.value);
      else void r.push(this.to.value);
    };

    return html`
      <a
        href=${computeHref}
        class=${computeClass}
        @click=${onClick}
      ><slot></slot></a>
    `;
  }
}
