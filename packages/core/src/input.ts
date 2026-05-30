import { SIGNAL, INPUT, type SignalOptions, type SubscribeOptions } from './types.js';
import { SignalImpl } from './signal.js';

/** Phantom brand: a unique symbol-typed property that distinguishes
 *  required inputs from optional ones at the type level. The runtime
 *  doesn't read it — `__required: boolean` carries that information. */
declare const REQUIRED_BRAND: unique symbol;

export interface InputSignal<T> {
  readonly [SIGNAL]: true;
  readonly [INPUT]: true;
  readonly value: T;
  peek(): T;
  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void;
}

/** A required input — same runtime shape, distinct compile-time type so
 *  `FlintProps<C>` can demand it as non-optional when used in JSX. */
export interface RequiredInputSignal<T> extends InputSignal<T> {
  readonly [REQUIRED_BRAND]: true;
}

export class InputSignalImpl<T> extends SignalImpl<T> {
  readonly [INPUT] = true as const;
  readonly __required: boolean;

  constructor(initial: T, options: SignalOptions<T> & { required?: boolean } = {}) {
    super(initial, options);
    this.__required = options.required ?? false;
  }

  override get value(): T {
    return super.value;
  }

  override set value(_next: T) {
    throw new TypeError('Flint: input is read-only — use attribute or .prop= binding to update');
  }

  __setFromAttr(next: T): void {
    super.value = next;
  }
}

interface InputFactory {
  <T>(defaultValue: T, options?: SignalOptions<T>): InputSignal<T>;
  required<T>(options?: SignalOptions<T>): RequiredInputSignal<T>;
}

export const input: InputFactory = (<T>(defaultValue: T, options?: SignalOptions<T>): InputSignal<T> => {
  return new InputSignalImpl<T>(defaultValue, options) as unknown as InputSignal<T>;
}) as InputFactory;

input.required = <T>(options?: SignalOptions<T>): RequiredInputSignal<T> => {
  return new InputSignalImpl<T>(undefined as unknown as T, { ...options, required: true }) as unknown as RequiredInputSignal<T>;
};
