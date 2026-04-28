import { Component, html, css, define } from '@flint/core';
import { ThemeContext } from './contexts.js';

export class ThemeToggle extends Component {
  static override tagName = 'theme-toggle';
  static override styles = css`
    :host { display: inline-block; }
    button { padding: 4px 8px; cursor: pointer; }
  `;
  theme = this.useContext(ThemeContext);

  private toggle(): void {
    const next = this.theme.value.theme === 'light' ? 'dark' : 'light';
    this.theme.value = { theme: next };
  }

  protected override render() {
    return html`<button @click=${() => this.toggle()}>${() => `theme: ${this.theme.value.theme}`}</button>`;
  }
}
define(ThemeToggle);
