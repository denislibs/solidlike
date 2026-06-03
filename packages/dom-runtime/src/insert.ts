/**
 * Reactive child insertion. The compiler emits `_$insert(parent, accessor, marker?)`
 * for every `{expr}` in JSX child position. Handles:
 *   - primitives: text node creation / mutation
 *   - null/undefined/boolean: clear slot
 *   - Node: direct insert/replace
 *   - Array<Node>: udomdiff-style positional diff (or mapArray for keyed)
 *   - function: wrap in _$effect, re-evaluate
 *
 * Compiler emits a marker comment when the slot is between sibling content
 * so we know its position in the parent's children.
 *
 * Adapted from dom-expressions/client.js:219 (`insert`) and :461 (`insertExpression`).
 */
import { _$effect } from './effect-bridge.js';

export function _$insert(
  parent: Node,
  accessor: unknown,
  marker?: Node | null,
  initial?: Current,
): void {
  // When inserting at a marker (multi mode), seed `current` with an empty
  // array so the first call goes through the array path — which respects
  // the marker via `insertBefore`. Without this, the Node branch would call
  // `parent.appendChild` (or `replaceChild(firstChild)`) and ignore the
  // marker entirely, mis-positioning the slot when siblings exist.
  // (Mirrors dom-expressions/client.js `insert()`.)
  if (marker !== undefined && marker !== null && initial === undefined) {
    initial = [];
  }
  // Signal → wrap as accessor thunk so the effect path subscribes
  if (
    accessor !== null &&
    typeof accessor === 'object' &&
    'subscribe' in (accessor as object) &&
    'value' in (accessor as object)
  ) {
    const sig = accessor as { value: unknown };
    accessor = () => sig.value;
  }
  if (typeof accessor !== 'function') {
    insertExpression(parent, accessor, initial, marker ?? null);
    return;
  }
  _$effect<Current>((current) => {
    return insertExpression(parent, (accessor as () => unknown)(), current, marker ?? null);
  }, initial);
}

// Internal representation of "what's mounted in this slot": always Node[] for
// multi mode (marker present), Node | string | undefined for non-multi.
type Current = Node[] | string | Node | undefined;

function insertExpression(
  parent: Node,
  value: unknown,
  current: Current,
  marker: Node | null,
): Current {
  if (value === current) return current;
  const t = typeof value;
  const multi = marker !== null;

  // Primitive: text node
  if (t === 'string' || t === 'number') {
    const str = String(value);
    if (current === str) return str;
    if (multi) {
      const arr = Array.isArray(current) ? current : [];
      let node: Text;
      if (arr[0] && arr[0].nodeType === 3) {
        node = arr[0] as Text;
        if (node.data !== str) node.data = str;
      } else {
        node = document.createTextNode(str);
      }
      return cleanChildren(parent, arr, marker, node);
    }
    if (typeof current === 'string') {
      (parent.firstChild as Text).data = str;
      return str;
    }
    parent.textContent = str;
    return str;
  }

  // Empty values: clear
  if (value == null || t === 'boolean') {
    return cleanChildren(parent, Array.isArray(current) ? current : [], marker);
  }

  // Node
  if (value instanceof Node) {
    if (Array.isArray(current)) {
      if (multi) return cleanChildren(parent, current, marker, value);
      cleanChildren(parent, current, null, value);
    } else if (current == null || current === '' || !parent.firstChild) {
      parent.appendChild(value);
    } else {
      parent.replaceChild(value, parent.firstChild);
    }
    return value;
  }

  // Array of nodes — flatten + positional diff
  if (Array.isArray(value)) {
    const flat: Node[] = [];
    flattenArray(value, flat);

    if (flat.length === 0) {
      return cleanChildren(parent, Array.isArray(current) ? current : [], marker);
    }

    if (Array.isArray(current) && current.length > 0) {
      reconcileArrays(parent, current, flat, marker);
    } else {
      if (current != null) cleanChildren(parent, Array.isArray(current) ? current : [], marker);
      for (const n of flat) parent.insertBefore(n, marker);
    }
    return flat;
  }

  return current;
}

function flattenArray(input: unknown[], out: Node[]): void {
  for (const item of input) {
    if (item == null || item === true || item === false) continue;
    if (item instanceof Node) out.push(item);
    else if (Array.isArray(item)) flattenArray(item, out);
    else out.push(document.createTextNode(String(item)));
  }
}

