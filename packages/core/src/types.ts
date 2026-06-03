export const SIGNAL = Symbol.for('flint.signal');
export const INPUT  = Symbol.for('flint.input');
export const OUTPUT = Symbol.for('flint.output');

export interface SubscribeOptions {
  /** If true, fire `cb` synchronously with the current value when subscribing. */
  immediate?: boolean;
}

export interface Signal<T> {
  readonly [SIGNAL]: true;
  value: T;
  peek(): T;
  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void;
}

export interface SignalOptions<T> {
  equals?: (a: T, b: T) => boolean;
  type?: TypeHint;
}

export type TypeHint = NumberConstructor | StringConstructor | BooleanConstructor | ObjectConstructor;

export const TEMPLATE = Symbol.for('flint.template');

export interface TemplateResult {
  readonly strings: TemplateStringsArray;
  readonly values: readonly unknown[];
}

// ─── CE-compatible input/output abstractions ────────────────────────────────
// These TYPE interfaces live in core (no runtime impl) so the JSX runtime can
// type-extract them from a Custom Element class for `FlintProps<C>` without
// pulling @flint/element into core's runtime. Concrete impls (`InputSignalImpl`,
// `OutputEmitterImpl`, `input()`, `output()`) live in @flint/element.

/** Phantom brand: distinguishes required inputs from optional ones at the type
 *  level. Runtime carries the same info via `__required: boolean`. */
declare const REQUIRED_BRAND: unique symbol;

export interface InputSignal<T> {
  readonly [SIGNAL]: true;
  readonly [INPUT]: true;
  readonly value: T;
  peek(): T;
  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void;
}

export interface RequiredInputSignal<T> extends InputSignal<T> {
  readonly [REQUIRED_BRAND]: true;
}

export interface OutputEmitter<T> {
  readonly [OUTPUT]: true;
  emit(detail?: T): void;
}
