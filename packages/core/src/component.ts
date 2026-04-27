import type { TemplateResult } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { effect } from './signal.js';
import { disposePart } from './parts.js';

export abstract class Component extends HTMLElement {
  static tagName: string;
  static styles?: CSSStyleSheet | CSSStyleSheet[];

  protected mounted: MountedTemplate | null = null;
  protected disposers: Array<() => void> = [];

  connectedCallback(): void {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      const styles = (this.constructor as typeof Component).styles;
      if (styles) {
        this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
      }
    }
    if (!this.mounted) {
      this.mounted = mount(this.shadowRoot!, this.render());
    }
    this.onMount();
  }

  disconnectedCallback(): void {
    for (const d of this.disposers.splice(0)) d();
    if (this.mounted) {
      for (const p of this.mounted.parts) disposePart(p);
      this.mounted = null;
    }
    if (this.shadowRoot) {
      while (this.shadowRoot.firstChild) this.shadowRoot.firstChild.remove();
    }
    this.onUnmount();
  }

  protected abstract render(): TemplateResult;
  protected onMount(): void {}
  protected onUnmount(): void {}

  protected effect(fn: () => void): void {
    this.disposers.push(effect(fn));
  }
}
