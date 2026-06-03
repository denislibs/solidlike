import { signal, html, css } from '@flint/core';
import { Component, FlintElement, output } from '@flint/element';
import type { Filter } from './types.js';

@Component({
  selector: 'todo-filter',
  styles: css`
    :host { display: inline-flex; gap: 8px; }
    button[aria-pressed="true"] { font-weight: bold; text-decoration: underline; }
  `,
})
export class TodoFilter extends FlintElement {
  current = signal<Filter>('all');
  change = output<Filter>();

  private set(f: Filter) {
    this.current.value = f;
    this.change.emit(f);
  }

  render() {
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
