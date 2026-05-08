import { SIGNAL, INPUT, type SignalOptions, type SubscribeOptions } from './types.js';
import { SignalImpl } from './signal.js';

export interface InputSignal<T> {
  readonly [SIGNAL]: true;
  readonly [INPUT]: true;
  readonly value: T;
  peek(): T;
  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void;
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
  required<T>(options?: SignalOptions<T>): InputSignal<T>;
}

export const input: InputFactory = (<T>(defaultValue: T, options?: SignalOptions<T>): InputSignal<T> => {
  return new InputSignalImpl<T>(defaultValue, options) as unknown as InputSignal<T>;
}) as InputFactory;

input.required = <T>(options?: SignalOptions<T>): InputSignal<T> => {
  return new InputSignalImpl<T>(undefined as unknown as T, { ...options, required: true }) as unknown as InputSignal<T>;
};
