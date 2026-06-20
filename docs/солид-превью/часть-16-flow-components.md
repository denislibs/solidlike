# Часть 16. `flow.ts` + `array.ts` — `For`, `Index`, `Show`, `Switch`, `Match`, `ErrorBoundary` и keyed reconciliation

Файлы:
- `solid/src/render/flow.ts` (297 строк)
- `solid/src/reactive/array.ts` (254 строки) — `mapArray` / `indexArray`, **underlying reconciler**

Это **control-flow компоненты** Solid'а — основные строительные блоки для динамического UI. И **`mapArray`** — алгоритм keyed list reconciliation, который используется во `<For>`.

---

## 16.1. Архитектура — control flow это просто memo

Главный момент: **все flow-компоненты это просто `createMemo`** + condition. Никаких virtual DOM diff'ов, никаких lifecycle hooks. Чистая реактивность.

`<Show when={x()}>...</Show>` = createMemo, который возвращает children или fallback в зависимости от условия.
`<For each={items()}>{...}</For>` = createMemo + mapArray.
`<Switch>...</Switch>` = nested memos chain.

JSX runtime просто `createComponent(For, { each, children })` → возвращает JSX.Element (что бы это ни было — может быть Node, array, function).

---

## 16.2. `For` — keyed iteration (S:34-49)

```ts
export function For<T extends readonly any[], U extends JSX.Element>(props: {
  each: T | undefined | null | false;
  fallback?: JSX.Element;
  children: (item: T[number], index: Accessor<number>) => U;
}) {
  const fallback = "fallback" in props && { fallback: () => props.fallback };
  return (IS_DEV
    ? createMemo(
        mapArray(() => props.each, props.children, fallback || undefined),
        undefined,
        { name: "value" }
      )
    : createMemo(
        mapArray(() => props.each, props.children, fallback || undefined)
      )) as unknown as JSX.Element;
}
```

15 строк. Сама `For` — простая обёртка вокруг `mapArray`:

1. **`fallback` setup**: если `"fallback" in props` (NOT `props.fallback !== undefined` — checks property existence) → wrap в `{ fallback: () => props.fallback }`. Lazy accessor.

   Тонкость: используется `in` check вместо null check — `fallback={null}` legitimate value (renders nothing) vs no fallback at all.

2. **`mapArray(...)` returns accessor**. Этот accessor — внутри createMemo. То есть **двойное** обёртывание.

3. **Children signature**: `(item, indexAccessor) => U`. **Index is Accessor<number>** — reactive! Когда item меняет position в array (через reorder), его рендерер видит new index без full re-mount.

Чтобы children получали `index` как accessor — `mapArray` создаёт signal per row (см. ниже).

### Тип `T` — `readonly any[]`

`each` accepts immutable array. Это hint что Solid does NOT mutate input. Internally делает `items.slice(0)` для snapshot'а (S:163).

`undefined | null | false` для conditional: `<For each={loaded() && items()}>` — если not loaded, false → fallback.

---

## 16.3. `Index` — non-keyed iteration (S:64-79)

```ts
export function Index<T extends readonly any[], U extends JSX.Element>(props: {
  each: T | undefined | null | false;
  fallback?: JSX.Element;
  children: (item: Accessor<T[number]>, index: number) => U;
}) {
  const fallback = "fallback" in props && { fallback: () => props.fallback };
  return (IS_DEV
    ? createMemo(
        indexArray(() => props.each, props.children, fallback || undefined),
        undefined,
        { name: "value" }
      )
    : createMemo(
        indexArray(() => props.each, props.children, fallback || undefined)
      )) as unknown as JSX.Element;
}
```

Аналогично, но использует **`indexArray`** вместо `mapArray`.

Главное **семантическое отличие**: 
- **`For`**: keyed by **identity**. Item с same identity (===) keeps его row instance даже при reorder.
- **`Index`**: keyed by **position**. Row[3] всегда renders item[3], кто бы там ни был.

Child signature **invariants**:
- `For`: `(item, indexAccessor) => ...`. item = raw value, indexAccessor reactive.
- `Index`: `(itemAccessor, index) => ...`. itemAccessor reactive, index = static number.

