# Часть 37. Surplus Runtime — `insert.ts`, `content.ts`, `dom.ts`, `spread.ts`

Файлы:
- `references/surplus/src/runtime/dom.ts` (37 строк) — DOM creation helpers
- `references/surplus/src/runtime/spread.ts` (35 строк) — spread attribute applier
- `references/surplus/src/runtime/insert.ts` (152 строки) — content insertion (range-based)
- `references/surplus/src/runtime/content.ts` (415 строк) — content management с LIS reconciler

Plus `runtime/fieldData.ts` (156 строк, identical to compiler version — Часть 35) и `runtime/index.ts` (5 строк barrel).

**Это runtime** что compiler-generated код вызывает. Final piece of Surplus puzzle.

---

## 37.1. `index.ts` — barrel export (5 строк)

```ts
export { insert } from './insert';
export { content } from './content';
export * from './dom';
export { spread, assign } from './spread';
export { default as S } from 's-js';
```

Re-exports + bundles **S.js** as `Surplus.S`. So compiled code can use `Surplus.S.effect(...)` without separate import.

---

## 37.2. `dom.ts` — DOM creation helpers (37 строк)

```ts
const svgNS = "http://www.w3.org/2000/svg";

export function createElement(tag : string, className : string | null, parent : HTMLElement | null) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (parent) parent.appendChild(el);
    return el;
}

export function createSvgElement(tag : string, className : string | null, parent : HTMLElement | null) {
    var el = document.createElementNS(svgNS, tag);
    if (className) el.setAttribute("class", className);
    if (parent) parent.appendChild(el);
    return el;
}

export function createComment(text : string, parent : HTMLElement) {
    var comment = document.createComment(text);
    parent.appendChild(comment);
    return comment;
}

export function createTextNode(text : string, parent : HTMLElement) {
    var node = document.createTextNode(text);
    parent.appendChild(node);
    return node;
}

export function setAttribute(node : Element, name : string, value : any) {
    if (value === false || value === null || value === undefined) node.removeAttribute(name);
    else node.setAttribute(name, value);
}

export function setAttributeNS(node : Element, namespace : string, name : string, value : any) {
    if (value === false || value === null || value === undefined) node.removeAttributeNS(namespace, name);
    else node.setAttributeNS(namespace, name, value);
}
```

**Trivial wrappers** over DOM API. 5 helpers:
- **`createElement(tag, className, parent)`** — `document.createElement` + optional className + optional appendChild.
- **`createSvgElement`** — SVG version, uses `class` attribute (не `className` property).
- **`createComment`** / **`createTextNode`** — straightforward.
- **`setAttribute`** / **`setAttributeNS`** — с null/undefined/false → removeAttribute.

**Why these wrappers**?
1. **Inline className + parent** — saves 2 statements per element. Compiler шortcut (Часть 36).
2. **Null-handling в setAttribute** — DOM `setAttribute(name, null)` would set "null" string. Wrapper removes attribute instead.
3. **SVG namespace** centralized.

Total ~30 LOC of pure plumbing. Solid'овский equivalent (client.js — Часть 18-19) has 635 LOC с many more helpers (insert/template/spread/event delegation/hydration).

---

## 37.3. `spread.ts` — spread attribute applier (35 строк)

