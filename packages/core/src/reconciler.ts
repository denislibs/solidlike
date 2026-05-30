import { parseTemplate, createPartFromMeta, getKey as getTemplateKey, isTemplateResult } from './template.js';
import type { TemplateResult } from './types.js';
import { commitFromValues, disposePart } from './parts.js';
import type { Part } from './parts.js';
import { warnOnce } from './dev.js';
import { JSX_NODE } from './jsx-types.js';
import type { JSXNode } from './jsx-types.js';

/** A render-able value the reconciler can drive — either an `html\`\`` template
 *  or a JSX node. Both share the same `MountedItem` shape but take different
 *  create/update paths internally. */
export type Renderable = TemplateResult | JSXNode;

function isJSXNode(value: unknown): value is JSXNode {
  return value !== null && typeof value === 'object'
    && (value as { [JSX_NODE]?: boolean })[JSX_NODE] === true;
}

/** Extract the `key` for reconciliation from either a TemplateResult (the
 *  `key=` attribute hole) or a JSX node (the `key` field set by jsx()/jsxs()). */
function getRenderKey(r: Renderable): unknown | undefined {
  if (isTemplateResult(r)) return getTemplateKey(r);
  return (r as JSXNode).key;
}

/** True when prev and next are structurally the same shape — same TemplateResult
 *  cache (strings identity) or same JSX tag. Reuses the item; only updates
 *  contents. */
function sameShape(prev: Renderable, next: Renderable): boolean {
  if (isTemplateResult(prev) && isTemplateResult(next)) {
    return prev.strings === next.strings;
  }
  if (isJSXNode(prev) && isJSXNode(next)) {
    return prev.type === next.type;
  }
  return false;
}

/** Update an existing item in place to match the new render value.
 *  - **Templates**: same `parts` array stays; we just hand the new `values`
 *    to each part. DOM identity preserved end-to-end.
 *  - **JSX (single root element)**: keep the root Element, dispose its old
 *    parts, then re-apply props + children directly onto that same Element
 *    via the JSX patch hook. Root DOM identity preserved (FLIP, focus, 3rd-
 *    party widget state); inner children may be rebuilt.
 *  - **JSX (Fragment or no single root)**: dispose & re-mount — slot position
 *    is preserved but inner identity is not. Wrap children in a single element
 *    if you need stable inner identity for keyed lists.
 */
function updateItem(item: MountedItem, next: Renderable, parent: Node): void {
  if (isTemplateResult(item.result) && isTemplateResult(next)) {
    for (const sub of item.parts) commitFromValues(sub, next.values);
    item.result = next;
    return;
  }
  if (isJSXNode(item.result) && isJSXNode(next)) {
    // In-place patch on the root element when both old and new are single-
    // element JSX nodes (same tag, not Fragments). Keeps DOM identity.
    const rootEl = singleElementRoot(item.nodes);
    if (rootEl && typeof next.type === 'string') {
      for (const sub of item.parts) disposePart(sub);
      // Custom Elements own their light/shadow DOM content — calling render()
      // is their job, and the props we re-apply below will trigger reactive
      // re-render via their `input()` signals. Clearing children here would
      // wipe the component's rendered output. For plain HTML, we still need
      // to clear so the new JSX children replace the old ones.
      if (!(next.type as string).includes('-')) {
        while (rootEl.firstChild) rootEl.removeChild(rootEl.firstChild);
      }
      item.parts = patchJSXForReconciler(next, rootEl);
      item.result = next;
      return;
    }
    // Fragment or shape mismatch — dispose & re-mount in place.
    const anchor = item.nodes[0] ?? null;
    for (const sub of item.parts) disposePart(sub);
    for (const n of item.nodes) (n as ChildNode).remove?.();
    const fragment = document.createDocumentFragment();
    const mounted = mountJSXForReconciler(next, fragment, nsOf(parent));
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(fragment, anchor);
    } else {
      parent.appendChild(fragment);
    }
    item.nodes = mounted.nodes;
    item.parts = mounted.parts;
    item.result = next;
    return;
  }
  // Shape change — shouldn't happen if sameShape() was true. Defensive.
  for (const sub of item.parts) disposePart(sub);
  for (const n of item.nodes) (n as ChildNode).remove?.();
  const created = createItem(next, nsOf(parent));
  for (const n of created.nodes) parent.appendChild(n);
  item.nodes = created.nodes;
  item.parts = created.parts;
  item.result = next;
}

