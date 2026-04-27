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

  private add(text: string): void {
    this.todos.value = [...this.todos.peek(), { id: this.#nextId++, text, done: false }];
  }
  private toggle(id: number): void {
    this.todos.value = this.todos.peek().map(t => t.id === id ? { ...t, done: !t.done } : t);
  }
  private removeItem(id: number): void {
    this.todos.value = this.todos.peek().filter(t => t.id !== id);
  }
  private clearCompleted(): void {
    this.todos.value = this.todos.peek().filter(t => !t.done);
  }
  private remaining(): number {
    return this.todos.value.filter(t => !t.done).length;
  }

  protected override render() {
    return html`
      <h1>todos</h1>

      <todo-input
        @add=${(e: Event) => this.add((e as CustomEvent<string>).detail)}
      ></todo-input>

      <todo-list
        .todos=${this.todos}
        .filter=${this.filter}
        @toggle=${(e: Event) => this.toggle((e as CustomEvent<number>).detail)}
        @remove=${(e: Event) => this.removeItem((e as CustomEvent<number>).detail)}
      ></todo-list>

      <footer>
        <span>${() => `${this.remaining()} item(s) left`}</span>
        <todo-filter
          @change=${(e: Event) => this.filter.value = (e as CustomEvent<Filter>).detail}
        ></todo-filter>
        <button @click=${() => this.clearCompleted()}>Clear completed</button>
      </footer>
    `;
  }
}
define(TodoApp);
