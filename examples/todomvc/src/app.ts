import { signal, html, css, inject } from '@flint/core';
import { Component, FlintElement, bootstrap } from '@flint/element';
import type { Todo, Filter } from './types.js';
import { TodoInput } from './todo-input.js';
import { TodoList } from './todo-list.js';
import { TodoFilter } from './todo-filter.js';
import { ThemeToggle } from './theme-toggle.js';
import { ThemeService } from './services/theme.service.js';

@Component({
  selector: 'todo-app',
  styles: css`
    :host { display: block; max-width: 480px; margin: 32px auto; font-family: system-ui, sans-serif; }
    div[data-theme] { padding: 16px; border-radius: 4px; transition: background 0.2s, color 0.2s; }
    div[data-theme="light"] { background: #fff; color: #222; }
    div[data-theme="dark"]  { background: #222; color: #eee; }
    h1 { font-size: 64px; color: #c00; opacity: 0.2; margin: 0 0 16px; }
    footer { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; gap: 8px; }
  `,
  providers: [ThemeService],
  imports: [TodoInput, TodoList, TodoFilter, ThemeToggle],
})
export class TodoApp extends FlintElement {
  todos  = signal<Todo[]>([]);
  filter = signal<Filter>('all');
  #theme = inject(ThemeService);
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

  render() {
    return html`
      <div data-theme=${() => this.#theme.theme.value}>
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

bootstrap(TodoApp);
