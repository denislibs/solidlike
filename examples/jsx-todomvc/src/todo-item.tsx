import { derived, onMount, ref, signal } from '@flint/core';
import { animate } from '@flint/animations';
import { cn } from '@flint/utils';
import classes from './todo-item.module.css';

export interface TodoItemProps {
  text: string;
  done: boolean;
  onToggled: () => void;
  onRemoved: () => void;
  onEdited: (value: string) => void;
}

export const TodoItem = (props: TodoItemProps) => {
  const editing = signal(false);
  const draft = signal('');
  const editRef = ref<HTMLInputElement>();

  const textClass = derived(() => cn(classes.text, { [classes.doneText!]: props.done }));
  const rootClass = derived(() => cn(classes.item, { [classes.editing!]: editing.value }));

  onMount(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const li = document.querySelector(`.${classes.item}`);
    if (!li) return;
    animate(
      li,
      [
        { opacity: 0, transform: 'translateY(10px) scale(0.97)' },
        { opacity: 1, transform: 'translateY(0)    scale(1)' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    );
  });

  const startEdit = () => {
    draft.value = props.text;
    editing.value = true;
    queueMicrotask(() => {
      const el = editRef.current;
      el?.focus();
      el?.select();
    });
  };

  const commit = () => {
    if (!editing.peek()) return;
    const value = draft.peek().trim();
    editing.value = false;
    if (value && value !== props.text) props.onEdited(value);
    else if (!value) props.onEdited('');
  };

  const cancel = () => {
    editing.value = false;
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') commit();
    else if (e.key === 'Escape') cancel();
  };

  return (
    <li class={rootClass}>
      <input
        type="checkbox"
        class={classes.checkbox!}
        checked={() => props.done}
        onChange={() => props.onToggled()}
      />

      {() => editing.value ? (
        <input
          ref={editRef}
          class={classes.editInput!}
          value={draft.peek()}
          onInput={(e: InputEvent) => {
            draft.value = (e.target as HTMLInputElement).value;
          }}
          onKeyDown={onKey}
          onBlur={commit}
        />
      ) : (
        <span class={textClass} onDblClick={startEdit}>
          {() => props.text}
        </span>
      )}

      <button
        type="button"
        class={classes.remove!}
        aria-label="Remove todo"
        onClick={() => props.onRemoved()}
      >
        ×
      </button>
    </li>
  );
};
