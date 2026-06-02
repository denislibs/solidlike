/**
 * Specialised DOM attribute / property setters. Each function is what the
 * compiler emits for one dynamic binding — replacing our former pipeline of
 * `classifyProp + commitPart + reactive + write`. One direct call per dynamic
 * point, no allocation, no switch.
 *
 * Shape conventions:
 *   - source can be a primitive (one-shot write),
 *     a Signal-shaped object (`.value`),
 *     or a thunk (re-evaluates reactively on signal reads inside).
 *   - returns void; reactive wrapping is the compiler's job at the call site.
 *     (Compiler emits `_$effect(() => _$className(el, src))` when src is dynamic.)
 */
import type { Signal } from '@flint/core';

type Source<T> = T | Signal<T> | (() => T);

function read<T>(src: Source<T>): T {
  if (typeof src === 'function') return (src as () => T)();
  if (src && typeof (src as Signal<T>).value !== 'undefined' && 'subscribe' in (src as object)) {
    return (src as Signal<T>).value;
  }
  return src as T;
}

/** Set `el.className`. Faster than setAttribute('class', …) in most engines. */
export function _$className(el: Element, src: Source<string | null | undefined>): void {
  const v = read(src);
  if (v == null) el.removeAttribute('class');
  else (el as HTMLElement).className = String(v);
}

/** Set arbitrary HTML attribute. null/undefined removes. */
export function _$setAttr(el: Element, name: string, src: Source<unknown>): void {
  const v = read(src);
  if (v == null) el.removeAttribute(name);
  else el.setAttribute(name, String(v));
}

/** Set namespaced attribute (xlink:, xml:). */
export function _$setAttrNS(el: Element, ns: string, name: string, src: Source<unknown>): void {
  const v = read(src);
  if (v == null) el.removeAttributeNS(ns, name);
  else el.setAttributeNS(ns, name, String(v));
}

/** Set boolean attribute (presence = true). */
export function _$setBool(el: Element, name: string, src: Source<boolean>): void {
  read(src) ? el.setAttribute(name, '') : el.removeAttribute(name);
}

/**
 * Set a DOM property: `el[name] = read(src)`.
 *
 * If `el[name]` is itself a Signal (e.g. an `input()` field on a Flint
 * Custom Element), route through the internal `__setFromAttr` trusted-write
 * path so we don't *replace* the signal field with a plain value — that
 * would break the field's `.subscribe` contract and crash subscribers.
 */
export function _$setProp(el: Element, name: string, src: Source<unknown>): void {
  const value = read(src);
  const target = el as unknown as Record<string, unknown>;
  const existing = target[name];
  if (
    existing && typeof existing === 'object'
    && 'subscribe' in (existing as object)
    && 'value' in (existing as object)
  ) {
    const sig = existing as { value: unknown; __setFromAttr?: (v: unknown) => void };
    if (typeof sig.__setFromAttr === 'function') sig.__setFromAttr(value);
    else sig.value = value;
    return;
  }
  target[name] = value;
}

/**
 * Style setter. Accepts a string (assign to cssText) or an object diff'd
 * against `prev` — returns the new `prev` so the compiler emits something like
 * `let _prev = undefined; _$effect(c => _$style(el, src, c), _prev)`.
 *
 * Adapted from dom-expressions/client.js:168.
 */
export function _$style(
  el: HTMLElement | SVGElement,
  src: Source<string | Record<string, string | null | undefined> | null | undefined>,
  prev?: string | Record<string, string | null | undefined>,
): string | Record<string, string | null | undefined> | undefined {
  const value = read(src);
  if (value == null) {
    el.removeAttribute('style');
    return undefined;
  }
  if (typeof value === 'string') {
    el.style.cssText = value;
    return value;
  }
  // object diff
  let prevObj: Record<string, string | null | undefined> | undefined;
  if (typeof prev === 'string') {
    el.style.cssText = '';
    prevObj = {};
  } else {
    prevObj = prev || {};
  }
  // remove keys absent in value
  for (const s in prevObj) {
    if (value[s] == null) {
      el.style.removeProperty(s);
      delete prevObj[s];
    }
  }
  // set keys whose value changed
  for (const s in value) {
    const v = value[s];
    if (v !== prevObj[s]) {
      el.style.setProperty(s, v ?? '');
      prevObj[s] = v;
    }
  }
  return prevObj;
}

/** Single CSS property setter. For `style:--color={...}` namespaced JSX. */
export function _$styleProp(el: HTMLElement | SVGElement, name: string, src: Source<unknown>): void {
  const v = read(src);
  if (v == null) el.style.removeProperty(name);
  else el.style.setProperty(name, String(v));
}

/**
 * classList object diff. `{ active: true, error: false }` toggles per key.
 * Returns updated `prev` for compiler-managed threading.
 *
 * Adapted from dom-expressions/client.js:148.
 */
export function _$classList(
  el: Element,
  src: Source<Record<string, boolean | null | undefined> | null | undefined>,
  prev: Record<string, boolean> = {},
): Record<string, boolean> {
  const value = read(src) || {};
  const next: Record<string, boolean> = {};
  // remove classes present in prev but not in (truthy) value
  for (const k of Object.keys(prev)) {
    if (!value[k]) el.classList.remove(k);
  }
  // add classes from value if changed
  for (const k of Object.keys(value)) {
    const on = !!value[k];
    next[k] = on;
    if (on && !prev[k]) el.classList.add(k);
  }
  return next;
}