**Use cases**:
- `For` — typical lists where items могут добавляться/удаляться/reorder'иться. Items имеют stable identity.
- `Index` — fixed-size collections где меняется value but not structure. Например, char-by-char text input.

---

## 16.4. `mapArray` — keyed reconciliation algorithm (array.ts:49-177)

Это **сердце** `<For>`. ~130 строк complex algorithm. Решает: given old array и new array, какие rows reuse, какие dispose, какие create.

### Closure state (S:54-58)

```ts
let items: (T | typeof FALLBACK)[] = [],   // previous array snapshot
    mapped: U[] = [],                      // current rendered children (JSX.Element[])
    disposers: (() => void)[] = [],        // per-row dispose functions
    len = 0,                                // current length
    indexes: ((v: number) => number)[] | null = mapFn.length > 1 ? [] : null;
```

- **`items`** — copy of last seen array. Used для diff'а next time.
- **`mapped`** — current array of rendered elements (one per item).
- **`disposers`** — one disposer per row.
- **`len`** — current length.
- **`indexes`** — only set if `mapFn` accepts second arg (`mapFn.length > 1`). Array of index setters (per row).

`onCleanup(() => dispose(disposers))` (S:60) — при unmount всего For — dispose всех rows.

### Returned function (S:61-176)

```ts
return () => {
  let newItems = list() || [],
    newLen = newItems.length,
    i: number,
    j: number;
  (newItems as any)[$TRACK]; // top level tracking
  return untrack(() => { ... });
};
```

External accessor. Каждый вызов:
1. `list()` — read source array (subscribes).
2. `(newItems as any)[$TRACK]` — **specially store-aware**: если newItems это Solid store, читаем `$TRACK` symbol → subscribes to **deep changes**. Для plain arrays — no-op (undefined access).
3. **Всё остальное в `untrack`** — diff algorithm не должен субscribe ни на что.

### Fast path 1: empty new (S:79-96)

```ts
if (newLen === 0) {
  if (len !== 0) {
    dispose(disposers);
    disposers = [];
    items = [];
    mapped = [];
    len = 0;
    indexes && (indexes = []);
  }
  if (options.fallback) {
    items = [FALLBACK];
    mapped[0] = createRoot(disposer => {
      disposers[0] = disposer;
      return options.fallback!();
    });
    len = 1;
  }
}
```

Empty new array. Если previously had items → dispose all + reset.

Если fallback configured → mount fallback as single "row":
- `items = [FALLBACK]` — sentinel (`Symbol("fallback")`) указатель что это fallback, не real item.
- Создаём через `createRoot` — fallback имеет own dispose scope.

`len = 1` — fallback counts as one item для следующего diff'а.

### Fast path 2: empty old (S:97-104)

```ts
else if (len === 0) {
  mapped = new Array(newLen);
  for (j = 0; j < newLen; j++) {
    items[j] = newItems[j];
    mapped[j] = createRoot(mapper);
  }
  len = newLen;
}
```

First render — was empty, теперь N items. Просто create все.

`createRoot(mapper)` — mapper это inner function (см. ниже). Каждый row получает свой createRoot scope — isolated lifetime.

### General path: diff algorithm (S:105-164)

