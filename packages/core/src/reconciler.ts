import { parseTemplate, createPartFromMeta } from './template.js';
import type { TemplateResult } from './types.js';
import { commitPart, disposePart } from './parts.js';
import type { Part } from './parts.js';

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
  const fragment = parsed.fragment.cloneNode(true) as DocumentFragment;
  const nodes = [...fragment.childNodes];
  const parts = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  for (let i = 0; i < parts.length; i++) commitPart(parts[i]!, result.values[i]);
  return { nodes, parts, result };
}
