# Часть 18. `dom-expressions/client.js` Part 1 — Templates, Render, Insert, Hydration

Файл: `references/dom-expressions/packages/dom-expressions/src/client.js` (635 строк). Часть 1 покрывает первую половину — DOM creation и insertion. Часть 2 (следующая) — props/attributes/events.

Это **DOM runtime библиотека** на которой Solid построен. Generic — может работать с любой reactive системой через `rxcore` import. Solid просто инжектит свою.

---

## 18.1. Архитектура — generic DOM runtime

dom-expressions это **separate npm package**, не часть Solid'а. Идея:
- JSX compiler (`babel-plugin-jsx-dom-expressions`) генерирует код, который вызывает dom-expressions functions.
- dom-expressions сами по себе не имеют reactive primitive.
- Они импортируют **`rxcore`** — этот alias resolved at build time к specific reactive framework (Solid, или другой).

В Solid'е `rxcore` → `solid/web/src/core.ts` (Часть 14) — re-export Solid'овских functions с **aliased names** (`createRoot` → `root`, `createRenderEffect` → `effect`).

Это даёт **portability**: dom-expressions могут быть подключены к другим framework'ам, не только Solid. Lit использует hyper-dom-expressions, тоже из этой семьи.

---

## 18.2. Imports + exports (S:1-46)

```js
import { Properties, ChildProperties, Aliases, getPropAlias, SVGNamespace, DelegatedEvents } from "./constants";
import { root, effect, memo, getOwner, createComponent, sharedConfig, untrack, mergeProps } from "rxcore";
import reconcileArrays from "./reconcile";
```

Импортируем:
- **constants** — таблицы (Properties, Aliases, etc.). См. Часть 21.
- **rxcore** — abstract reactive API.
- **reconcile** — list reconciliation algorithm (Часть 20).

Экспортируем:
- Constants pass-through.
- Reactive functions pass-through (re-export для бекcompat).
- **voidFn aliases** — `useAssets`, `Assets`, `generateHydrationScript`, etc. — server-only functions. В browser bundle — stubs (return undefined). См. Часть 14 server-mock pattern.

**`$$EVENTS = "_$DX_DELEGATE"`** — property name на document, where Set delegated events stored.

---

## 18.3. `render(code, element, init, options)` (S:48-65)

```js
export function render(code, element, init, options = {}) {
  if ("_DX_DEV_" && !element) { throw new Error("The `element` passed to `render(..., element)` doesn't exist."); }
  let disposer;
  root(dispose => {
    disposer = dispose;
    element === document
      ? code()
      : insert(element, code(), element.firstChild ? null : undefined, init);
  }, options.owner);
  return () => {
    disposer();
    element.textContent = "";
  };
}
```

**Главная entry point для CSR render'а.**

API: `render(() => <App />, document.getElementById("root"))`.

### Step by step

1. **Dev check**: element must exist.
2. **`root(...)` scope**: создаём new reactive scope, capture disposer.
3. **Inside scope**:
   - Если target = document → `code()` (просто evaluate, no mount). Edge case.
   - Else → `insert(element, code(), marker, init)`. **`code()`** — вызывает user function (`() => <App />`), returns JSX result (DOM nodes/array/function).

   `marker` parameter:
   - `element.firstChild ? null : undefined`. Если у element уже есть children → marker = null (means "insert before nothing", append). Если empty → undefined (insert via textContent path).

4. **Return cleanup function**: dispose root, clear element.

`options.owner` — для nested scenarios, pass external scope.

`init` parameter — initial value для insert (для hydration).

### Notable design

**`render()` returns dispose function** — это explicit cleanup, не automatic. User должен call returned fn чтобы dispose all reactive state.

---

## 18.4. `template(html, isImportNode, isSVG, isMathML)` (S:67-88)

Это **сердце template optimization Solid'а** — функция создаёт factory, который cloning'ом возвращает копию заранее распарсенного DOM tree.

