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

export type PropKind = 'event' | 'ref' | 'attribute' | 'boolean' | 'property' | 'ignored' | 'bind' | 'style-var';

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

/** Standard DOM event types — all lowercase, since the browser dispatches them
 *  lowercased regardless of how you spell the attribute (`onClick`, `onclick`,
 *  `ONCLICK` all listen for "click"). When a JSX `onXxx` prop matches one of
 *  these (case-insensitively) we use the all-lowercase form for
 *  `addEventListener`. Custom events from `output()` fields preserve the
 *  field-name casing verbatim (`onItemAdded` → emit('itemAdded')). */
const NATIVE_DOM_EVENTS: ReadonlySet<string> = new Set([
  // Mouse
  'click', 'dblclick', 'mousedown', 'mouseup', 'mouseenter', 'mouseleave',
  'mousemove', 'mouseover', 'mouseout', 'contextmenu', 'auxclick',
  // Keyboard
  'keydown', 'keyup', 'keypress',
  // Focus
  'focus', 'blur', 'focusin', 'focusout',
  // Form
  'change', 'input', 'submit', 'reset', 'invalid', 'select',
  'beforeinput', 'formdata',
  // Clipboard
  'copy', 'cut', 'paste',
  // Composition (IME)
  'compositionstart', 'compositionend', 'compositionupdate',
  // Drag & drop
  'drag', 'dragstart', 'dragend', 'dragenter', 'dragleave', 'dragover', 'drop',
  // Touch
  'touchstart', 'touchmove', 'touchend', 'touchcancel',
  // Pointer
  'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerenter',
  'pointerleave', 'pointerover', 'pointerout', 'gotpointercapture', 'lostpointercapture',
  // Scroll / wheel
  'scroll', 'scrollend', 'wheel',
  // Media / load / progress
  'load', 'error', 'abort', 'beforeunload', 'unload',
  'loadstart', 'loadeddata', 'loadedmetadata', 'progress', 'canplay', 'canplaythrough',
  'play', 'playing', 'pause', 'ratechange', 'seeked', 'seeking', 'stalled',
  'suspend', 'timeupdate', 'volumechange', 'waiting', 'durationchange', 'ended', 'emptied',
  // Animation / transition
  'animationstart', 'animationend', 'animationiteration', 'animationcancel',
  'transitionstart', 'transitionend', 'transitionrun', 'transitioncancel',
  // Window / global
  'resize', 'orientationchange', 'beforematch', 'beforeprint', 'afterprint',
  'message', 'messageerror', 'online', 'offline', 'storage',
  'popstate', 'hashchange', 'pagehide', 'pageshow', 'visibilitychange',
  // Selection / toggle / dialog
  'selectstart', 'selectionchange', 'toggle', 'close', 'cancel',
  // Touch-related & misc
  'show', 'cuechange', 'securitypolicyviolation', 'slotchange',
]);

export function classifyProp(name: string, elementType: string): PropRoute {
  if (name === 'ref')      return { kind: 'ref',     name };
  if (name === 'key')      return { kind: 'ignored', name };
  if (name === 'children') return { kind: 'ignored', name };

  // onXxx → event. Detect by 'on' prefix + at least one more char.
  if (name.length > 2 && name[0] === 'o' && name[1] === 'n') {
    const rest = name.slice(2);
    // Native DOM events dispatch lowercased ("keydown", not "keyDown"), so
    // for any name whose lowercased form is a known native event we use the
    // all-lowercase event name. Custom events from `output()` fields keep
    // the field-name casing verbatim (`onItemAdded` → 'itemAdded').
    const lowered = rest.toLowerCase();
    if (NATIVE_DOM_EVENTS.has(lowered)) {
      return { kind: 'event', name: lowered };
    }
    // Default fallback: lowercase first letter only — matches output() field
    // names (`itemAdded`, `filterChanged`, etc.).
    const first = rest[0] ?? '';
    const eventName = first.toLowerCase() + rest.slice(1);
    return { kind: 'event', name: eventName };
  }

  // Escape hatches for explicit prop/attr routing when the heuristics don't fit.
  if (name.startsWith('attr:')) return { kind: 'attribute', name: name.slice(5) };
  if (name.startsWith('prop:')) return { kind: 'property',  name: name.slice(5) };

  // Two-way binding for form inputs:
  //   `<input bind:value={signal} />`     — Signal<string> bound to .value
  //   `<input bind:checked={signal} />`   — Signal<boolean> on checkbox
  // The runtime writes signal → element on every signal change AND
  // element → signal on every `input` event.
  if (name.startsWith('bind:')) return { kind: 'bind', name: name.slice(5) };

  // Reactive CSS variable / property:
  //   `<div style:--hue={signal} />`       — sets `--hue` CSS variable
  //   `<div style:color={signal} />`       — sets `color` regular property
  // The user writes the leading `--` explicitly for variables.
  if (name.startsWith('style:')) return { kind: 'style-var', name: name.slice(6) };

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
