import { Component, FlintElement, inject, ref } from '@flint/core';
import { flipList } from '@flint/animations';
import { TodoItem } from './todo-item.js';
import { TodoStore } from './services/todo.store.js';
import classes from './todo-list.module.css';

@Component({ selector: 'todo-list', shadow: 'none', imports: [TodoItem] })
export class TodoList extends FlintElement {
  #store = inject(TodoStore);
  #listRef = ref<HTMLUListElement>();
  #disposeFlip?: () => void;

  onMount(): void {
    // FLIP-animate neighbours when the visible list reorders (e.g. an item is
    // removed and the items below slide up). Skip entirely under reduced motion.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ul = this.#listRef.current;
    if (!ul) return;
    this.#disposeFlip = flipList(
      ul,
      this.#store.visible,
      t => String(t.id),
      { duration: 220, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    );
  }

  onUnmount(): void {
    this.#disposeFlip?.();
  }

  render() {
    return (
      <ul ref={this.#listRef} class={classes.list!}>
        {() => {
          const items = this.#store.visible.value;
          if (items.length === 0) {
            return <li class={classes.empty!}>Nothing here yet.</li>;
          }
          return items.map(t => (
            <todo-item
              key={t.id}
              text={t.text}
              done={t.done}
              onToggled={() => this.#store.toggle(t.id)}
              onRemoved={() => this.#store.remove(t.id)}
              onEdited={(e: CustomEvent<string>) => this.#store.editText(t.id, e.detail)}
            />
          ));
        }}
      </ul>
    );
  }
}
