# Часть 20. `dom-expressions/reconcile.js` — DOM keyed list reconciler

Файл: `references/dom-expressions/packages/dom-expressions/src/reconcile.js` (75 строк, **самый короткий и самый плотный файл в Solid экосистеме**).

Это **DOM-level reconciler**. Вызывается из `insertExpression` (Часть 18) когда current и new — оба arrays of DOM nodes. Должен **минимизировать DOM operations** для трансформации parent's children from `a[]` to `b[]`.

⚠ **Важно различать**:
- `mapArray` (Часть 16, `solid/src/reactive/array.ts`) — **reactive-level reconciler**. Maps items → rendered elements. Tracks identities of items (т.е. user data).
- `reconcileArrays` (этот файл) — **DOM-level reconciler**. Given two arrays of DOM Nodes, transform parent's children. Tracks identities of nodes.

Оба работают вместе: `mapArray` decides which rows to keep/move/remove → produces new array of DOM elements → `reconcileArrays` applies те DOM transformations.

---

## 20.1. Алгоритм — `udomdiff`

Файл основан на **`udomdiff`** by Andrea Giammarchi (WebReflection). Это **best-in-class** DOM reconciler — combines several optimization strategies:

1. **Common prefix skip** — pointers from start.
2. **Common suffix skip** — pointers from end.
3. **Pure append** — если a exhausted, insert remaining b.
4. **Pure remove** — если b exhausted, remove remaining a.
5. **Single-swap** — если first/last reversed. Common case: drag-and-drop, push-to-front.
6. **Map-based fallback** — для general case. Builds index of b once, walks a, decides per element.

Каждая стратегия cheap. Map (allocation O(N)) only built if needed.

---

## 20.2. Полный код

```js
export default function reconcileArrays(parentNode, a, b) {
  let bLength = b.length,
    aEnd = a.length,
    bEnd = bLength,
    aStart = 0,
    bStart = 0,
    after = a[aEnd - 1].nextSibling,
    map = null;

  while (aStart < aEnd || bStart < bEnd) {
    // common prefix
    if (a[aStart] === b[bStart]) {
      aStart++;
      bStart++;
      continue;
    }
    // common suffix
    while (a[aEnd - 1] === b[bEnd - 1]) {
      aEnd--;
      bEnd--;
    }
    // append
    if (aEnd === aStart) {
      const node = bEnd < bLength
        ? bStart ? b[bStart - 1].nextSibling : b[bEnd - bStart]
        : after;
      while (bStart < bEnd) parentNode.insertBefore(b[bStart++], node);
    } else if (bEnd === bStart) {
      // remove
      while (aStart < aEnd) {
        if (!map || !map.has(a[aStart])) a[aStart].remove();
        aStart++;
      }
    } else if (a[aStart] === b[bEnd - 1] && b[bStart] === a[aEnd - 1]) {
      // swap backward
      const node = a[--aEnd].nextSibling;
      parentNode.insertBefore(b[bStart++], a[aStart++].nextSibling);
      parentNode.insertBefore(b[--bEnd], node);
      a[aEnd] = b[bEnd];
    } else {
      // fallback to map
      if (!map) {
        map = new Map();
        let i = bStart;
        while (i < bEnd) map.set(b[i], i++);
      }
      const index = map.get(a[aStart]);
      if (index != null) {
        if (bStart < index && index < bEnd) {
          let i = aStart,
            sequence = 1,
            t;
          while (++i < aEnd && i < bEnd) {
            if ((t = map.get(a[i])) == null || t !== index + sequence) break;
            sequence++;
          }
          if (sequence > index - bStart) {
            const node = a[aStart];
            while (bStart < index) parentNode.insertBefore(b[bStart++], node);
          } else parentNode.replaceChild(b[bStart++], a[aStart++]);
        } else aStart++;
      } else a[aStart++].remove();
    }
  }
}
```

75 строк, **очень плотно**. Разберём шаг за шагом.

---

## 20.3. Инициализация (S:3-9)

```js
let bLength = b.length,
  aEnd = a.length,
  bEnd = bLength,
  aStart = 0,
  bStart = 0,
  after = a[aEnd - 1].nextSibling,
  map = null;
```

