import { Component, FlintElement, output, ref } from '@flint/core';
import classes from './todo-input.module.css';

@Component({ selector: 'todo-input', shadow: 'none' })
export class TodoInput extends FlintElement {
  inputRef = ref<HTMLInputElement>();
  add = output<string>();

  onMount(): void {
    this.inputRef.current?.focus();
  }

  // Uncontrolled — read directly from the DOM on Enter. Avoids the
  // re-setting `input.value` on every keystroke (and the associated
  // caret-reset / IME glitches) that a `value={signal}` binding would
  // incur. The signal pattern is fine elsewhere; for a fire-and-forget
  // text field, uncontrolled is the simplest correct thing.
  #onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    const el = e.currentTarget as HTMLInputElement;
    const value = el.value.trim();
    console.log(value)
    if (!value) return;
    this.add.emit(value);
    el.value = '';
  };

  render() {
    return (
      <input
        ref={this.inputRef}
        class={classes.input!}
        onKeyDown={this.#onKeyDown}
        placeholder="What needs to be done?"
      />
    );
  }
}
