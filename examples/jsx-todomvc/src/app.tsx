import { derived, inject, Show } from '@flint/core';
import type { Filter } from './types.js';
import { TodoInput } from './todo-input.js';
import { TodoList } from './todo-list.js';
import { TodoFilter } from './todo-filter.js';
import { ThemeToggle } from './theme-toggle.js';
import { TodoStore } from './services/todo.store.js';
import classes from './app.module.css';

export const TodoApp = () => {
  const store = inject(TodoStore);

  const remainingLabel = derived(() => {
    const n = store.remaining.value;
    return `${n} item${n === 1 ? '' : 's'} left`;
  });
  const hasItems = derived(() => store.total.value > 0);
  const nothingToClear = derived(() => !store.hasCompleted.value);
  const filter = derived(() => store.state.filter);

  return (
    <main class={classes.app!}>
      <h1 class={classes.title!}>todos</h1>

      <TodoInput onAdd={(value: string) => store.add(value)} />

      <Show when={hasItems}>
        <div class={classes.toolbar!}>
          <label class={classes.toggleAllLabel!}>
            <input
              type="checkbox"
              class={classes.toggleAll!}
              checked={store.allDone}
              onChange={() => store.toggleAll()}
            />
            <span>Mark all complete</span>
          </label>
          <span class={classes.spacer!} />
          <span class={classes.count!}>{remainingLabel}</span>
        </div>
      </Show>

      <TodoList />

      <footer class={classes.footer!}>
        <TodoFilter
          current={filter.value}
          onFilterChanged={(f: Filter) => store.setFilter(f)}
        />

        <ThemeToggle />

        <button
          type="button"
          class={classes.clear!}
          disabled={nothingToClear}
          onClick={() => store.clearCompleted()}
        >
          Clear completed
        </button>
      </footer>
    </main>
  );
};
