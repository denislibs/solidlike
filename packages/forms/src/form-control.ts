import { signal, derived, effect } from '@flint/core';
import type { Signal } from '@flint/core';
import type { ControlOptions, SyncValidator, AsyncValidator } from './types.js';

const DEFAULT_DEBOUNCE = 300;

export class FormControl<T> {
  #initialValue: T;
  readonly #valueSig = signal<T>(undefined as T);
  readonly #touchedSig = signal(false);
  readonly #disabledSig = signal(false);
  readonly #serverError = signal<string | null>(null);
  readonly #asyncErrorSig = signal<string | null>(null);
  readonly #pendingSig = signal(false);
  readonly #groupErrors = signal<readonly string[]>([]);
  readonly #syncValidators: SyncValidator<T>[];
  readonly #asyncValidators: AsyncValidator<T>[];
  readonly #asyncDebounce: number;
  #asyncToken = 0;

  readonly value: Signal<T>;
  readonly touched: Signal<boolean>;
  readonly untouched: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly pristine: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  readonly pending: Signal<boolean>;
  readonly errors: Signal<readonly string[]>;
  readonly error: Signal<string | null>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;

  constructor(initialValue: T, _schemaPlaceholder?: unknown, options: ControlOptions<T> = {}) {
    this.#initialValue = initialValue;
    this.#valueSig.value = initialValue;
    this.#syncValidators = options.validators ?? [];
    this.#asyncValidators = options.asyncValidators ?? [];
    this.#asyncDebounce = options.asyncDebounce ?? DEFAULT_DEBOUNCE;
    if (options.disabled) this.#disabledSig.value = true;

    this.value = this.#valueSig;
    this.touched = this.#touchedSig;
    this.untouched = derived(() => !this.#touchedSig.value);
    this.disabled = this.#disabledSig;
    this.enabled = derived(() => !this.#disabledSig.value);
    this.pending = this.#pendingSig;

    this.dirty = derived(() => !Object.is(this.#valueSig.value, this.#initialValue));
    this.pristine = derived(() => !this.dirty.value);

    this.errors = derived(() => {
      if (this.#disabledSig.value) return [];
      const out: string[] = [];
      const v = this.#valueSig.value;
      for (const fn of this.#syncValidators) {
        const e = fn(v);
        if (e) out.push(e);
      }
      const srv = this.#serverError.value;
      if (srv) out.push(srv);
      const asyncE = this.#asyncErrorSig.value;
      if (asyncE) out.push(asyncE);
      const groupErrs = this.#groupErrors.value;
      if (groupErrs.length > 0) out.push(...groupErrs);
      return out;
    });
    this.error = derived(() => this.errors.value[0] ?? null);
    this.valid = derived(() => this.errors.value.length === 0 && !this.#pendingSig.value);
    this.invalid = derived(() => !this.valid.value);

    if (this.#asyncValidators.length > 0) {
      this.#installAsyncEffect();
    }
  }

  setValue(value: T): void {
    if (this.#serverError.value !== null) this.#serverError.value = null;
    this.#valueSig.value = value;
  }

  patchValue(value: T): void { this.setValue(value); }

  reset(value?: T): void {
    if (value !== undefined) {
      this.#initialValue = value;  // shift baseline
      this.#valueSig.value = value;
    } else {
      this.#valueSig.value = this.#initialValue;
    }
    this.#touchedSig.value = false;
    this.#serverError.value = null;
    this.#asyncErrorSig.value = null;
    this.#groupErrors.value = [];
  }

  markTouched(): void { this.#touchedSig.value = true; }
  markUntouched(): void { this.#touchedSig.value = false; }

  enable(): void { this.#disabledSig.value = false; }
  disable(): void { this.#disabledSig.value = true; }

  setError(message: string): void { this.#serverError.value = message; }
  clearErrors(): void { this.#serverError.value = null; }

  /** @internal — used by FormGroup to surface cross-field validation errors on this child. */
  __addGroupError(msg: string): void {
    this.#groupErrors.value = [...this.#groupErrors.value, msg];
  }

  /** @internal — used by FormGroup to clear previously-distributed cross-field errors. */
  __clearGroupErrors(): void {
    if (this.#groupErrors.value.length > 0) this.#groupErrors.value = [];
  }

  #installAsyncEffect(): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    effect(() => {
      const v = this.#valueSig.value;
      if (timer) clearTimeout(timer);
      this.#asyncErrorSig.value = null;
      this.#pendingSig.value = true;
      const token = ++this.#asyncToken;
      timer = setTimeout(async () => {
        try {
          for (const fn of this.#asyncValidators) {
            const result = await fn(v);
            if (token !== this.#asyncToken) return;
            if (result) { this.#asyncErrorSig.value = result; return; }
          }
          this.#asyncErrorSig.value = null;
        } finally {
          if (token === this.#asyncToken) this.#pendingSig.value = false;
        }
      }, this.#asyncDebounce);
    });
  }
}