Implementation (S:67-88):
1. `create()` — lazy first-time setup. Creates `<template>` element, sets its HTML content via the standard browser API (S:78). Browser parses HTML into DOM tree inside template's `.content` document fragment.
2. Extract root element: `t.content.firstChild` for HTML, doubly nested for SVG (template wraps SVG content для proper parsing), `t.firstChild` for MathML.
3. Return factory function:
   - **`isImportNode`** mode → `document.importNode(template, true)` wrapped in `untrack`.
   - **Default** → `template.cloneNode(true)`.
4. `fn.cloneNode = fn` alias — allows code calling `.cloneNode()` (DOM API style).

JSX compiler видит `<div class="card"><span>{name()}</span></div>` и компилирует:
```js
const _tmpl$ = template('<div class="card"><span></span></div>');

function MyComp(props) {
  const _el$ = _tmpl$();          // ← clone template
  const _el$2 = _el$.firstChild;
  insert(_el$2, () => props.name);
  return _el$;
}
```

### Why это быстро

- `createElement('div')` + `createElement('span')` + `el.appendChild(...)` + ... — multiple DOM ops, parse styles, etc.
- `template.cloneNode(true)` — single deep clone, very fast in browsers. ~5-10x faster для middle-size templates.

### Lazy first-time create

`node || (node = create())` — **lazy init**. Template parsed only on first clone. Memoized between calls (per factory).

### Hydration check

`if (isHydrating()) throw` — defensive. During hydration we should reuse existing DOM, not create new. Catches bugs где hydration-incompatible code accidentally creates elements.

### Safety note

Template HTML — это **compile-time constant**, generated by trusted JSX compiler. Never user input. Это safe usage of the HTML-setter API. User-supplied content goes through other paths (textContent, attribute setters).

---

## 18.5. `insert(parent, accessor, marker, initial)` (S:219-223)

```js
export function insert(parent, accessor, marker, initial) {
  if (marker !== undefined && !initial) initial = [];
  if (typeof accessor !== "function") return insertExpression(parent, accessor, initial, marker);
  effect(current => insertExpression(parent, accessor(), current, marker), initial);
}
```

5 строк. Wrapper над `insertExpression`.

**Что делает**: insert reactive value into DOM at parent (или before marker).

- Если `accessor` **not function** → straight `insertExpression`. Static content, no reactivity needed.
- Если `accessor` is function → wrap в `effect`. Каждый раз когда reactive deps change → re-insert.

`effect(current => insertExpression(parent, accessor(), current, marker), initial)`:
- `effect` takes a function returning new value, previous value passed as arg.
- `initial` — starting value (для hydration setup).
- На каждом run: `accessor()` (subscribe to reactive content) → `insertExpression(...)` returns new "current" → next run gets that as `current`.

This is the **reactive bridge**. JSX `<div>{name()}</div>` becomes `insert(div, () => name())`. When name() changes → insert re-runs → DOM updated.

---

## 18.6. `insertExpression(parent, value, current, marker, unwrapArray)` (S:461-546)

**Главная dispatcher функция**. ~85 строк. Handles все типы JSX values.

```js
function insertExpression(parent, value, current, marker, unwrapArray) {
  const hydrating = isHydrating(parent);
  if (hydrating) { /* clean comment markers */ }
  while (typeof current === "function") current = current();
  if (value === current) return current;
  const t = typeof value, multi = marker !== undefined;
  parent = (multi && current[0] && current[0].parentNode) || parent;

  if (t === "string" || t === "number") { /* text */ }
  else if (value == null || t === "boolean") { /* remove */ }
  else if (t === "function") { /* reactive wrap */ }
  else if (Array.isArray(value)) { /* array */ }
  else if (value.nodeType) { /* DOM node */ }
  else if ("_DX_DEV_") console.warn(`Unrecognized value. Skipped inserting`, value);

  return current;
}
```

### Hydration setup (S:462-472)

If hydrating:
- Snapshot parent's children если current null.
- Filter out **comment markers `<!--!$-->`** — these are server-rendered placeholders.

