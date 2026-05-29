/**
 * Smart-routing tables for JSX props: deciding whether `<input value={x}>` writes
 * a property or an attribute, whether `<button disabled={x}>` toggles a boolean
 * attribute, etc.
 *
 * Rules, in order of precedence:
 * 1. `ref` → ref handler (function or RefObject)
 * 2. `key` → ignored at the prop level (reserved for list reconciliation, not
 *    yet wired in JSX MVP)
 * 3. `onXxx` → event listener — strip "on", lowercase first letter
 *    (onClick → 'click', onItemAdded → 'itemAdded'). Single rule, matches
 *    output() field-name semantics directly.
 * 4. `attr:foo` → force attribute named "foo"
 * 5. `prop:foo` → force property named "foo"
 * 6. Custom element (tag contains `-`) → default to property. Web Components
 *    typically accept rich values (signals, objects) only via properties.
 * 7. Standard HTML element:
 *    - boolean-attribute name (`disabled`, `hidden`, ...) → boolean attribute
 *    - property-only name (`value`, `checked`, ...) → property
 *    - otherwise → attribute
 */

export type PropKind = 'event' | 'ref' | 'attribute' | 'boolean' | 'property' | 'ignored';

/** Resolved routing for a JSX prop. */
export interface PropRoute {
  kind: PropKind;
  /** Name to use against the DOM API (event type, attribute name, property
   *  name). `ignored` returns the original name for diagnostics. */
  name: string;
}

/** Attributes whose presence is the value — `disabled`, `hidden`, etc.
 *  In JSX we accept boolean `true`/`false` for these. */
const BOOLEAN_ATTRS: ReadonlySet<string> = new Set([
  'disabled', 'hidden', 'readonly', 'required', 'checked', 'selected',
  'multiple', 'autofocus', 'autoplay', 'controls', 'defer', 'loop',
  'muted', 'open', 'reversed', 'async', 'novalidate', 'formnovalidate',
  'itemscope', 'nomodule', 'allowfullscreen', 'default',
]);

/** Names that must always be set as JS properties on the DOM element, never
 *  as attributes — either because no attribute exists (`indeterminate`) or
 *  because the property is the source of truth (`value` on `<input>` after
 *  user types). */
const PROPERTY_ONLY: ReadonlySet<string> = new Set([
  'value', 'checked', 'selected', 'defaultValue', 'defaultChecked',
  'indeterminate', 'innerHTML', 'textContent', 'innerText',
  'srcObject', 'volume', 'muted', 'currentTime', 'playbackRate',
]);

export function classifyProp(name: string, elementType: string): PropRoute {
  if (name === 'ref')      return { kind: 'ref',     name };
  if (name === 'key')      return { kind: 'ignored', name };
  if (name === 'children') return { kind: 'ignored', name };

  // onXxx → event. Detect by 'on' prefix + capital letter or lowercase next char.
  // We don't require the third char to be uppercase — that would force users
  // to write `onmousedown` instead of `onMousedown` for natives. The rule:
  // any name starting with literal "on" followed by at least one more char.
  if (name.length > 2 && name[0] === 'o' && name[1] === 'n') {
    const rest = name.slice(2);
    // Convention: lowercase the first letter so onClick → click,
    // onItemAdded → itemAdded. Matches output() field-name semantics.
    const first = rest[0] ?? '';
    const eventName = first.toLowerCase() + rest.slice(1);
    return { kind: 'event', name: eventName };
  }

  // Escape hatches for explicit prop/attr routing when the heuristics don't fit.
  if (name.startsWith('attr:')) return { kind: 'attribute', name: name.slice(5) };
  if (name.startsWith('prop:')) return { kind: 'property',  name: name.slice(5) };

  // Custom elements (tag has a dash) default to property — that's how Web
  // Components expect rich values (signals, objects, callbacks).
  if (elementType.includes('-')) {
    return { kind: 'property', name };
  }

  // Property-only check goes first: names like `checked`/`selected` appear in
  // both sets, but the property is the source of truth for the live state
  // (attribute only seeds the initial value via `defaultChecked` etc.).
  if (PROPERTY_ONLY.has(name)) return { kind: 'property', name };
  if (BOOLEAN_ATTRS.has(name)) return { kind: 'boolean',  name };

  return { kind: 'attribute', name };
}
