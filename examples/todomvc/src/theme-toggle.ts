import { html, css, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { ThemeService } from './services/theme.service.js';

@Component({
  selector: 'theme-toggle',
  styles: css`
    :host { display: inline-block; }
    button { padding: 4px 8px; cursor: pointer; }
  `,
})
export class ThemeToggle extends FlintElement {
  #theme = inject(ThemeService);

  protected override render() {
    return html`<button @click=${() => this.#theme.toggle()}>${() => `theme: ${this.#theme.theme.value}`}</button>`;
  }
}