`nodeType === 8` — comment node. `data.slice(0, 2) === "!$"` — Solid'овский marker для "это suspense fallback или other hydration directive". Remove during hydration cleanup.

### Function unwrap (S:473)

```js
while (typeof current === "function") current = current();
```

If `current` is function (from previous insertExpression returning factory) → call to get actual value. **While loop** — может быть nested functions.

### Identity check (S:474)

```js
if (value === current) return current;
```

If new === old (referential) → no work needed. Common optimization (e.g., re-render same DOM node).

### Setup (S:475-477)

`multi` — true если у нас marker (we're inserting в slot — multiple inserts могут coexist).

`parent` correction — если есть current[0], use **его** parent (это actual parent в DOM, может быть отличаться от passed parent в edge cases like Portal).

### Branch: string/number (S:479-495)

**Text content**.
- Hydrating → return current as is (server already rendered text).
- Number → toString.
- **Multi mode** (with marker): reuse existing text node если `nodeType === 3` (Text), else create new. `cleanChildren(parent, current, marker, node)` swaps existing nodes for new node.
- **Single mode** (no marker, parent dedicated to us):
  - Если previous was string + DOM has text node → `parent.firstChild.data = value` (in-place mutation).
  - Else → `parent.textContent = value` (browser optimization: removes all children + adds text).

**`parent.textContent = value`** very fast — single DOM operation, и safe (no HTML parsing).

### Branch: null/undefined/boolean (S:496-498)

Remove content. `cleanChildren` clears.

### Branch: function (S:499-505)

```js
} else if (t === "function") {
  effect(() => {
    let v = value();
    while (typeof v === "function") v = v();
    current = insertExpression(parent, v, current, marker);
  });
  return () => current;
}
```

**Nested reactive**. `value` is function → wrap в effect:
- Call value() → may return another function → unwrap (while).
- Recursively insertExpression with unwrapped value.

**Return `() => current`** — function returning current. Это становится next call's `current` arg. Caller unwraps via `while (typeof current === "function")`.

Why? Allows deferred reads. `current` lazy — caller doesn't have to evaluate unless needed.

### Branch: Array (S:506-533)

Most complex branch.

1. **Normalize**: `normalizeIncomingArray(array, value, current, unwrapArray)` — flatten + filter + convert primitives to text nodes. Returns `dynamic` flag (есть ли function children).

2. **If dynamic** (есть function в children) → wrap в effect, recursive call с `unwrapArray=true` flag. Это **prevents** double-wrapping.

3. **Hydration branch**: collect existing nodes between marker. Reuse them.

4. **Normal branches**:
   - Empty new → `cleanChildren`.
   - Both arrays + current was empty → `appendNodes` (just add).
   - Both arrays + current non-empty → **`reconcileArrays(parent, current, array)`** — главный keyed reconciler! Detail в Часть 20.
   - Current не array → cleanup, append.

### Branch: DOM node (S:534-542)

Insert DOM Element directly.
- Hydrating + value уже attached → return as is.
- Array current → clean + insert.
- Empty current → appendChild.
- Else → replaceChild.

### Default (S:543)

Unknown type. Dev warning only. Prod silent.

### Return (S:545)

`return current` — new current. Caller stores для next iteration.

---

## 18.7. `normalizeIncomingArray(normalized, array, current, unwrap)` (S:548-581)

**Flattens nested arrays, converts primitives to text nodes**.

For each item:
- **null/true/false** → skip.
- **DOM node** → push as is.
- **Nested array** → recurse, OR'ing dynamic flag.
- **Function**:
  - If `unwrap` → call until non-function, recurse.
  - Else → push function, set dynamic=true.
- **Primitive** → convert to text node:
  - If previous slot был text node с same content → **reuse it** (avoid alloc).
  - Else → create new text node.

`dynamic` flag tells caller "there are reactive function children, wrap в effect".

**Text node reuse** — micro-optimization. Common case `{count()}` re-renders to same string → reuse same text node.

---

## 18.8. `appendNodes(parent, array, marker)` (S:583-585)

3 строки. For each node, insertBefore marker. If marker null → append at end.

---

## 18.9. `cleanChildren(parent, current, marker, replacement)` (S:587-603)

**Remove current nodes, optionally insert replacement**.

- **`marker === undefined`** → simple case, `parent.textContent = ""`. Removes все.
- **With marker** (we're a slot):
  - `node = replacement || empty text node` — what to put in place.
  - Walk current array reverse:
    - If current[i] !== node:
      - If first iteration (i=0, last in reverse) + not yet inserted → replaceChild (replaces at this slot).
      - Else → remove.
    - Else → mark inserted = true (already at right position).
  - If empty current → insertBefore(node, marker).
- Return `[node]` — new current.

This is **swap с cleanup**. Old nodes removed, new node placed. Marker preserved.

Empty text node fallback — provides anchor для future inserts. Slot can't be empty.

---

## 18.10. `hydrate(code, element, options)` (S:244-262)

Entry point для hydration.

### `globalThis._$HY` — global hydration state

Server-renderer injects HTML script tag (compile-time content):
```
window._$HY = {
  r: { "key1": { ... }, "key2": ... },  // serialized resources
  events: [],
  completed: new Set(),
  done: false
};
```

`_$HY.r` — map id → data. Used by `sharedConfig.load`/`has`.
`_$HY.events` — events that fired before hydration completed (queued for replay).
`_$HY.completed` — Set of elements successfully hydrated.

### Setup phase (S:245-257)

- **If already done** (`_$HY.done`) → straight render with existing children. No re-hydration.
- Wire `sharedConfig` to `_$HY`:
  - `load(id)` → `_$HY.r[id]`.
  - `has(id)` → `id in _$HY.r`.
  - `gather(root)` → `gatherHydratable(element, root)` — scan DOM for `data-hk` attributes.
- `sharedConfig.registry` — new Map для lookup hydratable elements.
- `sharedConfig.context = { id: options.renderId || "", count: 0 }` — start hydration context.

### Execution (S:256-260)

```js
try {
  gatherHydratable(element, options.renderId);
  return render(code, element, [...element.childNodes], options);
} finally {
  sharedConfig.context = null;
}
```

- `gatherHydratable` — initial scan of DOM, populate registry.
- `render(...)` — same render() function. But because sharedConfig.context truthy, `template()` calls детектят hydration mode (см. template throw S:71) — instead reuse existing DOM via `getNextElement`.
- Finally: clear context.

---

## 18.11. `getNextElement(template)` (S:264-280)

```js
export function getNextElement(template) {
  let node, key, hydrating = isHydrating();
  if (!hydrating || !(node = sharedConfig.registry.get((key = getHydrationKey())))) {
    if ("_DX_DEV_" && hydrating) {
      sharedConfig.done = true;
      throw new Error(`Hydration Mismatch. Unable to find DOM nodes for hydration key: ${key}...`);
    }
    return template();
  }
  if (sharedConfig.completed) sharedConfig.completed.add(node);
  sharedConfig.registry.delete(key);
  return node;
}
```

JSX compiler emits something like `const _el = getNextElement(_tmpl$)`.

При hydrating:
- Generate next hydration key.
- Lookup в registry. If found → reuse, mark completed, return.
- If not found → throw hydration mismatch error (dev).

При not hydrating:
- Просто `template()` — clone template factory.

This is **hydration-or-create dispatch**. Same compiled code works in both modes.

---

## 18.12. `getNextMarker(start)` (S:287-306)

**Hydration helper для finding range markers**.

Walks siblings from `start`. Counts nesting via `<!--$-->` (open) и `<!--/-->` (close) comment markers. Returns `[endMarker, collectedNodes]`.

Used by Suspense, control flow, etc., where server renders content within comment-bracketed range.

---

## 18.13. `gatherHydratable(element, root)` (S:605-613)

```js
function gatherHydratable(element, root) {
  const templates = element.querySelectorAll(`*[data-hk]`);
  for (let i = 0; i < templates.length; i++) {
    const node = templates[i];
    const key = node.getAttribute("data-hk");
    if ((!root || key.startsWith(root)) && !sharedConfig.registry.has(key))
      sharedConfig.registry.set(key, node);
  }
}
```

Scans element для all `[data-hk]` attributed children. Populates registry.

`data-hk` = "data hydration key" — server-renderer puts this attribute on hydratable elements.

`!root || key.startsWith(root)` — root option to scope gathering (для partial hydration).

---

## 18.14. `getHydrationKey()` (S:615-617)

```js
export function getHydrationKey() {
  return sharedConfig.getNextContextId();
}
```

Just delegates to sharedConfig. Used by JSX compiler when generating hydration-aware code.

---

## 18.15. `isHydrating(node)` (S:330-332)

```js
function isHydrating(node) {
  return !!sharedConfig.context && !sharedConfig.done && (!node || node.isConnected);
}
```

Predicate:
- context truthy (we're in hydration mode).
- Not done yet.
- If node passed → must be connected (attached to document) — otherwise stale.

Used everywhere as guard для hydration-mode behavior.

---

## 18.16. `NoHydration` / `Hydration` components (S:619-625)

```js
export function NoHydration(props) {
  return sharedConfig.context ? undefined : props.children;
}

export function Hydration(props) {
  return props.children;
}
```

**`NoHydration`** — skips children during hydration. Server-rendered как empty, client only mounts later (or never). Use case: code splitting markers.

**`Hydration`** — pass-through wrapper. Identity component. Used as scope marker (for tooling).

---

## 18.17. `innerHTML` deprecated helper (S:633-635)

Deprecated помощник для setting raw HTML. Not used in normal flow. Guards against hydration (skip if context set).

---

## 18.18. Сравнение с Flint

Flint имеет свой `@flint/dom-runtime` package + JSX compiler. Архитектурно похоже:
- `render()` точка входа.
- `template()` для cached template creation.
- `insert()` для reactive DOM insertion.

Но у нас НЕ generic — мы напрямую coupled к flint reactive primitives. dom-expressions design pattern (rxcore alias) — у нас нет.

Также:
- Нет `hydrate`/`getNextElement`/`gatherHydratable` (нет SSR).
- Нет `delegateEvents` system (мы используем direct listeners).
- Нет explicit `template` function — наш compiler делает inline.
- Нет `NoHydration`/`Hydration` components.

---

## Что нужно запомнить из Части 18 (Part 1)

1. **dom-expressions = generic DOM runtime**. Coupled к reactive через `rxcore` alias (build-time resolution).

2. **`template(html)` returns factory function** что clones cached `<template>` element. ~5-10x faster чем createElement + appendChild для middle templates. HTML is compile-time constant from JSX compiler — safe.

3. **`render(code, element)` = root scope + insert**. Returns dispose function.

4. **`insert(parent, accessor, marker, initial)` = wrapper around insertExpression**. If accessor is function → wrapped в effect, otherwise static call.

5. **`insertExpression` главная dispatcher**, 85 строк. Handles все JSX types: string/number → textContent, null/bool → clean, function → effect wrap, array → reconcile, DOM node → direct.

6. **`normalizeIncomingArray` flattens + converts primitives**. Reuses text nodes если same content. Returns `dynamic` flag для function presence.

7. **`cleanChildren`** — swap с cleanup. Empty text node fallback гарантирует slot anchor.

8. **`hydrate()` setup**: wires `sharedConfig` to `globalThis._$HY` global. `gatherHydratable` scans DOM для `data-hk` attributes, populates registry.

9. **`getNextElement(template)`** — hydration-or-create dispatch. Lookup registry by hydration key. If found → reuse, else → template() clone.

10. **`isHydrating(node)`** = context truthy + not done + connected. Guard used throughout.

11. **Comment markers `<!--$-->` / `<!--/-->`** для range bracketing в server-rendered HTML. Used by `getNextMarker` для finding scope boundaries.

12. **JSX compiler emits**: `const _tmpl$ = template(...); const _el = _tmpl$(); insert(_el, () => signal())`. Mass cloning + reactive bridges.
