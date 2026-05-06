import { Component, FlintElement, html, css } from '@flint/core';
import { ThemeContext } from './contexts.js';

@Component({
  selector: 'theme-toggle',
  styles: css`
    :host { display: inline-block; }
    button { padding: 4px 8px; cursor: pointer; }
  `,
})
export class ThemeToggle extends FlintElement {
  theme = this.useContext(ThemeContext);

  private toggle(): void {
    const next = this.theme.value.theme === 'light' ? 'dark' : 'light';
    this.theme.value = { theme: next };
  }

  protected override render() {
    return html`<button @click=${() => this.toggle()}>${() => `theme: ${this.theme.value.theme}`}</button>`;
  }
}
