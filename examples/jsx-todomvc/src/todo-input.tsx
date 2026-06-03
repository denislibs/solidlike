import { onMount, ref } from '@flint/core';
import classes from './todo-input.module.css';

export interface TodoInputProps {
  /** Called with the trimmed value when the user presses Enter. */
  onAdd: (value: string) => void;
}

export const TodoInput = (props: TodoInputProps) => {
  const inputRef = ref<HTMLInputElement>();

  onMount(() => {
    inputRef.current?.focus();
  });

  // Uncontrolled — read directly from the DOM on Enter. Avoids the
  // re-setting `input.value` on every keystroke (and the associated
  // caret-reset / IME glitches) that a `value={signal}` binding would
  // incur. The signal pattern is fine elsewhere; for a fire-and-forget
  // text field, uncontrolled is the simplest correct thing.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    const el = e.currentTarget as HTMLInputElement;
    const value = el.value.trim();
    if (!value) return;
    props.onAdd(value);
    el.value = '';
  };

  return (
    <input
      ref={inputRef}
      class={classes.input!}
      onKeyDown={onKeyDown}
      placeholder="What needs to be done?"
    />
  );
};
