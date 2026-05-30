import { Component, FlintElement, derived, inject, Show } from '@flint/core';
import type { Filter } from './types.js';
import { TodoInput } from './todo-input.js';
import { TodoList } from './todo-list.js';
import { TodoFilter } from './todo-filter.js';
import { ThemeToggle } from './theme-toggle.js';
import { TodoStore } from './services/todo.store.js';
import { ThemeService } from './services/theme.service.js';
import classes from './app.module.css';

@Component({
  selector: 'todo-app',
  shadow: 'none',
  providers: [TodoStore, ThemeService],
  imports: [TodoInput, TodoList, TodoFilter, ThemeToggle],
})
export class TodoApp extends FlintElement {
  #store = inject(TodoStore);

  #remainingLabel = derived(() => {
    const n = this.#store.remaining.value;
    return `${n} item${n === 1 ? '' : 's'} left`;
  });
  #hasItems = derived(() => this.#store.total.value > 0);
  #nothingToClear = derived(() => !this.#store.hasCompleted.value);
  // The store's `filter` lives on a `store()` proxy — wrap a derived around
  // the read so we can pass a Signal to <todo-filter>'s input prop.
  #filter = derived(() => this.#store.state.filter);

  render() {
    return (
      <main class={classes.app!}>
        <h1 class={classes.title!}>todos</h1>

        <todo-input onAdd={(e: CustomEvent<string>) => this.#store.add(e.detail)} />

        <Show when={this.#hasItems}>
          {() => (
            <div class={classes.toolbar!}>
              <label class={classes.toggleAllLabel!}>
                <input
                  type="checkbox"
                  class={classes.toggleAll!}
                  checked={this.#store.allDone}
                  onChange={() => this.#store.toggleAll()}
                />
                <span>Mark all complete</span>
              </label>
              <span class={classes.spacer!} />
              <span class={classes.count!}>{this.#remainingLabel}</span>
            </div>
          )}
        </Show>

        <todo-list />

        <footer class={classes.footer!}>
          <todo-filter
            current={this.#filter}
            onFilterChanged={(e: CustomEvent<Filter>) => this.#store.setFilter(e.detail)}
          />

          <theme-toggle />

          <button
            type="button"
            class={classes.clear!}
            disabled={this.#nothingToClear}
            onClick={() => this.#store.clearCompleted()}
          >
            Clear completed
          </button>
        </footer>
      </main>
    );
  }
}