```ts
else {
  temp = new Array(newLen);
  tempdisposers = new Array(newLen);
  indexes && (tempIndexes = new Array(newLen));

  // skip common prefix
  for (
    start = 0, end = Math.min(len, newLen);
    start < end && items[start] === newItems[start];
    start++
  );

  // common suffix
  for (
    end = len - 1, newEnd = newLen - 1;
    end >= start && newEnd >= start && items[end] === newItems[newEnd];
    end--, newEnd--
  ) {
    temp[newEnd] = mapped[end];
    tempdisposers[newEnd] = disposers[end];
    indexes && (tempIndexes![newEnd] = indexes[end]);
  }

  // 0) prepare a map of all indices in newItems, scanning backwards
  newIndices = new Map<T, number>();
  newIndicesNext = new Array(newEnd + 1);
  for (j = newEnd; j >= start; j--) {
    item = newItems[j];
    i = newIndices.get(item)!;
    newIndicesNext[j] = i === undefined ? -1 : i;
    newIndices.set(item, j);
  }
  // 1) step through old items, mark moves, exit removed
  for (i = start; i <= end; i++) {
    item = items[i];
    j = newIndices.get(item)!;
    if (j !== undefined && j !== -1) {
      temp[j] = mapped[i];
      tempdisposers[j] = disposers[i];
      indexes && (tempIndexes![j] = indexes[i]);
      j = newIndicesNext[j];
      newIndices.set(item, j);
    } else disposers[i]();
  }
  // 2) set all new values, pull from temp if copied, create new
  for (j = start; j < newLen; j++) {
    if (j in temp) {
      mapped[j] = temp[j];
      disposers[j] = tempdisposers[j];
      if (indexes) {
        indexes[j] = tempIndexes![j];
        indexes[j](j);                            // ← update reactive index!
      }
    } else mapped[j] = createRoot(mapper);
  }
  // 3) truncate if new is shorter
  mapped = mapped.slice(0, (len = newLen));
  // 4) snapshot for next diff
  items = newItems.slice(0);
}
```

**Это адаптация Adam Haile's S-array алгоритма**. По шагам:

**Step A: Skip common prefix** (S:111-115)
```
items:    [A, B, C, D, E]
newItems: [A, B, X, D, E]
                ↑ start = 2
```
Прыгаем индексами пока items[start] === newItems[start]. Эти rows не нужно трогать.

**Step B: Skip common suffix** (S:118-126)
```
items:    [A, B, C, D, E]
newItems: [A, B, X, D, E]
                ↑    ↑↑
              start  end=2, newEnd=2
```
С другого конца — пока items[end] === newItems[newEnd]. Эти тоже reuse'аем но **в правильные позиции** через temp[]:
- `temp[newEnd] = mapped[end]` — копируем mapped row в new position.
- Аналогично disposers и indexes.

После: остался **средний slice** [start..end] vs [start..newEnd] для actual diff'а.

**Step 0: Build index of newItems** (S:128-136)
```ts
newIndices = new Map<T, number>();         // item → index
newIndicesNext = new Array(newEnd + 1);    // for duplicates
for (j = newEnd; j >= start; j--) {
  item = newItems[j];
  i = newIndices.get(item)!;
  newIndicesNext[j] = i === undefined ? -1 : i;
  newIndices.set(item, j);
}
```

Walk newItems **backward**. Для каждой item:
- `newIndices.get(item)` — was this item already seen? If yes — это **duplicate**, store **next-occurrence index** in `newIndicesNext[j]`.
- `newIndices.set(item, j)` — store current j.

В итоге `newIndices.get(item)` — **earliest** index в newItems (поскольку backward walk).
`newIndicesNext[j]` — следующая позиция этого же item'а (для duplicates).

**Why duplicates support?** Items могут повторяться (`[A, A, B]`). Reconciler должен matching old's first A to new's first A, old's second A to new's second A.

**Step 1: Match old items to new positions** (S:138-148)
```ts
for (i = start; i <= end; i++) {
  item = items[i];
  j = newIndices.get(item)!;
  if (j !== undefined && j !== -1) {
    temp[j] = mapped[i];                  // move row to new position
    tempdisposers[j] = disposers[i];
    indexes && (tempIndexes![j] = indexes[i]);
    j = newIndicesNext[j];                // advance to next occurrence
    newIndices.set(item, j);
  } else disposers[i]();                  // not in new — dispose
}
```

Walk old items [start..end]:
- Get target position j в new array.
- Если есть → reuse: copy mapped/disposers/indexes в `temp[j]`. Advance newIndices for duplicates.
- Если нет (returned undefined or -1 from advanced duplicates) → **dispose**: `disposers[i]()`.

**`j !== -1` check** — for duplicates: -1 marker означает "no more occurrences".

After Step 1: `temp[]` имеет reused rows в их new positions (for rows that exist in both old and new).

**Step 2: Materialize new positions** (S:150-159)
```ts
for (j = start; j < newLen; j++) {
  if (j in temp) {
    mapped[j] = temp[j];
    disposers[j] = tempdisposers[j];
    if (indexes) {
      indexes[j] = tempIndexes![j];
      indexes[j](j);                       // ← update reactive index
    }
  } else mapped[j] = createRoot(mapper);   // ← new row
}
```