/**
 * Remove all nodes in `current` from `parent`, optionally leaving `replacement`
 * in their place. Returns the new "current" as an array (always for multi mode).
 *
 * Adapted from dom-expressions/client.js:587.
 */
function cleanChildren(
  parent: Node,
  current: Node[],
  marker: Node | null,
  replacement?: Node,
): Node[] {
  if (marker == null) {
    if (replacement) {
      parent.textContent = '';
      parent.appendChild(replacement);
      return [replacement];
    }
    parent.textContent = '';
    return [];
  }
  const node = replacement || document.createTextNode('');
  if (current.length > 0) {
    let inserted = false;
    for (let i = current.length - 1; i >= 0; i--) {
      const el = current[i] as ChildNode;
      if (node !== el) {
        const isParent = el.parentNode === parent;
        if (!inserted && i === 0) {
          if (isParent) parent.replaceChild(node, el);
          else parent.insertBefore(node, marker);
          inserted = true;
        } else if (isParent) {
          el.remove();
        }
      } else {
        inserted = true;
      }
    }
  } else {
    parent.insertBefore(node, marker);
  }
  return replacement ? [node] : [];
}

// ─── udomdiff-style positional reconcile for plain Node[] ─────────────────
// (Used when value is Array<Node> directly, not via _$mapArray.)
// Based on https://github.com/WebReflection/udomdiff (MIT).
//
// Moves use `parent.moveBefore(node, ref)` when available (Chromium 133+):
// unlike `insertBefore`, it preserves Custom Element state during the move
// (no disconnectedCallback → connectedCallback round-trip). Falls back to
// `insertBefore` everywhere else, including for first-time insertions
// (where the node isn't yet a child of `parent` and `moveBefore` would
// throw).
function placeBefore(parent: Node, node: Node, ref: Node | null): void {
  // moveBefore only works when `node` is already a child of `parent`.
  // First-time insertions still need insertBefore.
  if (node.parentNode === parent && typeof (parent as ParentMove).moveBefore === 'function') {
    (parent as ParentMove).moveBefore!(node, ref);
    return;
  }
  parent.insertBefore(node, ref);
}

interface ParentMove {
  moveBefore?: (node: Node, ref: Node | null) => void;
}

function reconcileArrays(parent: Node, a: Node[], b: Node[], anchor: Node | null): void {
  const aLength = a.length;
  let bEnd = b.length;
  let aEnd = aLength;
  let aStart = 0;
  let bStart = 0;
  let map: Map<Node, number> | null = null;

  while (aStart < aEnd || bStart < bEnd) {
    if (aEnd === aStart) {
      const node = bEnd < b.length
        ? (bStart ? b[bStart - 1]!.nextSibling : b[bEnd - bStart]!)
        : anchor;
      while (bStart < bEnd) placeBefore(parent, b[bStart++]!, node);
    } else if (bEnd === bStart) {
      while (aStart < aEnd) {
        if (!map || !map.has(a[aStart]!)) (a[aStart] as ChildNode).remove();
        aStart++;
      }
    } else if (a[aStart] === b[bStart]) {
      aStart++; bStart++;
    } else if (a[aEnd - 1] === b[bEnd - 1]) {
      aEnd--; bEnd--;
    } else if (a[aStart] === b[bEnd - 1] && b[bStart] === a[aEnd - 1]) {
      // swap — both nodes already in `parent`, so moveBefore preserves CE state
      const node = a[--aEnd]!.nextSibling;
      placeBefore(parent, b[bStart++]!, a[aStart++]!.nextSibling);
      placeBefore(parent, b[--bEnd]!, node);
      a[aEnd] = b[bEnd]!;
    } else {
      if (!map) {
        map = new Map();
        let i = bStart;
        while (i < bEnd) map.set(b[i]!, i++);
      }
      const index = map.get(a[aStart]!);
      if (index != null) {
        if (bStart < index && index < bEnd) {
          let i = aStart;
          let sequence = 1;
          let t: number | undefined;
          while (++i < aEnd && i < bEnd) {
            if ((t = map.get(a[i]!)) == null || t !== index + sequence) break;
            sequence++;
          }
          if (sequence > index - bStart) {
            const node = a[aStart]!;
            while (bStart < index) placeBefore(parent, b[bStart++]!, node);
          } else {
            parent.replaceChild(b[bStart++]!, a[aStart++]!);
          }
        } else {
          aStart++;
        }
      } else {
        (a[aStart++] as ChildNode).remove();
      }
    }
  }
}
