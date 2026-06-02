/**
 * `_$createComponent(Tag, props)` — emitted by the compiler for every JSX
 * tag whose name starts with an uppercase letter (`<MyCard prop={x}/>`,
 * `<Show when={cond}>`, etc.).
 *
 * Dispatches based on what `Tag` is at runtime:
 *
 *   - **Class with `@Component({selector})`** → create the registered Custom
 *     Element via `document.createElement(selector)`, apply props as
 *     reactive setters, append children. This is what enables PascalCase
 *     usage in JSX for the same classes that work as `<my-card>` in HTML.
 *
 *   - **Plain function** → call `Tag(props)` wrapped in `untrack`. Used for
 *     control-flow primitives (`Show`, `For`, …) and user function-components.
 *     `untrack` ensures top-level signal reads inside the component body
 *     don't register the caller as an observer.
 *
 * The runtime check costs ~one if-branch per mount; cached `getComponent-
 * Selector` lookup keeps it cheap.
 */
import { untrack, getComponentSelector, ensureRegistered, isSignal } from '@flint/core';
import { _$effect } from './effect-bridge.js';
import { _$insert } from './insert.js';
import { _$className, _$setAttr, _$setBool, _$style, _$classList } from './setters.js';
import { _$on } from './events.js';
import { _$ref } from './refs.js';

const BOOLEAN_ATTRS = new Set([
  'disabled', 'checked', 'readonly', 'required', 'multiple', 'selected', 'open',
  'hidden', 'autofocus', 'autoplay', 'controls', 'loop', 'muted', 'reversed',
]);

export function _$createComponent<P, R>(Tag: unknown, props: P): R {
  // Try the Custom Element path first
  const selector = safeSelector(Tag);
  if (selector) {
    ensureRegistered(Tag as Parameters<typeof ensureRegistered>[0]);
    const el = document.createElement(selector);
    if (props && typeof props === 'object') {
      applyComponentProps(el, props as Record<string, unknown>);
    }
    return el as unknown as R;
  }
  // Function-component path (Show / For / user fn)
  return untrack(() => (Tag as (p: P) => R)(props));
}

function safeSelector(Tag: unknown): string | null {
  if (typeof Tag !== 'function') return null;
  try {
    return getComponentSelector(Tag as Parameters<typeof getComponentSelector>[0]) ?? null;
  } catch {
    return null;
  }
}

/**
 * Apply JSX props to a freshly-created Custom Element. Routes by name:
 *   - `ref`              → write into the ref
 *   - `class`/className  → reactive className setter
 *   - `style`            → reactive style
 *   - `classList`        → reactive classList object
 *   - `onXxx`            → addEventListener('xxx', fn)
 *   - boolean attrs      → setAttribute / removeAttribute reactively
 *   - everything else    → property setter on the element (which is the
 *     Custom Element's input() signal — we route through __setFromAttr if
 *     the field is itself a Signal, preserving the child's reactivity).
 *   - `children`         → append into light DOM (slot projection happens
 *     inside the CE on its own).
 */
function applyComponentProps(el: Element, props: Record<string, unknown>): void {
  for (const key of Object.keys(props)) {
    if (key === 'children' || key === 'key') continue;
    const value = props[key];

    if (key === 'ref') {
      _$ref(el, value as Parameters<typeof _$ref>[1]);
      continue;
    }
    if (key === 'class' || key === 'className') {
      _$effect(() => _$className(el, value as Parameters<typeof _$className>[1]));
      continue;
    }
    if (key === 'style') {
      _$effect(() => _$style(el as HTMLElement, value as Parameters<typeof _$style>[1]));
      continue;
    }
    if (key === 'classList') {
      _$effect(() => _$classList(el, value as Parameters<typeof _$classList>[1]));
      continue;
    }
    if (key.length > 2 && key.startsWith('on') && key[2]!.toUpperCase() === key[2]) {
      const rest = key.slice(2);
      const evName = rest[0]!.toLowerCase() + rest.slice(1);
      if (typeof value === 'function') _$on(el, evName, value as EventListener);
      continue;
    }
    if (BOOLEAN_ATTRS.has(key)) {
      _$effect(() => _$setBool(el, key, !!read(value)));
      continue;
    }
    // Default: write to property (which is the input field on Flint CEs)
    setPropertyReactive(el, key, value);
  }

  if (props.children !== undefined) {
    appendComponentChildren(el, props.children);
  }
}

function read(src: unknown): unknown {
  if (typeof src === 'function') return (src as () => unknown)();
  if (src && typeof src === 'object' && isSignal(src as object)) {
    return (src as { value: unknown }).value;
  }
  return src;
}

/**
 * Write `value` into `el[key]`. If `el[key]` is itself a Signal (e.g. an
 * `input()` field on a Flint Component), use the internal `__setFromAttr`
 * trusted-write path so we don't replace the signal field with a plain value.
 * Wraps in an effect if `value` is a function or Signal (reactive prop).
 */
function setPropertyReactive(el: Element, key: string, value: unknown): void {
  const write = (raw: unknown): void => {
    const target = el as unknown as Record<string, unknown>;
    const existing = target[key];
    if (existing && isSignal(existing as object)) {
      const trusted = existing as { value: unknown; __setFromAttr?: (v: unknown) => void };
      if (typeof trusted.__setFromAttr === 'function') trusted.__setFromAttr(raw);
      else trusted.value = raw;
    } else {
      target[key] = raw;
    }
  };

  if (typeof value === 'function') {
    _$effect(() => write((value as () => unknown)()));
    return;
  }
  if (value && typeof value === 'object' && isSignal(value as object)) {
    const sig = value as { value: unknown };
    _$effect(() => write(sig.value));
    return;
  }
  write(value);
}

function appendComponentChildren(el: Element, children: unknown): void {
  if (children == null || children === false || children === true) return;
  if (Array.isArray(children)) {
    for (const c of children) appendOneChild(el, c);
  } else {
    appendOneChild(el, children);
  }
}

function appendOneChild(el: Element, child: unknown): void {
  if (child == null || child === false || child === true) return;
  if (child instanceof Node) {
    el.appendChild(child);
    return;
  }
  if (typeof child === 'string' || typeof child === 'number') {
    el.appendChild(document.createTextNode(String(child)));
    return;
  }
  if (typeof child === 'function' || (child && typeof child === 'object' && isSignal(child as object))) {
    // Reactive child — anchor with a marker comment and use _$insert
    const marker = document.createComment('c');
    el.appendChild(marker);
    _$insert(el, child, marker);
    return;
  }
}
