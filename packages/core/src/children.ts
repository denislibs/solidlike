/**
 * `children(thunk)` — resolve a component's children prop into a stable,
 * cached, flat `Node[]` view that can be read repeatedly without
 * re-evaluating thunks.
 *
 * Equivalent of Solid's `children(() => props.children)` helper.
 *
 * Why this exists:
 *   - Compiler emits `props.children` as a getter — every read re-runs
 *     the expression behind it (deliberately, so reactivity flows).
 *   - When a component needs to INSPECT children (count them, attach
 *     classes, distribute them to slots), running the thunk on every
 *     read both blows up complexity and may rebuild DOM nodes on
 *     repeated access.
 *   - `children()` reads the thunk ONCE per reactive change, flattens the
 *     result, and exposes a stable Accessor so consumer code can hit
 *     `.value` as many times as it wants per "render pass" without
 *     re-paying the cost.
 *
 * ```tsx
 * const Tabs = (props: { children?: Children }) => {
 *   const items = children(() => props.children);
 *   // items.value is now a stable Node[] — count, iterate, decorate freely
 *   return (
 *     <div role="tablist">
 *       {() => items.value.map((tab, i) =>
 *         <div role="tab" aria-selected={i === 0}>{tab}</div>
 *       )}
 *     </div>
 *   );
 * };
 * ```
 *
 * Reactive: when `thunk()` returns a new value (parent's children
 * actually changed), the memoised value updates and consumers re-run.
 * No reactivity = no re-evaluation.
 */
import { derived } from './signal.js';
import type { Signal } from './types.js';

export interface ChildrenHelper {
  /** Stable, flattened `Node[]` view of the resolved children. Reading
   *  inside a tracking scope subscribes to changes; reading outside is a
   *  one-shot peek. */
  readonly value: Node[];
}

export function children(thunk: () => unknown): ChildrenHelper {
  const memo = derived(() => flatten(thunk()));
  return {
    get value(): Node[] { return memo.value; },
  };
}

/**
 * Flatten anything a component might return as `children` into a flat
 * Node[]. Handles:
 *   - null / undefined / boolean → dropped
 *   - Node → kept
 *   - Array → recursively flattened
 *   - function (thunk) → called, result flattened (handles compiler's
 *     getter children that returned a thunk for further deferral)
 *   - primitive (string / number) → wrapped in a Text node
 */
function flatten(value: unknown): Node[] {
  const out: Node[] = [];
  walk(value, out);
  return out;
}

function walk(value: unknown, out: Node[]): void {
  if (value == null || value === true || value === false) return;
  if (value instanceof Node) { out.push(value); return; }
  if (Array.isArray(value)) {
    for (const v of value) walk(v, out);
    return;
  }
  if (typeof value === 'function') {
    walk((value as () => unknown)(), out);
    return;
  }
  // Primitive — produce a text node.
  out.push(document.createTextNode(String(value)));
}

// Note: ChildrenHelper.value returns a fresh-each-time array reference if the
// underlying `derived` re-runs; identical content across renders won't dedupe
// at the array level. That matches Solid's children() semantics.
//
// `Signal<...>` import kept for typed re-exports elsewhere if needed; the
// helper itself doesn't expose it.
export type { Signal };
