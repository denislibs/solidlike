import { signal, derived } from '@flint/core';
import type { Signal } from '@flint/core';
import type { GroupOptions, GroupValidator } from './types.js';

export interface AnyControl {
  readonly value: Signal<unknown>;
  readonly valid: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
  reset(value?: unknown): void;
  markTouched?(): void;
  markAllTouched?(): void;
  setError?(msg: string): void;
  clearErrors?(): void;
}

interface InternalGroupErrorHooks {
  __addGroupError(msg: string): void;
  __clearGroupErrors(): void;
}

function hasClearGroupErrors(c: unknown): c is InternalGroupErrorHooks {
  return typeof c === 'object' && c !== null && '__clearGroupErrors' in c;
}

function hasAddGroupError(c: unknown): c is InternalGroupErrorHooks {
  return typeof c === 'object' && c !== null && '__addGroupError' in c;
}

export class FormGroup<T extends Record<string, unknown>> {
  readonly #controlsSig: ReturnType<typeof signal<Record<string, AnyControl>>>;
  readonly #groupValidators: GroupValidator<T>[];
  readonly #ownErrors = signal<readonly string[]>([]);
  readonly #submitting = signal(false);
  readonly #valueUnsubs = new Map<string, () => void>();

  readonly controls: { [K in keyof T]: AnyControl };
  readonly value: Signal<T>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly touched: Signal<boolean>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;
  readonly pending: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  readonly submitting: Signal<boolean>;

  constructor(controls: { [K in keyof T]: AnyControl }, options: GroupOptions<T> = {}) {
    this.controls = controls;
    this.#controlsSig = signal<Record<string, AnyControl>>(controls as Record<string, AnyControl>);
    this.#groupValidators = options.validators ?? [];

    this.value = derived(() => {
      const out: Record<string, unknown> = {};
      for (const [k, c] of Object.entries(this.#controlsSig.value)) {
        out[k] = c.value.value;
      }
      return out as T;
    });

    this.valid = derived(() => {
      const ctrls = Object.values(this.#controlsSig.value);
      return ctrls.every(c => c.valid.value) && this.#ownErrors.value.length === 0;
    });
    this.invalid = derived(() => !this.valid.value);
    this.dirty = derived(() =>
      Object.values(this.#controlsSig.value).some(c => c.dirty.value),
    );
    this.touched = derived(() =>
      Object.values(this.#controlsSig.value).some(c => c.touched.value),
    );
    this.errors = this.#ownErrors;
    this.error = derived(() => this.errors.value[0] ?? null);
    this.pending = derived(() =>
      Object.values(this.#controlsSig.value).some(
        c => 'pending' in c && (c as { pending: Signal<boolean> }).pending.value,
      ),
    );
    this.disabled = derived(() => {
      const ctrls = Object.values(this.#controlsSig.value);
      return (
        ctrls.length > 0 &&
        ctrls.every(
          c => 'disabled' in c && (c as { disabled: Signal<boolean> }).disabled.value,
        )
      );
    });
    this.enabled = derived(() => !this.disabled.value);
    this.submitting = this.#submitting;

    if (this.#groupValidators.length > 0) {
      // Subscribe synchronously to each child's value signal so cross-field
      // distribution happens before control flow returns from setValue.
      for (const [k, c] of Object.entries(this.#controlsSig.value)) {
        this.#subscribeChildValue(k, c);
      }
      // Run once at construction.
      this.#runCrossFieldValidators();
    }
  }

  #subscribeChildValue(key: string, control: AnyControl): void {
    const unsub = control.value.subscribe(() => {
      this.#runCrossFieldValidators();
    });
    this.#valueUnsubs.set(key, unsub);
  }

  #unsubscribeChildValue(key: string): void {
    const unsub = this.#valueUnsubs.get(key);
    if (unsub) {
      unsub();
      this.#valueUnsubs.delete(key);
    }
  }

  #runCrossFieldValidators(): void {
    if (this.#groupValidators.length === 0) return;
    const currentControls = this.#controlsSig.value;
    const aggregated: Record<string, unknown> = {};
    for (const [k, c] of Object.entries(currentControls)) {
      aggregated[k] = c.value.peek();
    }

    // Clear previously-distributed group errors on every run.
    for (const c of Object.values(currentControls)) {
      if (hasClearGroupErrors(c)) c.__clearGroupErrors();
    }

    for (const fn of this.#groupValidators) {
      const out = fn(aggregated as T);
      if (!out) continue;
      for (const [k, msg] of Object.entries(out)) {
        const ctrl = currentControls[k];
        if (ctrl && hasAddGroupError(ctrl)) {
          ctrl.__addGroupError(msg);
        }
      }
    }
  }

  addControl<K extends keyof T>(name: K, control: AnyControl): void {
    this.#controlsSig.value = {
      ...this.#controlsSig.value,
      [name as string]: control,
    };
    (this.controls as Record<string, AnyControl>)[name as string] = control;
    if (this.#groupValidators.length > 0) {
      this.#subscribeChildValue(name as string, control);
      this.#runCrossFieldValidators();
    }
  }

  removeControl<K extends keyof T>(name: K): void {
    this.#unsubscribeChildValue(name as string);
    const next = { ...this.#controlsSig.value };
    delete next[name as string];
    this.#controlsSig.value = next;
    delete (this.controls as Record<string, AnyControl>)[name as string];
    if (this.#groupValidators.length > 0) {
      this.#runCrossFieldValidators();
    }
  }

  contains<K extends keyof T>(name: K): boolean {
    return (name as string) in this.#controlsSig.value;
  }

  reset(): void {
    for (const c of Object.values(this.#controlsSig.value)) c.reset();
    this.#ownErrors.value = [];
  }

  markAllTouched(): void {
    for (const c of Object.values(this.#controlsSig.value)) {
      if (typeof c.markAllTouched === 'function') {
        c.markAllTouched();
      } else if (typeof c.markTouched === 'function') {
        c.markTouched();
      }
    }
  }

  setError(message: string): void {
    this.#ownErrors.value = [message];
  }

  clearErrors(): void {
    if (this.#ownErrors.value.length > 0) this.#ownErrors.value = [];
  }

  handleSubmit(handler: (values: T) => void | Promise<void>): (e: SubmitEvent) => void {
    return async (e: SubmitEvent) => {
      e.preventDefault();
      this.markAllTouched();
      if (!this.valid.value) return;
      if (this.pending.value) {
        await new Promise<void>((resolve) => {
          const tick = () => {
            if (!this.pending.value) resolve();
            else setTimeout(tick, 30);
          };
          tick();
        });
        if (!this.valid.value) return;
      }
      this.#submitting.value = true;
      try {
        await handler(this.value.value);
      } finally {
        this.#submitting.value = false;
      }
    };
  }
}
