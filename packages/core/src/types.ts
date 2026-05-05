export const SIGNAL = Symbol.for('flint.signal');
export const CTX_SIGNAL = Symbol.for('flint.ctxSignal');
export const INPUT  = Symbol.for('flint.input');
export const OUTPUT = Symbol.for('flint.output');

export interface Signal<T> {
  readonly [SIGNAL]: true;
  value: T;
  peek(): T;
  subscribe(cb: (v: T) => void): () => void;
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