Walk new positions [start..newLen):
- Если `j in temp` (reused from Step 1) → copy mapped/disposers/indexes. **`indexes[j](j)` — set reactive index to current position**.
- Else → **createRoot(mapper)** — new row, new createRoot scope.

**`j in temp` check** — uses `in` operator. `temp[j]` could be undefined (legitimate JSX value), `in` distinguishes "not set" vs "set to undefined". `temp = new Array(newLen)` creates sparse array — `in` returns false для unset slots.

**Step 3: Truncate** (S:161)
```ts
mapped = mapped.slice(0, (len = newLen));
```

Если new shorter than old, trim mapped. (Removed rows already disposed in Step 1.)

**Step 4: Snapshot** (S:163)
```ts
items = newItems.slice(0);
```

Copy newItems for next diff. **`.slice(0)`** — shallow clone. Defensive против mutation (Solid не assumes immutability).

### `mapper` closure (S:167-175)

```ts
function mapper(disposer: () => void) {
  disposers[j] = disposer;
  if (indexes) {
    const [s, set] = IS_DEV ? createSignal(j, { name: "index" }) : createSignal(j);
    indexes[j] = set;
    return mapFn(newItems[j], s);
  }
  return (mapFn as any)(newItems[j]);
}
```

Called by createRoot. Receives disposer. Stores в `disposers[j]`.

Если **indexes** (`mapFn.length > 1`) — create signal for reactive index. Store setter в indexes[j]. Call mapFn с item + signal accessor.

Если no indexes — call mapFn(item) только.

`j` — захвачен по closure (loop variable). Hmm — wait, `j` is `let` outside loop? Let me re-check. Actually `j` declared at top of returned function как `let j: number`. mapper accesses it via closure. **This is a closure-over-loop-var gotcha** — but works because mapper called synchronously inside the loop, before j is reassigned.

---

## 16.5. `indexArray` — non-keyed (S:186-254)

```ts
export function indexArray<T, U>(
  list: Accessor<readonly T[] | undefined | null | false>,
  mapFn: (v: Accessor<T>, i: number) => U,
  options: { fallback?: Accessor<any> } = {}
): () => U[] {
  let items: (T | typeof FALLBACK)[] = [],
    mapped: U[] = [],
    disposers: (() => void)[] = [],
    signals: Setter<T>[] = [],
    len = 0,
    i: number;

  onCleanup(() => dispose(disposers));
  return () => {
    const newItems = list() || [],
      newLen = newItems.length;
    (newItems as any)[$TRACK];
    return untrack(() => {
      // empty new handling (same as mapArray)
      if (newLen === 0) { ... }
      if (items[0] === FALLBACK) { ... }

      for (i = 0; i < newLen; i++) {
        if (i < items.length && items[i] !== newItems[i]) {
          signals[i](() => newItems[i]);    // ← update existing row's value signal
        } else if (i >= items.length) {
          mapped[i] = createRoot(mapper);   // ← new row at position i
        }
      }
      for (; i < items.length; i++) {
        disposers[i]();                      // ← dispose excess
      }
      len = signals.length = disposers.length = newLen;
      items = newItems.slice(0);
      return (mapped = mapped.slice(0, len));
    });
    function mapper(disposer: () => void) {
      disposers[i] = disposer;
      const [s, set] = IS_DEV
        ? createSignal(newItems[i], { name: "value" })
        : createSignal(newItems[i]);
      signals[i] = set;
      return mapFn(s, i);
    }
  };
}
```

**Гораздо проще** чем mapArray. Position-keyed.

Algorithm:
1. Empty new → dispose all + maybe fallback (same as mapArray).
2. For each position i in newItems:
   - **If exists в items + value changed** → `signals[i](() => newItems[i])` — update the row's value signal. Row stays mounted, just its data changes.
   - **If position is new** (i >= items.length) → `createRoot(mapper)` — new row.
3. Dispose excess rows (i >= newLen but < old.length).

