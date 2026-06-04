/**
 * `_$spread` — apply (and reactively update) an object of props on an element.
 * Emitted by the compiler for `<div {...props} />` (intrinsic elements).
 *
 * Shape: called inside an `_$effect` from the compiler, so each call is a
 * potential reactive update. Returns `prevProps` so subsequent calls can
 * diff: only keys whose values changed are written to the DOM.
 *
 * Smart updates:
 *   - **Event handlers**: when `onClick` changes from fn A to fn B we
 *     `removeEventListener(A)` then `addEventListener(B)`. The previous
 *     impl just added the new one, leaking A. Set-to-`undefined` removes.
 *   - **`ref`**: only invoked on first apply (when its slot transitions
 *     from absent to present). Re-running ref on every update would
 *     re-fire the user's ref callback / overwrite their `.current` with
 *     the same node — surprising and wasteful.
 *   - **`style` / `classList` (object form)**: thread the internal diff
 *     state so `_$style` / `_$classList` can skip unchanged sub-keys
 *     instead of recomputing the whole object.
 *
 * Adapted from dom-expressions `spread()` (client.js:194).
 */
import {
  _$className,
  _$setAttr,
  _$setProp,
  _$setBool,
  _$style,
  _$classList,
} from './setters.js';
import { _$ref } from './refs.js';

const BOOLEAN_ATTRS = new Set([
  'disabled', 'checked', 'readonly', 'required', 'multiple', 'selected', 'open',
  'hidden', 'autofocus', 'autoplay', 'controls', 'loop', 'muted', 'reversed',
  'allowfullscreen', 'default', 'defer', 'async', 'novalidate', 'formnovalidate',
  'inert', 'ismap', 'itemscope', 'nomodule',
]);
const PROPERTY_ATTRS = new Set(['value', 'checked', 'selected', 'innerHTML', 'textContent']);

/** Per-element scratch state for keys whose diff requires more than the
 *  raw value (style object, classList object). Lives on the element via a
 *  symbol so multiple spread calls and inline setters share state. */
const STYLE_PREV = Symbol('flint.spread.style');
const CLASSLIST_PREV = Symbol('flint.spread.classList');
const REF_APPLIED = Symbol('flint.spread.refApplied');

interface ElExtras {
  [STYLE_PREV]?: string | Record<string, string | null | undefined>;
  [CLASSLIST_PREV]?: Record<string, boolean>;
  [REF_APPLIED]?: unknown;
}

function eventNameOf(propName: string): string {
  const rest = propName.slice(2);
  return rest[0]!.toLowerCase() + rest.slice(1);
}

export function _$spread(
  el: Element,
  props: Record<string, unknown>,
  prevProps: Record<string, unknown> = {},
): Record<string, unknown> {
  const isCE = el.tagName.includes('-');
  const extras = el as Element & ElExtras;

  // 1. Remove props no longer present. Detach event listeners cleanly so
  //    we don't leak handlers; null other attrs/props through assignOne.
  for (const key of Object.keys(prevProps)) {
    if (key in props || key === 'children') continue;
    if (key === 'ref') continue;  // refs aren't "removed" in any meaningful sense
    if (key.length > 2 && key.startsWith('on') && /[A-Z]/.test(key[2]!)) {
      const handler = prevProps[key];
      if (typeof handler === 'function') {
        el.removeEventListener(eventNameOf(key), handler as EventListener);
      }
      continue;
    }
    assignOne(el, key, null, isCE, prevProps[key], extras);
  }

  // 2. Apply / update remaining props. Diff against prev so unchanged keys
  //    skip the DOM write entirely.
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (key === 'children') continue;
    const val = props[key];
    const prev = prevProps[key];

    if (key === 'ref') {
      // Apply ref only on the first transition to "has ref". Subsequent
      // renders keep the same DOM node, so re-running ref would just
      // overwrite the same .current / re-fire the callback for no reason.
      if (!extras[REF_APPLIED] && val) {
        _$ref(el, val as Parameters<typeof _$ref>[1]);
        extras[REF_APPLIED] = val;
      }
      next[key] = val;
      continue;
    }

    if (key.length > 2 && key.startsWith('on') && /[A-Z]/.test(key[2]!)) {
      // Event handler: if reference changed, swap (remove old, add new).
      // Identical reference = no-op (saves a DOM op when the parent uses
      // a stable arrow / bound method).
      if (prev !== val) {
        const ev = eventNameOf(key);
        if (typeof prev === 'function') el.removeEventListener(ev, prev as EventListener);
        if (typeof val === 'function') el.addEventListener(ev, val as EventListener);
      }
      next[key] = val;
      continue;
    }

    if (prev !== val) assignOne(el, key, val, isCE, prev, extras);
    next[key] = val;
  }

  return next;
}

function assignOne(
  el: Element,
  key: string,
  value: unknown,
  isCE: boolean,
  _prev: unknown,
  extras: ElExtras,
): void {
  if (key === 'class' || key === 'className') {
    _$className(el, value as string | null | undefined);
    return;
  }
  if (key === 'style') {
    // Thread prev so the object-diff path inside _$style can skip unchanged
    // sub-keys. Save the returned new-prev for next pass.
    const next = _$style(
      el as HTMLElement,
      value as Parameters<typeof _$style>[1],
      extras[STYLE_PREV],
    );
    if (next !== undefined) extras[STYLE_PREV] = next;
    else delete extras[STYLE_PREV];
    return;
  }
  if (key === 'classList' || key === 'class:list') {
    extras[CLASSLIST_PREV] = _$classList(
      el,
      value as Parameters<typeof _$classList>[1],
      extras[CLASSLIST_PREV] ?? {},
    );
    return;
  }
  if (BOOLEAN_ATTRS.has(key)) {
    _$setBool(el, key, Boolean(value));
    return;
  }
  if (PROPERTY_ATTRS.has(key) || isCE) {
    _$setProp(el, key, value);
    return;
  }
  _$setAttr(el, key, value);
}