```ts
import { setAttribute } from './dom';
import { getFieldData, FieldData, FieldFlags } from './fieldData';
import { setAttributeNS } from './index';

export type PropObj = { [ name : string ] : any };

export function assign(a : PropObj, b : PropObj) {
    var props = Object.keys(b);
    for (var i = 0, len = props.length; i < len; i++) {
        var name = props[i];
        a[name] = b[name];
    }
}

export function spread(node : HTMLElement, obj : PropObj, svg : boolean) {
    var props = Object.keys(obj);
    for (var i = 0, len = props.length; i < len; i++) {
        var name = props[i];
        setField(node, name, obj[name], svg);
    }
}

function setField(node : HTMLElement | SVGElement, field : string, value : any, svg : boolean) {
    var [ name, namespace, flags ] = getFieldData(field, svg),
        type = flags & FieldFlags.Type;
    if (type === FieldFlags.Property) {
        if (namespace) node = (node as any)[namespace];
        (node as any)[name] = value;
    } else if (type === FieldFlags.Attribute) {
        if (namespace) setAttributeNS(node, namespace, name, value);
        else setAttribute(node, name, value);
    } else if (type === FieldFlags.Assign) {
        if (value && typeof value === 'object') assign(node.style, value);
    }
}
```

### `assign(a, b)` (S:8-14)

Manual `Object.assign` reimplementation. Copies properties from b to a.

Why custom? Adam'а в 2017 — `Object.assign` not universal yet (IE11 didn't have it). Manual loop polyfill.

Modern code would use `Object.assign(a, b)` directly.

### `spread(node, obj, svg)` (S:16-22)

Walks all keys in obj, calls `setField` для каждого. Distributes props across node.

Used когда compiler emits:
```js
Surplus.spread(__el, spreadProps, isSVG);
```

For `<div {...spreadProps}/>`.

### `setField(node, field, value, svg)` (S:24-35)

Dispatch using `getFieldData` (Часть 35):
- **Property** → `node[name] = value` (or `node[namespace][name] = value` for `style.color`).
- **Attribute** → `setAttributeNS` or `setAttribute`.
- **Assign** (style) → object.assign style properties.

**Mirror of compiler's setField logic** (Часть 36). Same fieldData dispatching, but at runtime для dynamic spreads.

---

## 37.4. `insert.ts` — content insertion (152 строки)

**Insert single reactive expression** into DOM range. Called когда compiler emits:
```js
Surplus.insert(__range, expr);
```

`__range = { start: anchor, end: anchor }` — range markers (text nodes).

### Setup (S:1-21)

```ts
import { S } from './index';

const DOCUMENT_FRAGMENT_NODE = 11,
    TEXT_NODE = 3;

export interface Range {
    start : Node,
    end : Node
}

export type InsertScalar = string | number | boolean | null | undefined | Node;
export type InsertArray = InsertScalar[] | (InsertScalar | InsertScalar[])[] | (InsertScalar | (InsertScalar | InsertScalar[])[])[];
export type InsertValue = InsertScalar | InsertArray | (() => InsertValue);
```

TypeScript can't fully type recursive arrays — Adam manually unrolls 3 levels. Good enough for typical JSX.

### `insert(range, value)` main function (S:16-152)

```ts
export function insert(range : Range, value : InsertValue) {
    var parent = range.start.parentNode!, 
        test = range.start,
        good = null as Node | null,
        t = typeof value;

    if (t === 'string' || t === 'number') {
        // ... text handling
    } else if (value instanceof Node) {
        // ... single node handling
    } else if (Array.isArray(value)) {
        insertArray(value);
    } else if (value instanceof Function) {
        S(function () {
            insert(range, (value as () => InsertValue)());
        });
        good = range.end;
    } else if (value !== null && value !== undefined && value !== true && value !== false) {
        // ... else stringify
    }

    if (good === null) {
        // ... empty content handling
    }

    // remove anything left after the good cursor from the insert range
    while (good !== range.end) {
        test = range.end;
        range.end = test.previousSibling!;
        parent.removeChild(test);
    }

    return range;

    function insertArray(array : InsertValue[]) {
        // ... array iteration with insert/replace
    }
}
```

### Dispatch на value type

**String/number**: reuse existing Text node if possible (`test.data = value`), else create new и replace.

**Node**: replaceChild if different node. Update range endpoints if affected.

**Array**: delegate to `insertArray` (nested function).

**Function**: wrap в `S(() => insert(range, value()))` — reactive insertion. Re-runs when deps change.