function singleElementRoot(nodes: Node[]): Element | null {
  if (nodes.length !== 1) return null;
  const n = nodes[0]!;
  return n.nodeType === Node.ELEMENT_NODE ? (n as Element) : null;
}

/**
 * Insert one or more freshly-created nodes into `parent` before `before`.
 * Single-node case bypasses the fragment (allocating a fragment for one node
 * is pure overhead). Multi-node case wraps in a DocumentFragment so the
 * browser performs a single layout invalidation instead of N.
 */
function insertNodes(parent: Node, nodes: Node[], before: Node): void {
  if (nodes.length === 1) {
    parent.insertBefore(nodes[0]!, before);
    return;
  }
  const frag = document.createDocumentFragment();
  for (const n of nodes) frag.appendChild(n);
  parent.insertBefore(frag, before);
}

/** Node-prototype shape with the optional `moveBefore` extension. */
interface NodeWithMoveBefore {
  moveBefore?(node: Node, child: Node | null): void;
}

/**
 * Reorder already-connected nodes within `parent` to land before `before`.
 * Prefers `moveBefore` (Chromium 133+, Safari TP) — that API atomically moves
 * a connected node without firing `disconnectedCallback` / `connectedCallback`,
 * so Custom Elements keep their parts, injectors, listeners and animations
 * across keyed reorders. Falls back to plain `insertBefore` everywhere else.
 *
 * The capability is re-probed on every call (cheap prototype lookup) so test
 * mocks that install `Node.prototype.moveBefore` are picked up without a
 * module reload.
 */
function moveNodes(parent: Node, nodes: Node[], before: Node): void {
  const move = (parent as Node & NodeWithMoveBefore).moveBefore;
  if (typeof move === 'function') {
    for (const n of nodes) move.call(parent, n, before);
    return;
  }
  for (const n of nodes) parent.insertBefore(n, before);
}

export interface MountedItem {
  nodes: Node[];
  parts: Part[];
  result: Renderable;
}

export function reconcileIndexed(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: Renderable[]
): MountedItem[] {
  const next: MountedItem[] = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i]!;
    if (i < prev.length && sameShape(prev[i]!.result, result)) {
      const item = prev[i]!;
      updateItem(item, result, parent);
      next.push(item);
    } else {
      if (i < prev.length) {
        for (const sub of prev[i]!.parts) disposePart(sub);
        for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
      }
      const created = createItem(result, nsOf(parent));
      insertNodes(parent, created.nodes, marker);
      next.push(created);
    }
  }
  for (let i = results.length; i < prev.length; i++) {
    for (const sub of prev[i]!.parts) disposePart(sub);
    for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
  }
  return next;
}

export function createItem(result: Renderable, parentNs?: string | null): MountedItem {
  if (isTemplateResult(result)) {
    const parsed = parseTemplate(result);
    // importNode (not cloneNode) crosses from <template>'s inert document into
    // the main document, upgrading any registered custom elements as a side
    // effect. See template.ts mount() for the full reasoning.
    const fragment = document.importNode(parsed.fragment, true) as DocumentFragment;
    const nodes = [...fragment.childNodes];
    const parts = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
    for (const part of parts) commitFromValues(part, result.values);
    return { nodes, parts, result };
  }
  // JSXNode — mount into a fragment, return its nodes + parts. `parentNs` is
  // threaded through so children of an <svg> in a keyed list correctly mount
  // in the SVG namespace.
  const fragment = document.createDocumentFragment();
  const mounted = mountJSXForReconciler(result, fragment, parentNs ?? null);
  return { nodes: mounted.nodes, parts: mounted.parts, result };
}

export function reconcile(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: Renderable[]
): MountedItem[] {
  const allKeyed = results.length > 0 && results.every(r => getRenderKey(r) !== undefined);
  const oldKeyed = prev.length === 0 || prev.every(it => getRenderKey(it.result) !== undefined);
  if (allKeyed && oldKeyed) return reconcileKeyed(parent, marker, prev, results);
  // Warn once if a multi-item list reaches the indexed (positional) path
  // because keys are missing or mixed. Indexed reconciliation tears items
  // down and re-creates them on reorder rather than moving — bad for DOM
  // identity, focus, animations and Custom Element lifecycle. Single-item
  // lists are exempt: there's nothing to reorder.
  if (results.length > 1 && !allKeyed) {
    const someKeyed = results.some(r => getRenderKey(r) !== undefined);
    if (someKeyed) {
      warnOnce(
        'mixed-keys',
        `List of ${results.length} items has keys on some items but not all — ` +
        `the reconciler falls back to index-based diffing for the whole list. ` +
        `Either add \`key=\` to every item or remove all keys.`,
      );
    } else {
      warnOnce(
        'no-keys',
        `List of ${results.length} items rendered without keys. The reconciler ` +
        `is using index-based diffing — items will be torn down and re-created ` +
        `on reorder instead of moved (Custom Element lifecycle, focus, refs and ` +
        `animations are lost). Add a stable \`key=\${item.id}\` to each item.`,
      );
    }
  }
  return reconcileIndexed(parent, marker, prev, results);
}