**`mapper`** creates signal initialized with current item value. Returns mapFn called with accessor.

**Key difference vs mapArray**: no diff/move algorithm. Each row при position i bound к items[i] forever (пока его не disposed). If value at items[i] changes → signal update → row's reactive code re-runs.

**Performance**: O(N) — single pass. No Map allocation, no temp arrays.

**Trade-off**: если items shuffle (positions меняются) — каждый row пересчитается с новым value. Vs mapArray где rows перемещаются как whole units.

---

## 16.6. `Show` — conditional rendering (S:101-149)

```ts
export function Show<T>(props: {
  when: T | undefined | null | false;
  keyed?: boolean;
  fallback?: JSX.Element;
  children: JSX.Element | ((item: NonNullable<T> | Accessor<NonNullable<T>>) => JSX.Element);
}): JSX.Element {
  const keyed = props.keyed;
  const conditionValue = createMemo<T | undefined | null | boolean>(
    () => props.when,
    undefined,
    IS_DEV ? { name: "condition value" } : undefined
  );
  const condition = keyed
    ? conditionValue
    : createMemo(
        conditionValue,
        undefined,
        IS_DEV
          ? {
              equals: (a, b) => !a === !b,                      // ← boolean equality!
              name: "condition"
            }
          : { equals: (a, b) => !a === !b }
      );
  return createMemo(
    () => {
      const c = condition();
      if (c) {
        const child = props.children;
        const fn = typeof child === "function" && child.length > 0;
        return fn
          ? untrack(() =>
              (child as any)(
                keyed
                  ? (c as T)
                  : () => {
                      if (!untrack(condition)) throw narrowedError("Show");
                      return conditionValue();
                    }
              )
            )
          : child;
      }
      return props.fallback;
    },
    undefined,
    IS_DEV ? { name: "value" } : undefined
  ) as unknown as JSX.Element;
}
```

### Two memos: `conditionValue` и `condition`

- **`conditionValue`** — raw value of `props.when`. Subscribes deep.
- **`condition`**:
  - **If `keyed`** — same as conditionValue.
  - **If `!keyed`** — separate memo with **boolean-equality comparator**: `equals: (a, b) => !a === !b`.

**Boolean equality trick**: `!a === !b` returns true if both truthy or both falsy. So `5` и `7` are "equal" (both truthy). `null` и `false` are "equal" (both falsy).

**Effect**: при non-keyed (default) Show, `condition` only fires when **truthiness changes** — не на каждый change of value. Это значит `<Show when={state.user}>` не перерендерится когда user меняется с одного non-null object на другой — только когда user становится null.

**Keyed**: condition fires on every change. Дочерний render function получает new value as raw.

### Render memo (S:125-148)

```ts
return createMemo(() => {
  const c = condition();
  if (c) {
    const child = props.children;
    const fn = typeof child === "function" && child.length > 0;
    return fn ? untrack(() => (child as any)(...)) : child;
  }
  return props.fallback;
});
```

- Read condition. If truthy → render children. If falsy → render fallback.
- **`fn = typeof child === "function" && child.length > 0`** — children может быть function (render prop). `.length > 0` — accepts at least one arg.
- If render-prop → call с item:
  - **Keyed**: pass `c as T` — direct value.
  - **Non-keyed**: pass accessor `() => { if (!untrack(condition)) throw narrowedError("Show"); return conditionValue(); }`.
    - Accessor reads current conditionValue.
    - **Stale-check throw**: если condition теперь falsy, throw error "Stale read from <Show>". Защита от reading после unmount.

### `narrowedError(name)` (S:16-19)

```ts
const narrowedError = (name: string) =>
  IS_DEV
    ? `Attempting to access a stale value from <${name}> that could possibly be undefined. ...`
    : `Stale read from <${name}>.`;
```

Dev message: long explanation. Prod: short message.

---

## 16.7. `Switch` + `Match` (S:167-252)

`Switch` и `Match` работают вместе. `Match` сам по себе — просто container component, который ничего не рендерит:

```ts
export function Match<T>(props: MatchProps<T>) {
  return props as unknown as JSX.Element;
}
```

