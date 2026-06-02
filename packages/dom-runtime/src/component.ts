/**
 * Function-component invocation. For JSX of the form `<Foo prop={x}>...</Foo>`
 * where `Foo` is a function-component (Show / For / Switch / user-defined
 * function), compiler emits `_$createComponent(Foo, props)`.
 *
 * Wraps in `untrack` so top-level reads inside the component body don't
 * register the caller as an observer — the component should subscribe via
 * its own internal effects, not be re-evaluated when its props change.
 * (See dom-expressions: createComponent in shared `rxcore`.)
 */
import { untrack } from '@flint/core';

export function _$createComponent<P, R>(Comp: (props: P) => R, props: P): R {
  return untrack(() => Comp(props));
}
