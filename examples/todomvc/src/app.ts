import { Component, signal, html, css, define } from '@flint/core';
import type { Todo, Filter } from './types.js';
import './todo-input.js';
import './todo-list.js';
import './todo-filter.js';

export class TodoApp extends Component {
  static override tagName = 'todo-app';
  static override styles = css`
    :host { display: block; max-width: 480px; margin: 32px auto; font-family: system-ui, sans-serif; }
    h1 { font-size: 64px; color: #c00; opacity: 0.2; margin: 0 0 16px; }
    footer { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; }
  `;
  todos  = signal<Todo[]>([]);
  filter = signal<Filter>('all');
  #nextId = 1;

  protected override onMount(): void {
    this.shadowRoot!.addEventListener('add', (e) => {
      this.todos.value = [...this.todos.peek(), { id: this.#nextId++, text: (e as CustomEvent<string>).detail, done: false }];
    });
    this.shadowRoot!.addEventListener('toggle', (e) => {
      const id = (e as CustomEvent<number>).detail;
      this.todos.value = this.todos.peek().map(t => t.id === id ? { ...t, done: !t.done } : t);
    });
    this.shadowRoot!.addEventListener('remove', (e) => {
      const id = (e as CustomEvent<number>).detail;
      this.todos.value = this.todos.peek().filter(t => t.id !== id);
    });
    this.shadowRoot!.addEventListener('change', (e) => {
      this.filter.value = (e as CustomEvent<Filter>).detail;
    });
  }

  private remaining() { return this.todos.value.filter(t => !t.done).length; }

  protected override render() {
    return html`
      <h1>todos</h1>
      <todo-input></todo-input>
      <todo-list .todos=${this.todos} .filter=${this.filter}></todo-list>
      <footer>
        <span>${() => `${this.remaining()} item(s) left`}</span>
        <todo-filter></todo-filter>
        <button @click=${() => this.todos.value = this.todos.peek().filter(t => !t.done)}>Clear completed</button>
      </footer>`;
  }
}
define(TodoApp);