**Null/undefined/boolean**: treat as empty (later code handles).

**Other (objects, etc.)**: stringify via `value.toString()`.

### Final cleanup (S:91-95)

```ts
while (good !== range.end) {
    test = range.end;
    range.end = test.previousSibling!;
    parent.removeChild(test);
}
```

After processing, anything after `good` is stale. Remove backwards.

### `insertArray(array)` (S:99-151)

Inner function. Walks array elements. Two paths:

**Past end of current range** (`good === range.end`):
- Append new nodes after good.
- Update range.end.

**Within current range**:
- For each value:
  - Node match (`test === value`) → just advance test.
  - Node different → replace/insert + advance.
  - Array → recursive.
  - Else → stringify, reuse text node or create new.

This is **simpler than content.ts reconciler** — sequential walk, not LIS optimization.

For most cases `insert` handles single expressions. `content` handles entire children arrays.

---

## 37.5. `content.ts` — content management (415 строк)

**Биггерт runtime file**. Handles `<div>{expr}</div>` when expr is the entire content (no surrounding text).

```ts
export function content(parent : HTMLElement, value : InsertValue, current : string | Node | Node[]) : string | Node | Node[]
```

`current` carries previous value (state across re-runs). Returned value becomes next `current`.

### Dispatch (S:5-69)

Similar to `insert` but operates on **parent's full content** vs range:
- **Same value** → noop.
- **String/number** → set textContent or update Text node's data.
- **Null/boolean** → `clear(parent)`.
- **Function** → `S(() => current = content(parent, value(), current))` — reactive.
- **Node** → replace.
- **Array** → normalize + reconcile.

### Single text optimization (S:11-15)

```ts
if (current !== "" && typeof current === 'string') {
    current = (parent.firstChild as Text).data = value as string;
} else {
    current = parent.textContent = value as string;
}
```

If previous was string → there's a Text node child → set its `.data` directly. Faster than `parent.textContent = value` (which recreates Text node).

If previous wasn't string → use `parent.textContent = value` (clears + adds Text).

Same trick как dom-expressions/insertExpression (Часть 18).

### `reconcileArrays(parent, ns, us)` — **the LIS reconciler** (S:90-307)

**Самая сложная функция** в Surplus runtime. ~220 строк. Implements **Longest Increasing Subsequence** (LIS) algorithm for minimum DOM operations.

Based on **ivi framework's** approach. Adam credits in comment (S:85-87):
> see ivi's excellent writeup of diffing arrays in a vdom library
> https://github.com/ivijs/ivi/blob/...

### Algorithm overview

1. **Trim common prefix/suffix** (cheap nodes-equal scan).
2. **Detect simple reversals** (swap first/last).
3. **If only updates remain** → remove.
4. **If only nodes remain** → insert.
5. **General case (mark + LIS)**:
   - Mark each old node с **order property** containing its position + batch ID.
   - Walk updates, lookup mark → build `src` array of original positions (или NOMATCH).
   - **Compute LIS** of src — these nodes can stay in place.
   - Mark LIS positions as NOINSERT.
   - Re-use text nodes opportunistically.
   - Remove stale, insert new.

### Step A: Trim (S:107-153)

```ts
fixes: while (loop) {
    loop = false;

    // common prefix, u === n
    while (equable(u, n, umin, us)) {
        umin++;
        nmin++;
        if (umin > umax || nmin > nmax) break fixes;
        u = us[umin];
        n = ns[nmin];
    }

    // common suffix
    while (equable(ux, nx, umax, us)) {
        ul = nx;
        umax--;
        nmax--;
        if (umin > umax || nmin > nmax) break fixes;
        ux = us[umax];
        nx = ns[nmax];
    }
    
    // reversal u === nx, have to swap node forward
    while (equable(u, nx, umin, us)) {
        loop = true;
        parent.insertBefore(nx, n);
        // ...
    }

    // reversal ux === n, have to swap node back
    while (equable(ux, n, umax, us)) {
        loop = true;
        // ...
    }
}
```