**Pointers**:
- `aStart`, `aEnd` — current range in array a (old).
- `bStart`, `bEnd` — current range in array b (new).
- `bLength` — original b length (no shrinks).
- `after` — DOM node **after** last element of a. Reference point для insertBefore.
- `map` — lazy-allocated Map for fallback case.

`after` captured upfront: `a[aEnd - 1].nextSibling`. Может быть null (a is last children) or a marker node.

---

## 20.4. Main loop (S:11-74)

```js
while (aStart < aEnd || bStart < bEnd) { ... }
```

Continue до тех пор пока обе ranges processed.

---

### 20.4.1. Common prefix (S:13-17)

```js
if (a[aStart] === b[bStart]) {
  aStart++;
  bStart++;
  continue;
}
```

Если first elements identical → skip both pointers. **No DOM operation**.

Common pattern — most arrays start with same items.

---

### 20.4.2. Common suffix (S:19-22)

```js
while (a[aEnd - 1] === b[bEnd - 1]) {
  aEnd--;
  bEnd--;
}
```

While last elements identical → shrink both ranges. **No DOM operation**.

Common pattern — tail unchanged.

Note: это **inner while**, not just `if`. Shrinks until mismatch. Это потому что после prefix skip мы знаем `a[aStart] !== b[bStart]` — single suffix step не обязательно делает что-то полезное; нужно shrink as far as possible.

---

### 20.4.3. Append branch (S:24-32)

```js
if (aEnd === aStart) {
  const node = bEnd < bLength
    ? bStart ? b[bStart - 1].nextSibling : b[bEnd - bStart]
    : after;
  while (bStart < bEnd) parentNode.insertBefore(b[bStart++], node);
}
```

**`aEnd === aStart`** означает a fully consumed. Only b remains → **append** rest of b.