**Возвращает props as JSX.Element**! Это hack — Match передаёт **сам props объект** через JSX tree до Switch'а. Switch потом introspect'ит.

### `Switch` (S:167-221)

```ts
export function Switch(props: { fallback?: JSX.Element; children: JSX.Element }): JSX.Element {
  const chs = children(() => props.children);
  const switchFunc = createMemo(() => {
    const ch = chs() as unknown as MatchProps<unknown> | MatchProps<unknown>[];
    const mps = Array.isArray(ch) ? ch : [ch];
    let func: Accessor<EvalConditions | undefined> = () => undefined;
    for (let i = 0; i < mps.length; i++) {
      const index = i;
      const mp = mps[i];
      const prevFunc = func;
      const conditionValue = createMemo(
        () => (prevFunc() ? undefined : mp.when),
        undefined,
        IS_DEV ? { name: "condition value" } : undefined
      );
      const condition = mp.keyed
        ? conditionValue
        : createMemo(conditionValue, undefined, IS_DEV ? {...} : { equals: (a, b) => !a === !b });
      func = () => prevFunc() || (condition() ? [index, conditionValue, mp] : undefined);
    }
    return func;
  });
  return createMemo(
    () => {
      const sel = switchFunc()();
      if (!sel) return props.fallback;
      const [index, conditionValue, mp] = sel;
      const child = mp.children;
      const fn = typeof child === "function" && child.length > 0;
      return fn
        ? untrack(() => (child as any)(...))
        : child;
    }
  ) as unknown as JSX.Element;
}
```

Сложная. Step by step:

1. **`chs = children(() => props.children)`** — resolve children через `children` helper (Часть 10). Gives stable accessor.

2. **`switchFunc = createMemo(...)`** — outer memo. Builds **chain of memos**, one per Match.

   For each Match'а в children:
   - `conditionValue = createMemo(() => prevFunc() ? undefined : mp.when)` — **short-circuit chain**: если previous match'у уже matched → return undefined (skip). Иначе return our `when`.
   - `condition` — same boolean-eq trick as Show.
   - `func = () => prevFunc() || (condition() ? [index, conditionValue, mp] : undefined)` — current func returns either previous result OR our match if condition truthy.

   After loop: `func` is composition that returns `[index, conditionValue, mp]` for **first matching** Match'а, или undefined для none.

3. **Render memo** — call `switchFunc()()` — outer memo returns the func, inner call evaluates.
   - If undefined (no match) → fallback.
   - Else → render that Match's children (similar to Show — render-prop с accessor или direct).

**Why chain of memos?** Эффективность. Если Match #3 was selected, и какой-то signal in Match #5's `when` меняется — мы не должны re-evaluate всех from beginning. Memos cache previous results.

Stale-check (S:211): `if (untrack(switchFunc)()?.[0] !== index) throw narrowedError("Match")` — accessor returned to children throws if селектор changed away from this index.

---

## 16.8. `ErrorBoundary` (S:273-297)

```ts
let Errors: Set<Setter<any>>;
export function resetErrorBoundaries() {
  Errors && [...Errors].forEach(fn => fn());
}

export function ErrorBoundary(props: {
  fallback: JSX.Element | ((err: any, reset: () => void) => JSX.Element);
  children: JSX.Element;
}): JSX.Element {
  let err;
  if (sharedConfig!.context && sharedConfig!.load)
    err = sharedConfig.load(sharedConfig.getContextId());
  const [errored, setErrored] = createSignal<any>(err, IS_DEV ? { name: "errored" } : undefined);
  Errors || (Errors = new Set());
  Errors.add(setErrored);
  onCleanup(() => Errors.delete(setErrored));
  return createMemo(
    () => {
      let e: any;
      if ((e = errored())) {
        const f = props.fallback;
        if (IS_DEV && (typeof f !== "function" || f.length == 0)) console.error(e);
        return typeof f === "function" && f.length ? untrack(() => f(e, () => setErrored())) : f;
      }
      return catchError(() => props.children, setErrored);
    }
  ) as unknown as JSX.Element;
}
```

### Hydration: load prior error (S:278-279)

