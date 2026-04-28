import { Component, signal, html, css, define } from '@flint/core';
import type { Todo, Filter } from './types.js';
import './todo-input.js';
import './todo-list.js';
import './todo-filter.js';
import './theme-toggle.js';
import { ThemeContext, type Theme } from './contexts.js';

export class TodoApp extends Component {
  static override tagName = 'todo-app';
  static override styles = css`
    :host { display: block; max-width: 480px; margin: 32px auto; font-family: system-ui, sans-serif; }
    div[data-theme] { padding: 16px; border-radius: 4px; transition: background 0.2s, color 0.2s; }
    div[data-theme="light"] { background: #fff; color: #222; }
    div[data-theme="dark"]  { background: #222; color: #eee; }
    h1 { font-size: 64px; color: #c00; opacity: 0.2; margin: 0 0 16px; }
    footer { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; gap: 8px; }
  `;
  todos  = signal<Todo[]>([]);
  filter = signal<Filter>('all');
  themeCtx = signal<Theme>({ theme: 'light' });
  #nextId = 1;

  protected override onMount(): void {
    this.provide(ThemeContext, this.themeCtx);
  }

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
      <div data-theme=${() => this.themeCtx.value.theme}>
        <h1>todos ${() => this.todos.value.length} items</h1>

        <todo-input
          @add=${(e: CustomEvent<string>) => this.add(e.detail)}
        ></todo-input>

        <todo-list
          .todos=${this.todos}
          .filter=${this.filter}
          @toggle=${(e: CustomEvent<number>) => this.toggle(e.detail)}
          @remove=${(e: CustomEvent<number>) => this.removeItem(e.detail)}
        ></todo-list>

        <footer>
          <span>${() => `${this.remaining()} item(s) left`}</span>
          <todo-filter
            @change=${(e: CustomEvent<Filter>) => this.filter.value = e.detail}
          ></todo-filter>
          <theme-toggle></theme-toggle>
          <button @click=${() => this.clearCompleted()}>Clear completed</button>
        </footer>
      </div>
    `;
  }
}
define(TodoApp);