**Labeled `fixes:` while loop** — outer loop that retries trim cycle если a reversal made changes. Reversals can unblock further prefix/suffix matches.

`equable(u, n, i, us)` (S:311-321):
```ts
function equable(u : string | Node, n : Node, i : number, us : (string | Node)[]) {
    if (u === n) return true;
    else if (typeof u === 'string' && n instanceof Text) {
        if (n.data !== u) n.data = u;
        us[i] = n;
        return true;
    } else {
        return false;
    }
}
```

Two ways to be "equable":
- **Identity** (`u === n`).
- **String + Text node** — repurpose text node, update its data, replace in array.

Smart: text nodes are **interchangeable** (just data inside). Reuse rather than recreate.

### Step B: General case — order marking (S:177-203)

```ts
// for Text nodes, all that matters is their order, as they're easily interchangeable
var ntext = [] as number[];

RECONCILE_ARRAY_BATCH = (RECONCILE_ARRAY_BATCH + 1) % RECONCILE_ARRAY_INC;

for (i = nmin, j = (nmin << RECONCILE_ARRAY_BITS) + RECONCILE_ARRAY_BATCH; i <= nmax; i++, j += RECONCILE_ARRAY_INC) {
    n = ns[i];
    if ((n as any).__surplus_order === undefined) {
        Object.defineProperty(n, '__surplus_order', { value: j, writable: true });
    } else {
        (n as any).__surplus_order = j;
    }
    if (n instanceof Text) {
        ntext.push(i);
    }
}
```

