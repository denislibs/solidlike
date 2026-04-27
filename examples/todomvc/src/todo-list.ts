import { Component, signal, html, css, define } from '@flint/core';
import type { Todo, Filter } from './types.js';
import './todo-item.js';

export class TodoList extends Component {
  static override tagName = 'todo-list';
  static override styles = css`
    :host { display: block; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { padding: 4px 0; border-bottom: 1px solid #eee; }
  `;
  todos = signal<Todo[]>([], { type: Object });
  filter = signal<Filter>('all', { type: String });

  private filtered() {
    const all = this.todos.value;
    const f = this.filter.value;
    return f === 'all' ? all : f === 'active' ? all.filter(t => !t.done) : all.filter(t => t.done);
  }

  protected override render() {
    return html`
      <ul>
        ${() => this.filtered().map(t => html`
          <li>
            <todo-item key=${t.id} .id=${t.id} .text=${t.text} .done=${t.done}>
              <button @click=${() => this.dispatchEvent(new CustomEvent('remove', { detail: t.id, bubbles: true, composed: true }))}>×</button>
            </todo-item>
          </li>`)}
      </ul>`;
  }
}
define(TodoList);
