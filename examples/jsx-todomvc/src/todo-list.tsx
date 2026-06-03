import { For, inject, onCleanup, onMount, ref } from '@flint/core';
import { flipList } from '@flint/animations';
import { TodoItem } from './todo-item.js';
import { TodoStore } from './services/todo.store.js';
import classes from './todo-list.module.css';

export const TodoList = () => {
  const store = inject(TodoStore);
  const listRef = ref<HTMLUListElement>();
  let disposeFlip: (() => void) | undefined;

  onMount(() => {
    // FLIP-animate neighbours when the visible list reorders (e.g. an item is
    // removed and the items below slide up). Skip entirely under reduced motion.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ul = listRef.current;
    if (!ul) return;
    disposeFlip = flipList(
      ul,
      store.visible,
      t => String(t.id),
      { duration: 220, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    );
  });

  onCleanup(() => {
    disposeFlip?.();
  });

  return (
    <ul ref={listRef} class={classes.list!}>
      <For
        each={store.visible}
        empty={() => <li class={classes.empty!}>Nothing here yet.</li>}
      >
        {(t) => (
          <TodoItem
            key={t.id}
            text={t.text}
            done={t.done}
            onToggled={() => store.toggle(t.id)}
            onRemoved={() => store.remove(t.id)}
            onEdited={(value: string) => store.editText(t.id, value)}
          />
        )}
      </For>
    </ul>
  );
};
