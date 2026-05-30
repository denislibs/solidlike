import type { Signal } from './types.js';
import type { InputSignal, RequiredInputSignal } from './input.js';
import type { OutputEmitter } from './output.js';
import type { HTMLAttributes, Bindable, EventListener } from './jsx-html.js';

/**
 * Registry of Flint Custom Elements available in JSX. Augmented by the
 * codegen (`@flint/jsx-codegen`) or by hand:
 *
 *   declare module '@flint/core/jsx-runtime' {
 *     interface CustomElements {
 *       'my-card': MyCard;
 *     }
 *   }
 *
 * `IntrinsicElements` picks up entries here through a mapped type, so
 * `<my-card price={5} />` typechecks the same way as `<div class="x" />`.
 */
export interface CustomElements {
  // User-extendable via declaration merging — empty by default.
}

/** Capitalize first letter for event handler names. `'itemAdded'` →
 *  `'ItemAdded'` so `output<T>()` field `itemAdded` becomes prop
 *  `onItemAdded`. */
type Capitalize<S extends string> = S extends `${infer F}${infer R}`
  ? `${Uppercase<F>}${R}`
  : S;

/** Extract `input.required<T>()` fields as REQUIRED (non-optional) props.
 *  `label = input.required<string>()` → `{ label: Bindable<string> }`. */
type RequiredInputProps<C> = {
  [K in keyof C as C[K] extends RequiredInputSignal<unknown> ? K : never]:
    C[K] extends RequiredInputSignal<infer T> ? Bindable<T> : never;
};

/** Extract `input<T>(default)` fields (NOT required) as optional props.
 *  `count = input<number>(0)` → `{ count?: Bindable<number> }`.
 *  The conditional excludes RequiredInputSignal which is handled above —
 *  otherwise required inputs would also appear here as optional. */
type OptionalInputProps<C> = {
  [K in keyof C as C[K] extends RequiredInputSignal<unknown>
    ? never
    : C[K] extends InputSignal<unknown>
      ? K
      : never]?:
    C[K] extends InputSignal<infer T> ? Bindable<T> : never;
};

/** Extract `output<T>()` fields as `onXxx` event handlers receiving
 *  `CustomEvent<T>`. The event name equals the field name verbatim (no
 *  kebab conversion since Sprint 0), and JSX prop is `on` + Capitalize(name). */
type OutputEvents<C> = {
  [K in keyof C as C[K] extends OutputEmitter<unknown>
    ? K extends string ? `on${Capitalize<K>}` : never
    : never]?:
    C[K] extends OutputEmitter<infer T> ? EventListener<CustomEvent<T>> : never;
};

/** Extract plain Signal<T> fields as readable Bindable props (some apps expose
 *  signals as a public read API on custom elements). Optional — most components
 *  expose only via input/output. */
type SignalProps<C> = {
  [K in keyof C as C[K] extends Signal<unknown>
    ? C[K] extends InputSignal<unknown> ? never : K  // input handled above
    : never]?:
    C[K] extends Signal<infer T> ? Bindable<T> : never;
};

/**
 * Full prop type for a Flint Custom Element. Composes:
 * - HTML attributes (class, id, style, aria-*, data-*, on* DOM events, ref…)
 * - input.required<T>() field bindings (NON-optional — compile error if missing)
 * - input<T>(default) field bindings (optional)
 * - Signal<T> field bindings (optional)
 * - output<T>() field events as onXxx handlers (optional)
 */
export type FlintProps<C> =
  & HTMLAttributes<C extends Element ? C : HTMLElement>
  & RequiredInputProps<C>
  & OptionalInputProps<C>
  & SignalProps<C>
  & OutputEvents<C>;
