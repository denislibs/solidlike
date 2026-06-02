/**
 * `_$use` — directive call site. The compiler emits
 *   `_$use(directiveFn, el, () => arg)`
 * for `<input use:autoFocus={true} />` (where `autoFocus` is a function from
 * scope). The directive is called once at mount, untracked so signal reads
 * during setup don't leak into the calling reactive scope. Cleanup is the
 * directive's responsibility (return a teardown function, or register via
 * the element/onUnmount conventions).
 *
 * Lit-style.
 */
import { untrack } from '@flint/core';

export function _$use<E extends Element, A>(
  directive: (el: E, arg: () => A) => void,
  el: E,
  arg: () => A,
): void {
  untrack(() => directive(el, arg));
}