function reconcileKeyed(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: Renderable[]
): MountedItem[] {
  const oldByKey = new Map<unknown, MountedItem>();
  for (const item of prev) {
    const k = getRenderKey(item.result);
    if (oldByKey.has(k)) {
      warnOnce(`dup-key:${String(k)}`, `Duplicate key "${String(k)}" in keyed list. Keys must be unique; only the last item with this key will be reused on update.`);
    }
    oldByKey.set(k, item);
  }
  const seenNewKeys = new Set<unknown>();
  for (const r of results) {
    const k = getRenderKey(r);
    if (seenNewKeys.has(k)) {
      warnOnce(`dup-key:${String(k)}`, `Duplicate key "${String(k)}" in keyed list. Keys must be unique; only the last item with this key will be reused on update.`);
    }
    seenNewKeys.add(k);
  }
  const next: MountedItem[] = [];
  let cursor: Node = marker;
  for (let i = results.length - 1; i >= 0; i--) {
    const result = results[i]!;
    const key = getRenderKey(result);
    let item = oldByKey.get(key);
    if (item && sameShape(item.result, result)) {
      oldByKey.delete(key);
      updateItem(item, result, parent);
      const last = item.nodes[item.nodes.length - 1]!;
      if (last.nextSibling !== cursor) {
        // Existing nodes — use moveBefore where available so connected Custom
        // Elements don't get torn down on every reorder.
        moveNodes(parent, item.nodes, cursor);
      }
    } else {
      if (item) {
        // Same key, different shape (template→JSX, div→span). Dispose then
        // re-create. Rare in practice; could optimise later.
        oldByKey.delete(key);
        for (const sub of item.parts) disposePart(sub);
        for (const n of item.nodes) (n as ChildNode).remove?.();
      }
      item = createItem(result, nsOf(parent));
      insertNodes(parent, item.nodes, cursor);
    }
    cursor = item.nodes[0]!;
    next.unshift(item);
  }
  for (const stale of oldByKey.values()) {
    for (const sub of stale.parts) disposePart(sub);
    for (const n of stale.nodes) (n as ChildNode).remove?.();
  }
  return next;
}

// ─── JSX mount adapter (injected by jsx-mount.ts) ───────────────────────────
// reconciler must not hard-import jsx-mount (we want template-only projects
// to tree-shake JSX completely). The JSX runtime registers its mount function
// here at module load.

type JSXMountFn = (node: JSXNode, container: Node, parentNs?: string | null) => { nodes: Node[]; parts: Part[] };
type JSXPatchFn = (node: JSXNode, target: Element) => Part[];

let jsxMount: JSXMountFn | null = null;
let jsxPatch: JSXPatchFn | null = null;

export function _setJSXMountForReconciler(fn: JSXMountFn | null): void {
  jsxMount = fn;
}

export function _setJSXPatchForReconciler(fn: JSXPatchFn | null): void {
  jsxPatch = fn;
}

function mountJSXForReconciler(node: JSXNode, container: Node, parentNs?: string | null): { nodes: Node[]; parts: Part[] } {
  if (!jsxMount) {
    throw new Error(
      'Flint: JSX node in a reconciled list but the JSX runtime is not loaded. ' +
      'Import @flint/core/jsx-runtime somewhere in your entry.',
    );
  }
  return jsxMount(node, container, parentNs);
}

/** Read namespace from a parent node — Element for real DOM, falls back to
 *  null for DocumentFragment / Document parents (no namespace context). */
function nsOf(node: Node): string | null {
  return (node as Element).namespaceURI ?? null;
}

function patchJSXForReconciler(node: JSXNode, target: Element): Part[] {
  if (!jsxPatch) {
    throw new Error(
      'Flint: JSX patch requested without the JSX runtime loaded. ' +
      'Import @flint/core/jsx-runtime somewhere in your entry.',
    );
  }
  return jsxPatch(node, target);
}
