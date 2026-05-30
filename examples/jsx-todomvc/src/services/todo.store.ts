import { derived, effect, store } from '@flint/core';
import type { Todo, Filter } from '../types.js';

interface State {
  todos: Todo[];
  filter: Filter;
}

const STORAGE_KEY = 'flint-jsx-todomvc:state';

function hydrate(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { todos: [], filter: 'all' };
    const parsed = JSON.parse(raw) as Partial<State>;
    return {
      todos: Array.isArray(parsed.todos) ? parsed.todos : [],
      filter: (parsed.filter ?? 'all') as Filter,
    };
  } catch {
    return { todos: [], filter: 'all' };
  }
}

/**
 * Single source of truth for the todo list, built on `store()` — a deep
 * reactive proxy. Mutations are written in mutation style:
 *
 *     this.state.todos.push({ id, text, done: false });
 *     this.state.filter = 'active';
 *
 * Reads inside any reactive context (effect / derived / template thunk)
 * track at the right granularity — neither `todos` nor `filter` triggers
 * the other's subscribers.
 *
 * Persistence is a single `effect` that snapshots `state` to localStorage
 * on every change; the store's per-key signals fire individually so this
 * effect re-runs at most once per microtask, batching multiple mutations.
 */
export class TodoStore {
  state = store<State>(hydrate());

  // Restore the next-id counter from persisted list so reload doesn't
  // collide ids.
  #nextId = Math.max(0, ...this.state.todos.map(t => t.id)) + 1;

  constructor() {
    // Persist on every change. `state.todos` is read deeply (length +
    // serialized items) and `state.filter` too — any mutation triggers.
    effect(() => {
      const snapshot: State = {
        todos: this.state.todos.map(t => ({ id: t.id, text: t.text, done: t.done })),
        filter: this.state.filter,
      };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)); }
      catch { /* QuotaExceeded etc. — ignore */ }
    });
  }

  // ── Derived counts ───────────────────────────────────────────────────────
  total = derived(() => this.state.todos.length);
  completed = derived(() => this.state.todos.filter(t => t.done).length);
  remaining = derived(() => this.state.todos.filter(t => !t.done).length);
  hasCompleted = derived(() => this.completed.value > 0);
  allDone = derived(() => this.total.value > 0 && this.remaining.value === 0);

  /** Items matching the current filter. */
  visible = derived(() => {
    const all = this.state.todos;
    switch (this.state.filter) {
      case 'active':    return all.filter(t => !t.done);
      case 'completed': return all.filter(t => t.done);
      default:          return [...all];   // copy so reconciler sees a new ref
    }
  });

  // ── Mutations (mutation-style via the proxy) ─────────────────────────────

  add(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.state.todos.push({ id: this.#nextId++, text: trimmed, done: false });
  }

  remove(id: number): void {
    const idx = this.state.todos.findIndex(t => t.id === id);
    if (idx >= 0) this.state.todos.splice(idx, 1);
  }

  toggle(id: number): void {
    const item = this.state.todos.find(t => t.id === id);
    if (item) item.done = !item.done;
  }

  /** Flip every item to either all-done or all-undone in one stroke. */
  toggleAll(): void {
    const target = !this.state.todos.every(t => t.done);
    for (const t of this.state.todos) {
      if (t.done !== target) t.done = target;
    }
  }

  editText(id: number, text: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
      this.remove(id);
      return;
    }
    const item = this.state.todos.find(t => t.id === id);
    if (item) item.text = trimmed;
  }

  clearCompleted(): void {
    // Walk backwards so splices don't disturb indices we haven't visited.
    for (let i = this.state.todos.length - 1; i >= 0; i--) {
      if (this.state.todos[i]!.done) this.state.todos.splice(i, 1);
    }
  }

  setFilter(filter: Filter): void {
    this.state.filter = filter;
  }
}
