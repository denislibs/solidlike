/**
 * Ref attachment. Accepts:
 *   - function: `ref={el => this.input = el}` — called once, untracked
 *   - mutable object: `ref={ {current: null} }` — assigned synchronously
 *   - Signal: `ref={signalRef}` — assigned via `.value`
 *
 * Compiler emits `_$ref(el, refExpr)` after element is built but before append.
 */
import { untrack } from '@flint/core';
import type { Signal } from '@flint/core';

type RefValue = Element | null;
type RefHandler =
  | ((el: Element) => void)
  | { current: RefValue }
  | Signal<RefValue>
  | null
  | undefined;

export function _$ref(el: Element, ref: RefHandler): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    untrack(() => (ref as (el: Element) => void)(el));
    return;
  }
  if ('value' in ref && 'subscribe' in (ref as object)) {
    (ref as Signal<RefValue>).value = el;
    return;
  }
  (ref as { current: RefValue }).current = el;
}
