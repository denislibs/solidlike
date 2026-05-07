import { signal, derived } from '@flint/core';
import type { Signal } from '@flint/core';
import { FormControl } from './form-control.js';

export class FormArray<T> {
  readonly #factory: (val: T) => FormControl<T>;
  readonly #initialValues: readonly T[];
  readonly #items = signal<readonly FormControl<T>[]>([]);
  readonly #ownErrors = signal<readonly string[]>([]);

  readonly controls: Signal<readonly FormControl<T>[]>;
  readonly value: Signal<readonly T[]>;
  readonly length: Signal<number>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  readonly pending: Signal<boolean>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;

  constructor(factory: () => FormControl<T>, initial: readonly T[] = []) {
    this.#factory = (val: T) => {
      const c = factory();
      // reset(val) sets value=val and clears touched/serverError.
      // dirty is then !Object.is(val, ctorInitialValue).
      // To start pristine, we reset to val so the control's value = val.
      c.reset(val);
      return c;
    };
    this.#initialValues = initial;
    this.#items.value = initial.map(v => this.#factory(v));

    this.controls = this.#items;
    this.length = derived(() => this.#items.value.length);
    this.value = derived(() => this.#items.value.map(c => c.value.value));
    this.valid = derived(() => this.#items.value.every(c => c.valid.value));
    this.invalid = derived(() => !this.valid.value);
    this.dirty = derived(() => this.#items.value.some(c => c.dirty.value));
    this.touched = derived(() => this.#items.value.some(c => c.touched.value));
    this.disabled = derived(
      () => this.#items.value.length > 0 && this.#items.value.every(c => c.disabled.value),
    );
    this.enabled = derived(() => !this.disabled.value);
    this.pending = derived(() => this.#items.value.some(c => c.pending.value));
    this.errors = this.#ownErrors;
    this.error = derived(() => this.errors.value[0] ?? null);
  }

  at(index: number): FormControl<T> | undefined {
    return this.#items.value[index];
  }

  push(value: T): void {
    this.#items.value = [...this.#items.value, this.#factory(value)];
  }

  insert(index: number, value: T): void {
    const next = this.#items.value.slice();
    next.splice(index, 0, this.#factory(value));
    this.#items.value = next;
  }

  removeAt(index: number): void {
    const next = this.#items.value.slice();
    next.splice(index, 1);
    this.#items.value = next;
  }

  swap(i: number, j: number): void {
    if (i === j) return;
    const next = this.#items.value.slice();
    const tmp = next[i]!;
    next[i] = next[j]!;
    next[j] = tmp;
    this.#items.value = next;
  }

  clear(): void {
    this.#items.value = [];
  }

  reset(): void {
    this.#items.value = this.#initialValues.map(v => this.#factory(v));
  }

  setError(message: string): void {
    this.#ownErrors.value = [message];
  }

  clearErrors(): void {
    this.#ownErrors.value = [];
  }
}
