import { Component, FlintElement, derived, signal, input, output, ref } from '@flint/core';
import { animate } from '@flint/animations';
import { cn } from '@flint/utils';
import classes from './todo-item.module.css';

@Component({ selector: 'todo-item', shadow: 'none' })
export class TodoItem extends FlintElement {
  text = input.required<string>();
  done = input<boolean>(false);
  toggled = output<void>();
  removed = output<void>();
  edited = output<string>();

  #editing = signal(false);
  #draft = signal('');
  #editRef = ref<HTMLInputElement>();

  #textClass = derived(() => cn(classes.text, { [classes.doneText!]: this.done.value }));
  #rootClass = derived(() => cn(classes.item, { [classes.editing!]: this.#editing.value }));

  // Tracks whether the enter animation has already played for this JS
  // instance. DOM-level `insertBefore` (used by the keyed reconciler to
  // reorder items) fires disconnect→connect, which makes Flint re-run
  // `onMount` — we don't want the rise-from-below to replay every time
  // a filter switch shuffles items. Instance fields survive the
  // disconnect/connect cycle, so this gate is reliable.
  #hasEntered = false;

  onMount(): void {
    if (this.#hasEntered) return;
    this.#hasEntered = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const li = this.querySelector(`.${classes.item}`);
    if (!li) return;
    animate(
      li,
      [
        { opacity: 0, transform: 'translateY(10px) scale(0.97)' },
        { opacity: 1, transform: 'translateY(0)    scale(1)' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    );
  }

  #startEdit = () => {
    this.#draft.value = this.text.peek();
    this.#editing.value = true;
    queueMicrotask(() => {
      const el = this.#editRef.current;
      el?.focus();
      el?.select();
    });
  };

  #commit = () => {
    if (!this.#editing.peek()) return;
    const value = this.#draft.peek().trim();
    this.#editing.value = false;
    if (value && value !== this.text.peek()) this.edited.emit(value);
    else if (!value) this.edited.emit('');
  };

  #cancel = () => {
    this.#editing.value = false;
  };

  #onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') this.#commit();
    else if (e.key === 'Escape') this.#cancel();
  };

  render() {
    return (
      <li class={this.#rootClass}>
        <input
          type="checkbox"
          class={classes.checkbox!}
          checked={this.done}
          onChange={() => this.toggled.emit()}
        />

        {() => this.#editing.value ? (
          <input
            ref={this.#editRef}
            class={classes.editInput!}
            value={this.#draft.peek()}
            onInput={(e: InputEvent) => {
              this.#draft.value = (e.target as HTMLInputElement).value;
            }}
            onKeyDown={this.#onKey}
            onBlur={this.#commit}
          />
        ) : (
          <span class={this.#textClass} onDblClick={this.#startEdit}>
            {this.text}
          </span>
        )}

        <button
          type="button"
          class={classes.remove!}
          aria-label="Remove todo"
          onClick={() => this.removed.emit()}
        >
          ×
        </button>
      </li>
    );
  }
}
