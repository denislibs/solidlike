import { Component, signal, html, css, define } from '@flint/core';
import type { Filter } from './types.js';

export class TodoFilter extends Component {
  static override tagName = 'todo-filter';
  static override styles = css`
    :host { display: inline-flex; gap: 8px; }
    button[aria-pressed="true"] { font-weight: bold; text-decoration: underline; }
  `;
  current = signal<Filter>('all');

  private set(f: Filter) {
    this.current.value = f;
    this.dispatchEvent(new CustomEvent('change', { detail: f, bubbles: true, composed: true }));
  }

  protected override render() {
    return html`
      <button
        aria-pressed=${() => String(this.current.value === 'all')}
        @click=${() => this.set('all')}>All</button>
      <button
        aria-pressed=${() => String(this.current.value === 'active')}
        @click=${() => this.set('active')}>Active</button>
      <button
        aria-pressed=${() => String(this.current.value === 'completed')}
        @click=${() => this.set('completed')}>Completed</button>
    `;
  }
}
define(TodoFilter);