Where to insert?
- **`bEnd < bLength`** (we didn't consume all of b in suffix) → insert before `b[bEnd]` (or last common suffix element).
  - Если есть already-processed prefix items → `b[bStart - 1].nextSibling` — после prefix's last element.
  - Else (no prefix) → `b[bEnd - bStart]` — Hmm, this looks unusual. Это equivalent of `b[bEnd]` minus offset for accumulating insertions. Actually since bStart === 0 here, simplifies to `b[bEnd]`.
- **Else** → `after` (reference captured at start).

Walk bStart to bEnd, **insertBefore each**. `node` reference stable as inserts happen before it.

---

### 20.4.4. Remove branch (S:34-38)

```js
} else if (bEnd === bStart) {
  while (aStart < aEnd) {
    if (!map || !map.has(a[aStart])) a[aStart].remove();
    aStart++;
  }
}
```

**`bEnd === bStart`** означает b fully consumed (after prefix/suffix). Only a remains → **remove** rest of a.

**Optimization**: `if (!map || !map.has(a[aStart]))`. If map was built (in earlier iteration) and contains this a element — это значит it's в b too (was moved). Don't remove (it was already inserted via insertBefore which **moves** in DOM).

Walk aStart to aEnd, `remove()` each.

---

### 20.4.5. Swap backward branch (S:40-45)

```js
} else if (a[aStart] === b[bEnd - 1] && b[bStart] === a[aEnd - 1]) {
  const node = a[--aEnd].nextSibling;
  parentNode.insertBefore(b[bStart++], a[aStart++].nextSibling);
  parentNode.insertBefore(b[--bEnd], node);

  a[aEnd] = b[bEnd];
}
```

Special-case pattern: **start of a == end of b** AND **start of b == end of a**. Это significant **reverse + shift** pattern.

Examples:
- `[A, B, C, D]` → `[D, B, C, A]` (swap ends).
- `[A, X, Y, B]` → `[B, X, Y, A]`.

Single-pair swap detected. Two insertBefore calls + bookkeeping.

**Detail**:
- `a[--aEnd].nextSibling` — captures node после old-last (a[aEnd] before decrement). After decrement, aEnd points to last (which we're moving).
- `insertBefore(b[bStart++], a[aStart++].nextSibling)` — move new-first to position after old-first.
- `insertBefore(b[--bEnd], node)` — move new-last back to original last-position.
- `a[aEnd] = b[bEnd]` — update a's bookkeeping (since we're tracking a positions).

Two operations cover это common case.

---

### 20.4.6. Map fallback (S:47-72)

General case. Build map of b's remaining elements, walk a's remaining, decide per element.

```js
if (!map) {
  map = new Map();
  let i = bStart;
  while (i < bEnd) map.set(b[i], i++);
}
```

**Lazy map**. Built only when needed. Maps b[i] → i для quick lookup.

```js
const index = map.get(a[aStart]);
if (index != null) {
  if (bStart < index && index < bEnd) {
    let i = aStart,
      sequence = 1,
      t;

    while (++i < aEnd && i < bEnd) {
      if ((t = map.get(a[i])) == null || t !== index + sequence) break;
      sequence++;
    }

    if (sequence > index - bStart) {
      const node = a[aStart];
      while (bStart < index) parentNode.insertBefore(b[bStart++], node);
    } else parentNode.replaceChild(b[bStart++], a[aStart++]);
  } else aStart++;
} else a[aStart++].remove();
```

For current `a[aStart]`:
- Lookup `index = map.get(a[aStart])` — where this element should be in b.

**If not in map** (`index == null`) → **remove** a[aStart] (not in b, doesn't belong).

**If in map**:
- **`bStart < index && index < bEnd`** — element belongs ahead in b. Need to either move it or insert b's elements before it.
  - **Sequence detection** (S:62-65): check if `a[aStart..]` forms consecutive sequence в b. Walk i forward in a, check map.get(a[i]) equals index+sequence (consecutive in b too).
  - **If long sequence** (`sequence > index - bStart`): **insert b's elements before this preserved sequence**. The sequence stays put, b's earlier elements come in front.
  - **Else** (short sequence): just **replaceChild** — replace a[aStart] с b[bStart], move pointers.
- **Else** (`index <= bStart` or `index >= bEnd`) — element already processed or doesn't belong → **skip** (`aStart++`).

### Logic explained

Это **longest-common-subsequence-aware** heuristic. Когда significant chunk of `a` находится in correct order в `b`, we keep it in place + insert others around.

Когда не находится — fall back на element-by-element replace.

**`sequence > index - bStart`** — heuristic threshold: если consecutive a-chunk longer than gap, preserve it. Иначе just replace.

---

## 20.5. Полные сценарии

### Scenario A: Append

```
a: [X, Y, Z]
b: [X, Y, Z, A, B]
```

- prefix: X, Y, Z match → aStart=3, bStart=3.
- suffix: a[2]==Z, b[4]==B mismatch → no shrink.
- main: aStart === aEnd (3 === 3) → **append branch**.
- node = after.
- insertBefore A, B перед `after`.

**2 DOM operations**.

### Scenario B: Remove

```
a: [A, B, C, D, E]
b: [A, B, E]
```

- prefix: A, B match → aStart=2, bStart=2.
- suffix: a[4]==E, b[2]==E match → aEnd=4, bEnd=2.
- After loop: a[3]==D, b[1]==B mismatch.
- main: bStart === bEnd (2 === 2) → **remove branch**.
- aStart=2, aEnd=4: remove C, D.

**2 DOM removals**.

### Scenario C: Swap

```
a: [A, B, C, D]
b: [D, B, C, A]
```

- prefix: A vs D mismatch.
- suffix: D vs A mismatch.
- main: `a[0]==A == b[3]==A` && `b[0]==D == a[3]==D` → **swap backward branch**.
- Two insertBefore operations.

**2 DOM operations** для full reverse.

### Scenario D: Shuffle (fallback)

```
a: [A, B, C, D]
b: [C, A, D, B]
```

- prefix: A vs C mismatch.
- suffix: D vs B mismatch.
- main: no swap pattern → **fallback**.
- Build map: {C:0, A:1, D:2, B:3}.
- a[0] = A → index=1, in range bStart(0) < 1 < bEnd(4).
  - Check sequence: a[1]=B → map=3, not 2 → break. sequence=1.
  - `sequence (1) > index - bStart (1)` → false → replaceChild a[0]=A с b[0]=C.
- ... (continues for each a element)

More ops, но still <= O(N) total.

---

## 20.6. Performance characteristics

- **Best case** (no changes): O(N) — just prefix/suffix walks.
- **Typical case** (append/remove ends): O(K) where K = changed elements.
- **Reverse case**: O(1) operations (single swap pair) for 4-element pattern. Larger reverses cascade through fallback.
- **Worst case** (random shuffle): O(N) operations + O(N) map allocation.

**Memory**: Map allocated only когда fallback needed.

**DOM operations**: insertBefore moves existing nodes (cheap). replaceChild creates pair operations. remove() unmounts.

---

## 20.7. Сравнение с другими алгоритмами

**React (Fiber reconciler)**: keyed diff с linked list traversal. Two-pass для unique cases. More complex, used VDOM context.

**Vue 3**: based on `udomdiff` (same family). Similar performance characteristics.

**Svelte**: compile-time reconciler — emits specific code per <each>. Faster for simple cases, no runtime overhead.

**Solid (this file)**: **runtime** keyed reconciler. Universal — works for любой JSX structure без compile-time knowledge of array shape.

**Million.js**: block-level reconciler. Treats entire row as opaque block, updates only changed cells. Different approach — less granular reactivity but faster updates per row.

---

## 20.8. Сравнение с Flint

Flint имеет свой reconciler в `@flint/template/reconciler.ts`. Очень similar idea — keyed by node identity. Use `moveBefore` (newer API) when available.

Базовый алгоритм у нас другой — мы используем **Map-based first** (less prefix/suffix optimization), что менее efficient на typical change patterns.

**Заимствование udomdiff в Flint** = clear win — proven, well-tested, fast. Можно portировать ~100 LOC.

---

## 20.9. Полный путь от `<For>` до DOM operations

```tsx
<For each={items()}>{(item) => <li>{item.name}</li>}</For>
```

1. **JSX compiler**: `createComponent(For, { each: () => items(), children: (item) => /* JSX */ })`.
2. **`For` component** (Часть 16): `createMemo(mapArray(() => props.each, props.children, fallback))`.
3. **`mapArray`** (Часть 16): когда `items()` меняется → diff `items` (reactive) → produces new array of mapped `<li>` elements.
4. **Result memo value** consumed by `insertExpression` (Часть 18): old и new arrays of DOM `<li>`s passed to...
5. **`reconcileArrays`** (this file): transforms DOM children from old to new through minimal operations.

Two levels of reconciliation:
- Reactive level (`mapArray`) — identifies which items kept/added/removed.
- DOM level (`reconcileArrays`) — applies DOM operations.

Этот **two-stage** approach даёт fine-grained reactive updates **и** efficient DOM updates.

---

## Что нужно запомнить из Части 20

1. **`reconcileArrays` = DOM-level keyed reconciler**. Принимает parent + old children array + new children array. Outputs DOM operations to transform.

2. **Основан на `udomdiff`** by WebReflection. Best-in-class DOM reconciler.

3. **6 cases handled**:
   - Common prefix skip.
   - Common suffix skip.
   - Append (a exhausted).
   - Remove (b exhausted).
   - Single-pair swap (first↔last special case).
   - Map fallback (general).

4. **`after = a[aEnd - 1].nextSibling`** captured upfront — stable reference point для insertBefore.

5. **Map lazy-allocated** — only built если general case reached.

6. **Sequence detection в fallback** — check if a forms consecutive subsequence в b. If long enough → preserve it в place, insert others around.

7. **`if (!map || !map.has(a[aStart]))` в remove branch** — don't remove if element exists in map (means it was moved, not deleted).

8. **`insertBefore` существующего node = move** (DOM-level fast operation).

9. **`replaceChild` = pair of remove + insert** (more work than move).

10. **Two-stage reconciliation**: `mapArray` (reactive) → `reconcileArrays` (DOM). Both keyed by identity but operate on different data.

11. **Performance**: O(N) typical, O(K) for append/remove, O(1) for 4-element swap. Memory: O(N) only при fallback.

12. **Flint gap**: наш reconciler не использует prefix/suffix optimizations. Заимствование udomdiff = win.
