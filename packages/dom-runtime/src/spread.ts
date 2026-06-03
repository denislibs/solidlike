/**
 * `_$spread` — applies an object of props to an element. Emitted by the
 * compiler for `<div {...props} />` (intrinsic elements). The shape mirrors
 * dom-expressions `spread()` (client.js:194): one effect drives child
 * insertion when needed, one drives ref handling, one drives attribute
 * assignment.
 *
 * Adapted to use Flint's setter dispatch (without the React-style aliases
 * table — those are handled at compile time by PROP_ALIASES in the compiler).
 */
import {
  _$className,
  _$setAttr,
  _$setProp,
  _$setBool,
  _$style,
  _$classList,
} from './setters.js';
import { _$on } from './events.js';
import { _$ref } from './refs.js';

const BOOLEAN_ATTRS = new Set([
  'disabled', 'checked', 'readonly', 'required', 'multiple', 'selected', 'open',
  'hidden', 'autofocus', 'autoplay', 'controls', 'loop', 'muted', 'reversed',
  'allowfullscreen', 'default', 'defer', 'async', 'novalidate', 'formnovalidate',
  'inert', 'ismap', 'itemscope', 'nomodule',
]);
const PROPERTY_ATTRS = new Set(['value', 'checked', 'selected', 'innerHTML', 'textContent']);

/**
 * Apply (or update) all keys of `props` onto `el`. `prevProps` carries the
 * previous applied keys so we can remove ones no longer present on update.
 * Returns the new `prevProps` for compiler-managed threading.
 */
export function _$spread(
  el: Element,
  props: Record<string, unknown>,
  prevProps: Record<string, unknown> = {},
): Record<string, unknown> {
  const isCE = el.tagName.includes('-');
  // Remove props no longer present
  for (const key of Object.keys(prevProps)) {
    if (!(key in props) && key !== 'children' && key !== 'ref') {
      assignOne(el, key, null, isCE);
    }
  }
  // Apply / update props
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (key === 'children') continue; // handled separately if used at all
    const val = props[key];
    if (prevProps[key] !== val) {
      assignOne(el, key, val, isCE);
    }
    next[key] = val;
  }
  return next;
}

function assignOne(el: Element, key: string, value: unknown, isCE: boolean): void {
  if (key === 'ref') {
    if (value) _$ref(el, value as Parameters<typeof _$ref>[1]);
    return;
  }
  if (key.length > 2 && key.startsWith('on') && /[A-Z]/.test(key[2]!)) {
    // onClick → click; for handlers passed via spread we can only do best-effort
    const rest = key.slice(2);
    const ev = rest[0]!.toLowerCase() + rest.slice(1);
    if (typeof value === 'function') {
      _$on(el, ev, value as EventListener);
    }
    return;
  }
  if (key === 'class' || key === 'className') {
    _$className(el, value as string | null | undefined);
    return;
  }
  if (key === 'style') {
    // Don't thread `prev` here — caller's spread loop already diffs.
    _$style(el as HTMLElement, value as Parameters<typeof _$style>[1]);
    return;
  }
  if (key === 'classList' || key === 'class:list') {
    _$classList(el, value as Parameters<typeof _$classList>[1]);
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
