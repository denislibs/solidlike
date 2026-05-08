import { Component, FlintElement, html, signal, derived } from '@flint/core';

interface Todo { id: number; text: string; done: boolean; }

@Component({ selector: 'demo-todo', shadow: 'none' })
export class DemoTodo extends FlintElement {
  todos = signal<Todo[]>([
    { id: 1, text: 'Learn signals', done: true },
    { id: 2, text: 'Build a component', done: false },
    { id: 3, text: 'Ship to production', done: false },
  ]);
  draft = signal('');
  remaining = derived(() => this.todos.value.filter(t => !t.done).length);

  #add = () => {
    const t = this.draft.value.trim();
    if (!t) return;
    const next: Todo = { id: Date.now(), text: t, done: false };
    this.todos.value = [...this.todos.value, next];
    this.draft.value = '';
  };

  #toggle = (id: number) => {
    this.todos.value = this.todos.value.map(t => t.id === id ? { ...t, done: !t.done } : t);
  };

  #remove = (id: number) => {
    this.todos.value = this.todos.value.filter(t => t.id !== id);
  };

  render() {
    return html`
      <div class="space-y-3">
        <form @submit=${(e: Event) => { e.preventDefault(); this.#add(); }} class="flex gap-2">
          <input
            class="flex-1 px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
            placeholder="Add a todo…"
            .value=${this.draft}
            @input=${(e: Event) => { this.draft.value = (e.target as HTMLInputElement).value; }}
          />
          <button class="px-3 py-1 rounded bg-orange-500 text-white">Add</button>
        </form>

        <ul class="space-y-1">
          ${() => this.todos.value.map(t => html`
            <li key=${t.id} class="flex items-center gap-2 p-2 rounded bg-slate-900">
              <input type="checkbox" .checked=${t.done} @change=${() => this.#toggle(t.id)} />
              <span class=${t.done ? 'flex-1 line-through text-slate-500' : 'flex-1'}>${t.text}</span>
              <button @click=${() => this.#remove(t.id)} class="text-slate-500 hover:text-rose-400">✕</button>
            </li>
          `)}
        </ul>

        <div class="text-sm text-slate-400">
          ${() => `${this.remaining.value} remaining`}
        </div>
      </div>
    `;
  }
}
