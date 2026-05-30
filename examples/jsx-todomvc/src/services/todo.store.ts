import { derived } from '@flint/core';
import { lsSignal } from '@flint/utils';
import type { Todo, Filter } from '../types.js';

/**
 * Single source of truth for the todo list. Persists to localStorage via
 * `lsSignal` from @flint/utils.
 *
 * Animation note: the store is intentionally animation-free. UI animations
 * live in the components themselves — `<todo-item>` runs an enter animation
 * in `onMount`, and `<todo-list>` uses `flipList` from @flint/animations to
 * smoothly reflow neighbours when items get removed.
 */
export class TodoStore {
  todos = lsSignal<Todo[]>('flint-jsx-todomvc:todos', []);
  filter = lsSignal<Filter>('flint-jsx-todomvc:filter', 'all');

  // Restore the next-id counter from the persisted list so reload doesn't
  // collide ids.
  #nextId = Math.max(0, ...this.todos.peek().map(t => t.id)) + 1;

  // ── Derived counts ───────────────────────────────────────────────────────
  total = derived(() => this.todos.value.length);
  completed = derived(() => this.todos.value.filter(t => t.done).length);
  remaining = derived(() => this.todos.value.filter(t => !t.done).length);
  hasCompleted = derived(() => this.completed.value > 0);
  allDone = derived(() => this.total.value > 0 && this.remaining.value === 0);

  /** Items matching the current filter. */
  visible = derived(() => {
    const all = this.todos.value;
    switch (this.filter.value) {
      case 'active':    return all.filter(t => !t.done);
      case 'completed': return all.filter(t => t.done);
      default:          return all;
    }
  });

  // ── Mutations ────────────────────────────────────────────────────────────

  add(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.todos.value = [
      ...this.todos.peek(),
      { id: this.#nextId++, text: trimmed, done: false },
    ];
  }

  remove(id: number): void {
    this.todos.value = this.todos.peek().filter(t => t.id !== id);
  }

  toggle(id: number): void {
    this.todos.value = this.todos.peek().map(t =>
      t.id === id ? { ...t, done: !t.done } : t,
    );
  }

  /** Flip every item to either all-done or all-undone in one stroke. */
  toggleAll(): void {
    const list = this.todos.peek();
    const target = !list.every(t => t.done);
    this.todos.value = list.map(t => (t.done === target ? t : { ...t, done: target }));
  }

  editText(id: number, text: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
      this.remove(id);
      return;
    }
    this.todos.value = this.todos.peek().map(t =>
      t.id === id ? { ...t, text: trimmed } : t,
    );
  }

  clearCompleted(): void {
    this.todos.value = this.todos.peek().filter(t => !t.done);
  }

  setFilter(filter: Filter): void {
    this.filter.value = filter;
  }
}