**Mark each old node** с `__surplus_order` property containing:
- High bits: position index.
- Low 16 bits: batch ID (to avoid confusion с prior runs' marks).

`RECONCILE_ARRAY_BATCH` global counter. Increments each reconcile call. Bottom-16-bits encoding ensures stale marks from prior runs don't match.

`ntext` array collects positions of Text nodes (взаимозаменяемы).

**Why DOM property vs Map?** Comment в code (S:182-183):
> I'd much rather use a Map than a special property, but Maps of objects are really slow currently, like only 100k get/set ops / second

Native property assignment **way faster** than Map operations on object keys (especially DOM objects). Pragmatic perf choice.

### Step C: Build src array (S:205-223)

```ts
var src = new Array(umax - umin + 1),
    utext = [] as number[],
    preserved = 0;

for (i = umin; i <= umax; i++) {
    u = us[i];
    if (typeof u === 'string') {
        utext.push(i);
        src[i - umin] = NOMATCH;
    } else if ((j = (u as any).__surplus_order) !== undefined && (j & RECONCILE_ARRAY_MASK) === RECONCILE_ARRAY_BATCH) {
        j >>= RECONCILE_ARRAY_BITS;
        src[i - umin] = j;
        ns[j] = null!;
        preserved++;
    } else {
        src[i - umin] = NOMATCH;
    }
}
```

Walk updates, look up batch-matching `__surplus_order`:
- **String** → NOMATCH (must create Text node).
- **Has matching batch ID** → extract original index, mark `ns[j] = null` (preserved).
- **No match** → NOMATCH.

`src[]` = updates indexed by original positions (or NOMATCH).

### Step D: Fast clear-and-rebuild if no preserved (S:225-233)

```ts
if (preserved === 0 && nmin === 0 && nmax === ns.length - 1) {
    clear(parent);
    while (umin <= umax) {
        insertOrAppend(parent, us[umin], null, umin, us);
        umin++;
    }
    return;
}
```

If no nodes preserved AND entire array → `textContent = ""` (fast clear) + append all new. Faster than diffing.

### Step E: LIS computation (S:235-242)

```ts
var lcs = longestPositiveIncreasingSubsequence(src);

for (i = 0; i < lcs.length; i++) {
    src[lcs[i]] = NOINSERT;
}
```

**Compute longest increasing subsequence** of positive elements in `src`. These nodes are **in correct relative order** — can stay в place.

Mark those positions as NOINSERT.

### `longestPositiveIncreasingSubsequence(ns)` (S:368-394)

```ts
function longestPositiveIncreasingSubsequence(ns : number[]) {
    var seq = [] as number[],
        is  = [] as number[],
        l   = -1,
        pre = new Array(ns.length);

    for (var i = 0, len = ns.length; i < len; i++) {
        var n = ns[i];
        if (n < 0) continue;
        var j = findGreatestIndexLEQ(seq, n);
        if (j !== -1) pre[i] = is[j];
        if (j === l) {
            l++;
            seq[l] = n;
            is[l]  = i;
        } else if (n < seq[j + 1]) {
            seq[j + 1] = n;
            is[j + 1] = i;
        }
    }

    for (i = is[l]; l >= 0; i = pre[i], l--) {
        seq[l] = i;
    }

    return seq;
}
```

**Classic patience-sort-based LIS algorithm**. O(N log N).

Variables:
- `seq` — current LIS values.
- `is` — indices of those values в original array.
- `pre` — predecessor chain (для reconstructing path).
- `l` — current LIS length - 1.

For each positive element:
- Binary search для position в seq via `findGreatestIndexLEQ`.
- Extend seq if at end, else replace.
- Record predecessor.

After walk: backtrack через predecessors to reconstruct LIS indices.

**Skips negative numbers** (NOMATCH / NOINSERT markers).

### `findGreatestIndexLEQ` (S:396-414)

```ts
function findGreatestIndexLEQ(seq : number[], n : number) {
    var lo = -1,
        hi = seq.length;
    
    if (hi > 0 && seq[hi - 1] <= n) return hi - 1;

    while (hi - lo > 1) {
        var mid = Math.floor((lo + hi) / 2);
        if (seq[mid] > n) {
            hi = mid;
        } else {
            lo = mid;
        }
    }

    return lo;
}
```

Binary search для last index where seq[i] <= n. Fast path for increasing sequences (common case).

### Step F: Text node reuse (S:261-286)

```ts
var utexti = 0,
    lcsj  = 0,
    ntextk  = 0;
for (i = 0, j = 0, k = 0; i < utext.length; i++) {
    utexti = utext[i];
    while (j < lcs.length && (lcsj = lcs[j]) < utexti - umin) j++; 
    while (k < ntext.length && (ntextk = ntext[k], j !== 0) && ntextk < src[lcs[j - 1]]) k++; 
    if (k < ntext.length && (j === lcs.length || ntextk < src[lcsj])) {
        n = ns[ntextk];
        u = us[utexti];
        if ((n as Text).data !== u) (n as Text).data = u as string;
        ns[ntextk] = null!;
        us[utexti] = n;
        src[utexti] = NOINSERT;
        k++;
    } else {
        us[utexti] = document.createTextNode(us[utexti] as string);
    }
}
```

**Smart text node reuse**. For each string update slot:
- Check if there's an old Text node between adjacent LIS positions (i.e., not part of LIS, but in correct region).
- If yes → reuse, update data, mark NOINSERT.
- If no → create new Text node.

This **minimizes Text node churn**. Reuses когда can.

### Step G: Remove stale + insert new (S:288-306)

```ts
while (nmin <= nmax) {
    n = ns[nmin];
    if (n !== null) {
        parent.removeChild(n);
    }
    nmin++;
}

while (umin <= umax) {
    ux = us[umax] as Node;
    if (src[umax - umin] !== NOINSERT) {
        if (ul === null) parent.appendChild(ux);
        else parent.insertBefore(ux, ul);
    }
    ul = ux;
    umax--;
}
```

- **Remove**: walk old, removeChild any not-null entries (nulls = preserved).
- **Insert**: walk new **в reverse** (right-to-left), insertBefore с previous (ul) as marker. Skip NOINSERT positions.

Reverse iteration lets us track `ul` (next sibling) for insertBefore без extra lookups.

---

## 37.6. `normalizeIncomingArray` (S:344-361)

```ts
function normalizeIncomingArray(normalized : (Node | string)[], array : InsertArray) : (Node | string)[] {
    for (var i = 0, len = array.length; i < len; i++) {
        var item = array[i];
        if (item instanceof Node) {
            normalized.push(item);
        } else if (item == null || item === true || item === false) {
            // skip
        } else if (Array.isArray(item)) {
            normalizeIncomingArray(normalized, item);
        } else if (typeof item === 'string') {
            normalized.push(item);
        } else {
            normalized.push(item.toString());
        }
    }

    return normalized;
}
```

Flatten + filter. Recursive для nested arrays. Same idea as dom-expressions' normalizeIncomingArray (Часть 18).

---

## 37.7. Helpers (S:323-365)

```ts
function appendNodes(parent : Node, array : (Node | string)[], i : number, end : number) {
    var node : Node | string;
    for (; i < end; i++) {
        node = array[i];
        if (node instanceof Node) {
            parent.appendChild(node);
        } else {
            node = array[i] = document.createTextNode(node);
            parent.appendChild(node);
        }
    }
}

function insertOrAppend(parent : Node, node : string | Node, marker : Node | null, i : number, us : (string | Node)[]) {
    if (typeof node === 'string') {
        node = us[i] = document.createTextNode(node);
    }
    if (marker === null) parent.appendChild(node);
    else parent.insertBefore(node, marker);
}

function clear(node : Node) {
    node.textContent = "";
}
```

Straightforward DOM helpers. `clear` uses textContent — fast browser-optimized removal.

---

## 37.8. Сравнение reconcilers

| Aspect | Surplus content.reconcileArrays | dom-expressions reconcile.js (udomdiff) | mapArray (Часть 16) |
|---|---|---|---|
| Algorithm | LIS-based | Trim + swap + map fallback | Two-pass с identity map |
| LOC | 220+ | 75 | 130 |
| Common prefix/suffix | yes | yes | yes |
| Reversal detection | yes (via outer loop) | yes (single-swap) | no |
| LIS optimization | yes | no | no |
| DOM property marking | `__surplus_order` | Map.get(node) | Map.get(item) |
| Text node reuse | yes (extensive) | no | n/a (operates на items) |

**Surplus's reconciler more sophisticated** — LIS gives optimal-or-near-optimal DOM ops для arbitrary reorderings.

**dom-expressions's удom diff** — simpler but practical. Sufficient для typical use cases. Trade complexity for code size.

**Solid'овский mapArray** — operates at реактивный level (items, not nodes). Different problem (item-to-node mapping).

---

## 37.9. Сравнение Surplus runtime vs dom-expressions

| Feature | Surplus runtime | dom-expressions |
|---|---|---|
| createElement | inline className shortcut | template clone (faster) |
| Event delegation | NO | yes |
| Template hoisting | NO | YES |
| Reconciler | LIS-based (sophisticated) | udomdiff (simpler) |
| Hydration | NO | YES |
| LOC | ~800 | ~1240 |
| Tests | Partially included | Comprehensive |

**Solid's evolution** (Ryan Carniato):
1. Added template hoisting (~5-10x perf win on initial render).
2. Added event delegation (fewer listeners).
3. Added hydration (SSR support).
4. Simpler reconciler (udomdiff — sufficient performance, cleaner code).
5. More comprehensive helpers.

Surplus runtime: **proof of concept**, smart algorithms but limited optimization scope.

---

## 37.10. Lessons из Surplus runtime

1. **Tiny dom.ts shows wrapping minimalism** — 5 helpers, ~30 LOC. Don't over-engineer.

2. **Inline className shortcut** в createElement saves separate statement. Compiler can pass.

3. **`getFieldData` driven dispatch** в spread.ts — same fieldData (Часть 35) used both at compile and runtime.

4. **`insert` for single expression, `content` for whole-parent** — separate paths. Specialized для their case.

5. **Range pattern** (`{ start, end }`) для insert — track DOM region. Predates Solid'овский comment markers.

6. **DOM property marking (`__surplus_order`)** vs Map — pragmatic perf. Maps slow для DOM keys в 2017.

7. **Batch ID encoding** в low bits prevents stale-mark confusion across runs.

8. **Patience sort LIS** — O(N log N), classic algorithm. Beautiful application для DOM diffing.

9. **Text node reuse pattern** — interchangeable, just update data. Saves allocation/insertion overhead.

10. **Trim outer-loop** для prefix/suffix/reversals — covers common cases без LIS overhead.

11. **Reverse iteration** для inserts — track next sibling без extra lookups.

12. **Fast clear-and-rebuild** если no preserved nodes — textContent="" + append.

---

## 37.11. Borrowings для Flint?

1. **LIS-based reconciler** — if our current reconciler insufficient on extreme cases. ~220 LOC port. But our `mapArrayKeyed` (Часть 16) handles items, not nodes — different problem domain. Stick with udomdiff-style approach.

2. **`__surplus_order` DOM property marking** — instead of Map. Faster lookups. But fragile (DOM properties can be removed).

3. **Text node reuse** — improve our content insertion. ~50 LOC.

4. **Inline className в createElement** — micro-opt. Маленький perf win.

5. **Range pattern для inserts** — `{ start, end }` makes content boundary explicit. We use comment markers similarly.

None are **critical wins** — incremental refinements.

---

## Что нужно запомнить из Части 37 (Surplus runtime)

1. **runtime/index.ts** — barrel + S.js bundling. `Surplus.S.effect(...)` available.

2. **dom.ts** = 5 trivial DOM helpers (~30 LOC). Inline className + parent в createElement.

3. **spread.ts** = `assign` (Object.assign polyfill) + `spread` (apply props object). Uses getFieldData dispatch.

4. **insert.ts** — single expression insertion within DOM range. Range = `{ start: anchor, end: anchor }`.

5. **insert dispatch** на value type: string/number, Node, Array, Function (wraps в S), null/bool, other (toString).

6. **content.ts** = whole-parent content management. 415 LOC. Has the LIS reconciler.

7. **`reconcileArrays(parent, ns, us)`** — main reconciler. Steps: trim prefix/suffix/reversals → fast paths → mark nodes с `__surplus_order` → build src array → LIS → reuse text nodes → remove stale → insert new.

8. **`__surplus_order` DOM property** — encodes position + batch ID. Faster than Map для DOM keys.

9. **`RECONCILE_ARRAY_BATCH` counter** — increments per call. Low-16-bits encoding prevents stale-mark confusion.

10. **`longestPositiveIncreasingSubsequence`** — classic patience sort algorithm. O(N log N).

11. **Text node reuse** в LIS gap filling — opportunistic, saves allocation.

12. **Reverse iteration для inserts** — uses next sibling (ul) для insertBefore без extra lookups.

13. **`equable(u, n)`** — two ways: identity OR string + Text node (reuse data).

14. **Fast clear-and-rebuild** если no preserved + entire array. textContent="" then append.

15. **Trim outer loop** (`fixes:` labeled while) — retries trim cycle если reversals made changes. Reversals can unblock more matches.

16. **Algorithm credit**: Adam refs **ivi framework** для diff approach. Same family as React Fiber, Vue 3, others.

17. **Heritage**: Surplus's reconciler → dom-expressions's simpler udomdiff (proved simpler approach sufficient). Surplus's range pattern → Solid's marker comments.
