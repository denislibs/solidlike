import { parseTemplate, createPartFromMeta, getKey } from './template.js';
import type { TemplateResult } from './types.js';
import { commitPart, disposePart } from './parts.js';
import type { Part } from './parts.js';
import { warnOnce } from './dev.js';

export interface MountedItem {
  nodes: Node[];
  parts: Part[];
  result: TemplateResult;
}

export function reconcileIndexed(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: TemplateResult[]
): MountedItem[] {
  const next: MountedItem[] = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i]!;
    if (i < prev.length && prev[i]!.result.strings === result.strings) {
      const item = prev[i]!;
      for (let p = 0; p < item.parts.length; p++) commitPart(item.parts[p]!, result.values[p]);
      item.result = result;
      next.push(item);
    } else {
      if (i < prev.length) {
        for (const sub of prev[i]!.parts) disposePart(sub);
        for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
      }
      const created = createItem(result);
      for (const n of created.nodes) parent.insertBefore(n, marker);
      next.push(created);
    }
  }
  for (let i = results.length; i < prev.length; i++) {
    for (const sub of prev[i]!.parts) disposePart(sub);
    for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
  }
  return next;
}

export function createItem(result: TemplateResult): MountedItem {
  const parsed = parseTemplate(result);
  // importNode (not cloneNode) crosses from <template>'s inert document into
  // the main document, upgrading any registered custom elements as a side
  // effect. See template.ts mount() for the full reasoning.
  const fragment = document.importNode(parsed.fragment, true) as DocumentFragment;
  const nodes = [...fragment.childNodes];
  const parts = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  for (let i = 0; i < parts.length; i++) commitPart(parts[i]!, result.values[i]);
  return { nodes, parts, result };
}

export function reconcile(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: TemplateResult[]
): MountedItem[] {
  const allKeyed = results.length > 0 && results.every(r => getKey(r) !== undefined);
  const oldKeyed = prev.length === 0 || prev.every(it => getKey(it.result) !== undefined);
  if (allKeyed && oldKeyed) return reconcileKeyed(parent, marker, prev, results);
  return reconcileIndexed(parent, marker, prev, results);
}

function reconcileKeyed(
  parent: Node,
  marker: Node,
  prev: MountedItem[],
  results: TemplateResult[]
): MountedItem[] {
  const oldByKey = new Map<unknown, MountedItem>();
  for (const item of prev) {
    const k = getKey(item.result);
    if (oldByKey.has(k)) {
      warnOnce(`dup-key:${String(k)}`, `Duplicate key "${String(k)}" in keyed list. Keys must be unique; only the last item with this key will be reused on update.`);
    }
    oldByKey.set(k, item);
  }
  // also warn on duplicate keys in the new array
  const seenNewKeys = new Set<unknown>();
  for (const r of results) {
    const k = getKey(r);
    if (seenNewKeys.has(k)) {
      warnOnce(`dup-key:${String(k)}`, `Duplicate key "${String(k)}" in keyed list. Keys must be unique; only the last item with this key will be reused on update.`);
    }
    seenNewKeys.add(k);
  }
  const next: MountedItem[] = [];
  let cursor: Node = marker;
  for (let i = results.length - 1; i >= 0; i--) {
    const result = results[i]!;
    const key = getKey(result);
    let item = oldByKey.get(key);
    if (item) {
      oldByKey.delete(key);
      for (let p = 0; p < item.parts.length; p++) commitPart(item.parts[p]!, result.values[p]);
      item.result = result;
      const last = item.nodes[item.nodes.length - 1]!;
      if (last.nextSibling !== cursor) {
        for (const n of item.nodes) parent.insertBefore(n, cursor);
      }
    } else {
      item = createItem(result);
      for (const n of item.nodes) parent.insertBefore(n, cursor);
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