Если hydrating + load available → check if **error был serialized** from server-render. If yes, initial signal value = err. (Server rendered error fallback → client должен start in same state.)

### Errors Set tracking (S:281-283)

```ts
Errors || (Errors = new Set());
Errors.add(setErrored);
onCleanup(() => Errors.delete(setErrored));
```

Module-level `Errors: Set<Setter>`. Каждый ErrorBoundary adds its setter. `resetErrorBoundaries()` calls all setters (без args → set undefined → reset all).

Use case: hot reload / dev tooling — programmatic "reset all errors".

### Render logic (S:285-292)

```ts
() => {
  let e: any;
  if ((e = errored())) {
    const f = props.fallback;
    if (IS_DEV && (typeof f !== "function" || f.length == 0)) console.error(e);
    return typeof f === "function" && f.length ? untrack(() => f(e, () => setErrored())) : f;
  }
  return catchError(() => props.children, setErrored);
}
```

- **If errored** → render fallback.
  - Если function with arg → call с (err, resetFn).
  - Else → render as-is.
  - **Dev**: console.error если fallback не error-aware function.
  - **reset**: `() => setErrored()` — call with no args → undefined → exits error state.

- **If not errored** → `catchError(() => props.children, setErrored)`:
  - Render children внутри catchError boundary.
  - If error thrown → setErrored(error) → re-render с fallback.

---

## 16.9. Сравнение с Flint

| Component | Solid | Flint |
|---|---|---|
| `For` | через mapArray | через mapArrayKeyed (control-flow.ts) |
| `Index` | через indexArray | через indexArrayKeyed |
| `Show` | createMemo + boolean-eq | similar |
| `Switch` / `Match` | chain of memos | similar |
| `Dynamic` | createMemo + typeof switch | similar |
| `ErrorBoundary` | catchError + state signal | similar |
| `mapArray` algorithm | Adam Haile S-array port | у нас был свой, потом перенесли (см. control-flow.ts) |
| Reactive index в For | через индивидуальные signals | мы тоже |
| boolean-eq в Show | `equals: (a,b) => !a === !b` | similar |
| `keyed` option в Show | yes | not sure |
| Hydration load в ErrorBoundary | yes | нет |
| `resetErrorBoundaries()` | yes | нет |

---

## Что нужно запомнить из Части 16

1. **All flow-components are just createMemo + condition**. Никакой magic, чистая реактивность.

2. **`For` = createMemo(mapArray(...))**. `<For>` обёртка вокруг `mapArray` — главный keyed reconciler.

3. **`mapArray` algorithm**: skip common prefix → skip common suffix → build newIndices Map → match old to new positions (move/dispose) → materialize (reuse/create) → truncate + snapshot.

4. **`newIndicesNext` для duplicates**: если items повторяются, backward walk builds chain of "next occurrence indexes". Это lets matching old[i+1] -> new[i+1] when both have same value.

5. **`indexArray` = position-keyed**. Каждый position bound к row. Value change → update row's value signal (row stays). No diff algorithm.

6. **`createRoot(mapper)`** per row — каждая row имеет isolated lifetime. Dispose row → disposes its createRoot scope.

7. **Reactive index в For**: `indexes[j](j)` — call setter with new position. Children получают accessor, re-react при reorder.

8. **`Show` boolean-eq trick**: `equals: (a, b) => !a === !b` — condition только перерендерится когда **truthiness** changes, not when value within truthy bucket changes.

9. **`Show` keyed mode**: render-prop получает raw value. Non-keyed: accessor с stale-check throw.

10. **`Switch` = chain of memos**. Each Match'а wraps в conditionValue/condition. Chain short-circuits через `prevFunc() ? undefined : ...`.

11. **`Match` returns props as JSX.Element** (hack). Switch then introspect's children через `children()` helper.

12. **`ErrorBoundary` = signal + catchError**. Set tracks all boundaries for `resetErrorBoundaries()`. Hydration загружает prior error если serialized.

13. **`$TRACK` symbol access** в mapArray/indexArray — store-aware deep tracking. Для plain arrays = no-op.

14. **Stale-check throw** — accessors в render-props throw "Stale read from <X>" если caller's scope unmounted. Защита от async race conditions.
