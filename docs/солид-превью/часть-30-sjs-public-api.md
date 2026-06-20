# Часть 30. S.js Public API — `S`, `S.data`, `S.root`, `S.on`, `S.freeze`, `S.sample`

Файл: `references/S/src/S.ts` (832 строки). Часть 1 покрывает **public API** — типы, S-factory, и все методы `S.*`. Часть 31 — internal implementation.

S.js — **прародитель Solid'овской реактивности**. Adam Haile, 2015-2017. Solid'овский `signal.ts` начинается комментарием "Inspired by S.js". Понимая S.js, мы видим **истоки идей** — что было заложено изначально, что Solid добавил/изменил.

---

## 30.1. Mental model — что такое S.js

S.js предлагает **единственный примитив** — функция `S(fn)`. Возвращает accessor.

```js
import S from 's-js';

S.root(() => {
  const x = S.data(1);       // создать сигнал
  const doubled = S(() => x() * 2);  // создать вычисление
  
  console.log(doubled());    // → 2
  x(5);                       // установить
  console.log(doubled());    // → 10
});
```

**Ключевые отличия от Solid**:
- **Единый callable API** — `S()` это и эффект, и memo. Solid разделил на `createEffect` / `createMemo` / `createRenderEffect`.
- **`S.data(value)` вместо `createSignal(value)`** — возвращает **single function** (call without args = get, with args = set). Solid возвращает `[get, set]` tuple.
- **`S.freeze` вместо `batch`**, **`S.sample` вместо `untrack`** — другие имена.
- **`S.root` обязательна** — без неё computations leak (warn). Solid тоже warn'ит но в dev.
- **Никакого `effect` vs `renderEffect` distinction** — S() всегда synchronous.

---

## 30.2. Public types (S:1-75)

```ts
export type SignalOrType<T> = T | DataSignal<T> | ((value?: T) => T);
export type SignalOrTypeArray<T> =
  | SignalOrType<T>
  | SignalOrType<T[]>
  | SignalOrType<T>[]
  | SignalOrType<T[]>[];

export interface S {
  // Computation root
  root<T>(fn: (dispose: () => void) => T): T;

  // Computation constructors
  <T>(fn: () => T): () => T;
  <T>(fn: (v: T) => T, seed: T): () => T;
  on<T>(ev: () => any, fn: () => T): () => T;
  on<T>(ev: () => any, fn: (v: T) => T, seed: T, onchanges?: boolean): () => T;
  effect<T>(fn: () => T): void;
  effect<T>(fn: (v: T) => T, seed: T): void;

  // Data signal constructors
  data<T>(value: T): DataSignal<T>;
  value<T>(value: T, eq?: (a: T, b: T) => boolean): DataSignal<T>;

  // Batching changes
  freeze<T>(fn: () => T): T;

  // Sampling a signal
  sample<T>(fn: () => T): T;

  // Convenience methods
  $<T>(value: SignalOrType<T>): T;
  compile<T>(value: SignalOrTypeArray<T>[]): T[];

  // Freeing external resources
  cleanup(fn: (final: boolean) => any): void;

  // experimental - methods for creating new kinds of bindings
  isFrozen(): boolean;
  isListening(): boolean;
  makeDataNode<T>(value: T): IDataNode<T>;
  makeComputationNode<T, S>(fn, seed, orphan, sample): { node, value };
  disposeNode(node: INode<any>): void;

  // EXPERIMENTAL - asynchronous root
  unsafeAsyncRoot<T>(fn: (dispose: () => void) => Promise<T>): Promise<T>;
}

export interface DataSignal<T> {
  (): T;
  (val: T): T;
}

const SYM = Symbol("S");
```

**`DataSignal<T>` interface — overloaded function**:
- `signal()` → get value.
- `signal(val)` → set value, return val.

**Один callable** для both. В Solid'е этот pattern был бы наш `SignalImpl.value` getter/setter (или `[get, set]` tuple).

**`SignalOrType<T>`** — union type для convenience methods (`$`, `compile`). Может быть raw value, DataSignal, OR plain function.

**`SYM = Symbol("S")`** — marker для distinguishing S-functions from other functions. Любой S-output (S(), S.data(), S.value()) помечен `signal[SYM] = true`. Используется в `S.$` (см. ниже).

**experimental API** — `makeDataNode`, `makeComputationNode`, `disposeNode` — low-level node creation для библиотек, которым нужен fine-grained control. Solid скрывает это (вы должны использовать factories), S.js экспонирует.

**`unsafeAsyncRoot`** — async-aware root. Видимо experimental — пометка "may lead to memory leaks". Для async/await scenarios.

---

## 30.3. `S` — главный factory (S:78-103)

```ts
var S = <S>function S<T>(fn: (v: T | undefined) => T, value?: T): () => T {
  if (Owner === null)
    console.warn("computations created without a root or parent will never be disposed");

  var { node, value: _value } = makeComputationNode(fn, value, false, false);

  var comp;
  if (node === null) {
    comp = function computation() {
      return _value;
    };
  } else {
    comp = function computation() {
      return node!.current();
    };
  }

  // @ts-ignore
  comp[SYM] = true;

  return comp;
};
```

### Step by step

1. **Owner null warning** — same pattern as Solid (Часть 3). Without root → leak.

2. **`makeComputationNode(fn, value, false, false)`** — creates computation node. Returns `{ node, value }` — note: node may be null!

3. **Null node optimization**: if `node === null` → computation is **static** (fn доказано не имеет dependencies). Just cache the computed value, return wrapper.

4. **Non-null node**: wrap `node.current()` access.

5. **Mark with SYM**: comp[SYM] = true.

### Key insight: recycling optimization

`makeComputationNode` may return `null` node when it determines computation can be **recycled** to parent owner (no sources, no owned, no cleanups). This means **the computation effectively dissolved into parent** — its value computed once, no reactive infrastructure needed.

**This is unique to S.js**. Solid always creates a Computation node, never recycles. S.js attempts to **inline computations into parents** when possible — saves memory.

### Compatibility export (S:106)

```ts
Object.defineProperty(S, "default", { value: S });
export default S;
```

CommonJS compat — `require('s-js').default` and `require('s-js')` both work.

---

## 30.4. `S.unsafeAsyncRoot` (S:110-144)

```ts
S.unsafeAsyncRoot = function unsafeAsyncRoot<T>(
  fn: (dispose: () => void) => Promise<T>,
): Promise<T> {
  var owner = Owner,
    disposer = fn.length === 0
      ? null
      : function _dispose() {
          if (root === null) { /* nothing to dispose */ }
          else if (RunningClock !== null) {
            RootClock.disposes.add(root);
          } else {
            dispose(root);
          }
        },
    root = disposer === null ? UNOWNED : getCandidateNode();

  Owner = root;

  return (disposer === null ? (fn as any)() : fn(disposer))
    .finally(() => {
      Owner = owner;
    })
    .then((result: T) => {
      if (
        disposer !== null &&
        recycleOrClaimNode(root, null as any, undefined, true)
      ) {
        root = null!;
      }
      return result;
    });
};
```

**Async root** — allows top-level `await` inside.

`fn.length === 0` trick (как в Solid createRoot — Часть 7): zero-args fn → UNOWNED scope. With args → real scope с disposer.

**Setup**: swap Owner = root. Call fn(disposer).

**Promise.finally**: restore Owner. Always runs regardless of resolve/reject.

**Promise.then**: after resolution, try `recycleOrClaimNode` — see if root can be folded back. If yes → set root = null.

**"unsafe"** because:
- Memory leak risk если disposer не вызван.
- Mixing sync/async roots untested.
- Nested async roots have unspecified behavior.

This is experimental. Solid не имеет direct equivalent — encourages explicit `createRoot` + manual async management.

---

## 30.5. `S.root(fn)` (S:146-179)

```ts
S.root = function root<T>(fn: (dispose: () => void) => T): T {
  var owner = Owner,
    disposer = fn.length === 0
      ? null
      : function _dispose() {
          if (root === null) { /* nothing */ }
          else if (RunningClock !== null) {
            RootClock.disposes.add(root);
          } else {
            dispose(root);
          }
        },
    root = disposer === null ? UNOWNED : getCandidateNode(),
    result: T;

  Owner = root;

  try {
    result = disposer === null ? (fn as any)() : fn(disposer);
  } finally {
    Owner = owner;
  }

  if (
    disposer !== null &&
    recycleOrClaimNode(root, null as any, undefined, true)
  ) {
    root = null!;
  }

  return result;
};
```

**Same idea as `unsafeAsyncRoot`** but sync.

Уже знакомые patterns (Часть 7 Solid):
- `fn.length === 0` → UNOWNED.
- Swap Owner.
- try/finally restore.
- After fn → maybe recycle root node.

**Notable**: dispose logic checks `RunningClock !== null`:
- If clock running → add to `RootClock.disposes` queue (deferred dispose).
- Else → immediate `dispose(root)`.

This is **reentrancy safety**. Если dispose() called from inside a running computation, defer instead of disposing inline (would corrupt state).

In Solid: similar pattern through `cleanNode` + scheduling. S.js's explicit queue more visible.

---

## 30.6. `S.on(ev, fn, seed?, onchanges?)` (S:181-209)

```ts
S.on = function on<T>(
  ev: () => any,
  fn: (v?: T) => T,
  seed?: T,
  onchanges?: boolean,
) {
  if (Array.isArray(ev)) ev = callAll(ev);
  onchanges = !!onchanges;

  return S(on, seed);

  function on(value: T | undefined) {
    var listener = Listener;
    ev();
    if (onchanges) onchanges = false;
    else {
      Listener = null;
      value = fn(value);
      Listener = listener;
    }
    return value;
  }
};

function callAll(ss: (() => any)[]) {
  return function all() {
    for (var i = 0; i < ss.length; i++) ss[i]();
  };
}
```

**Explicit dependency tracking** — fn only reacts to `ev` changes, not to anything fn reads internally.

### How it works

`on(ev, fn)` returns a computation that:
1. Calls `ev()` — **tracked** (subscribes to ev's reactive reads).
2. If `onchanges=true` flag set → skip first run, only react to changes.
3. Otherwise → call `fn(value)` with **Listener=null** (sampled, no tracking).
4. Return result.

So **ev controls when fn runs**, **fn doesn't track its own reads**.

### Array form (S:187, S:205-209)

If `ev` is array → `callAll(ev)` wraps it so all elements called. Multiple deps explicit.

### `onchanges` flag

When `true`, **first invocation skipped** — fn doesn't run, just returns seed. Subsequent invocations work normally.

Use case: "watch X, but don't run handler on initial setup".

### Comparison with Solid

Solid has equivalent `on()` helper (Часть 10):
```ts
on(deps, fn, options?)
```

**Solid's version slightly more sophisticated**:
- Deps array → values passed to fn as arguments.
- `defer: true` option for "skip first run".
- prev input passed to fn.

S.js's is simpler — fn doesn't receive deps values, only previous result.

Functionally equivalent.

---

## 30.7. `S.effect(fn, value?)` (S:211-213)

```ts
S.effect = function effect<T>(fn: (v: T | undefined) => T, value?: T): void {
  makeComputationNode(fn, value, false, false);
};
```

**3 lines**. Difference from S():
- Doesn't return accessor.
- Doesn't wrap in SYM-marked function.

It's S() **without** the result — fire-and-forget side effect.

Use case: `S.effect(() => console.log(x()))` — log on changes, no return value.

Equivalent of Solid'овского `createRenderEffect` (Часть 8) — sync, no return.

---

## 30.8. `S.data(value)` (S:215-230)

```ts
S.data = function data<T>(value: T): (value?: T) => T {
  var node = new DataNode(value);

  let sig = function data(value?: T): T {
    if (arguments.length === 0) {
      return node.current();
    } else {
      return node.next(value);
    }
  };

  // @ts-ignore
  sig[SYM] = true;

  return sig;
};
```

**Returns single function**, dual-purpose:
- **No args** → get (`signal()` → value).
- **With arg** → set (`signal(5)` → write 5, return 5).

**`arguments.length === 0` detection** — distinguishes get from set. **Even `signal(undefined)` is a set** (sets to undefined).

`node.current()` reads + subscribes Listener (if any).
`node.next(value)` writes + schedules observers.

`sig[SYM] = true` marker.

Solid'овская версия (createSignal) возвращает `[get, set]` tuple — explicit separation. S.js merges them. Trade-off:
- **S.js**: 1 function per signal (less memory). But `signal(undefined)` ambiguous (set or get?).
- **Solid**: 2 functions, no ambiguity. Setter accepts updater functions.

---

## 30.9. `S.value(value, eq?)` (S:232-264)

```ts
S.value = function value<T>(
  current: T,
  eq?: (a: T, b: T) => boolean,
): DataSignal<T> {
  var node = new DataNode(current),
    age = -1;
  var sig = function value(update?: T) {
    if (arguments.length === 0) {
      return node.current();
    } else {
      var same = eq ? eq(current, update!) : current === update;
      if (!same) {
        var time = RootClock.time;
        if (age === time)
          throw new Error(
            "conflicting values: " + update + " is not the same as " + current,
          );
        age = time;
        current = update!;
        node.next(update!);
      }
      return update!;
    }
  };

  sig[SYM] = true;

  return sig;
};
```

**Like S.data but with equality check** — only fires if value actually changed.

**Conflict detection**: if same signal written twice **in same clock tick** with different values → throws error. Prevents non-deterministic writes within batch.

**`age === time`** check — записываем `age = RootClock.time` на каждый write. Если новый write в том же time с different value → conflict.

This is **stronger guarantee than Solid**. Solid's writeSignal silently picks last value within batch. S.js complains.

Use case: enforce write-once-per-batch semantics. Catches bugs где two different code paths fight over signal value.

---

## 30.10. `S.$(value)` (S:266-273)

```ts
S.$ = function get<T>(value: SignalOrType<T>): T {
  // @ts-ignore
  while (value && value[SYM]) {
    // @ts-ignore
    value = value()!;
  }
  return <T>value;
};
```

**"Unwrap signals" utility**. Recursively call `value()` while it's marked SYM. Returns raw value.

Handles:
- Raw value → return as is.
- `S.data(x)` → call to get x.
- `S(() => S.data(x))` → call to get inner signal, call again to get x.
- Nested infinitely.

`SYM` marker определяет stop point. Non-S functions not unwrapped.

Use case: convenience reader для unknown types — "give me the value, whatever it is".

---

## 30.11. `S.compile(value)` (S:275-281)

```ts
S.compile = function compile<T>(value: SignalOrTypeArray<T>[]): T[] {
  value = S.$(value);
  return Array.isArray(value)
    ? // @ts-ignore
      value.flatMap(S.compile).filter((v) => v != undefined)
    : S.$(value);
};
```

**Flattens nested signal arrays**.

If value is array → recursively compile each, flatten, filter out null/undefined.
Else → just unwrap.

Use case: rendering nested template arrays. Akin to JSX children flattening.

---

## 30.12. `S.freeze(fn)` (S:283-301)

```ts
S.freeze = function freeze<T>(fn: () => T): T {
  var result: T = undefined!;

  if (RunningClock !== null) {
    result = fn();
  } else {
    RunningClock = RootClock;
    RunningClock.changes.reset();

    try {
      result = fn();
      event();
    } finally {
      RunningClock = null;
    }
  }

  return result;
};
```

**Equivalent of Solid'овского `batch()`**.

**Re-entry**: if clock already running → just call fn (we're already in a batch).

**Otherwise**: set RunningClock, reset changes queue, run fn, call `event()` to flush.

`event()` triggers the update cycle (Часть 31).

**Difference from Solid batch**: more explicit clock state machine. Solid uses similar pattern through `Updates` allocation в `runUpdates`. Same idea.

---

## 30.13. `S.sample(fn)` (S:303-312)

```ts
S.sample = function sample<T>(fn: () => T): T {
  var result: T,
    listener = Listener;

  Listener = null;
  result = fn();
  Listener = listener;

  return result;
};
```

**Equivalent of Solid'овского `untrack()`**.

Swap Listener = null → call fn → restore. Reads inside don't subscribe.

**Difference from Solid untrack**: no ExternalSource branch, no fast path. Just basic swap.

---

## 30.14. `S.cleanup(fn)` (S:314-321)

```ts
S.cleanup = function cleanup(fn: (final: boolean) => void): void {
  if (Owner === null)
    console.warn("cleanups created without a root or parent will never be run");
  else if (Owner.cleanups === null) Owner.cleanups = [fn];
  else Owner.cleanups.push(fn);
};
```

**Equivalent of Solid'овского `onCleanup()`** (Часть 6).

**Different signature**: cleanup receives **`final: boolean`** flag.
- `final = true` → final dispose (computation never running again).
- `final = false` → re-run cleanup (computation re-running, cleanup before next run).

Solid's onCleanup has **no such distinction** — always called same way. Caller has to track state themselves.

S.js's API more informative — useful for resources that **differ** behavior on final vs intermediate cleanup (e.g., close connection on final, just reset state on intermediate).

---

## 30.15. Experimental low-level API (S:323-358)

```ts
// experimental : exposing node constructors and some state
S.makeDataNode = function makeDataNode(value) {
  return new DataNode(value);
};

export interface IClock { time(): number; }
interface INode<T> { clock(): IClock; current(): T; }
interface IDataNode<T> extends INode<T> { next(value: T): T; }

S.makeComputationNode = makeComputationNode;
S.disposeNode = function disposeNode(node: ComputationNode) {
  if (RunningClock !== null) {
    RootClock.disposes.add(node);
  } else {
    dispose(node);
  }
};

S.isFrozen = function isFrozen() {
  return RunningClock !== null;
};

S.isListening = function isListening() {
  return Listener !== null;
};
```

**Low-level accessors** for advanced usage:
- `makeDataNode` — create raw DataNode instance (bypass `S.data` wrapping).
- `makeComputationNode` — create raw ComputationNode (full control over orphan/sample flags).
- `disposeNode` — explicit dispose с reentrancy handling.
- `isFrozen` / `isListening` — query runtime state.

Used by **Surplus.js** (Adam'а JSX framework на S.js) для optimizations. Library authors get fine-grained control without going through wrapper functions.

**Solid hides this** — public API только high-level. S.js exposes for power users.

---

## 30.16. Сравнение S.js vs Solid public API

| Concept | S.js | Solid |
|---|---|---|
| Signal create | `S.data(v)` → single fn | `createSignal(v)` → `[get, set]` |
| Eq check signal | `S.value(v, eq?)` | `createSignal(v, { equals })` |
| Computation | `S(fn)` | `createMemo(fn)` или `createEffect(fn)` |
| Effect (no return) | `S.effect(fn)` | `createRenderEffect(fn)` |
| Root | `S.root(fn)` | `createRoot(fn)` |
| Batch | `S.freeze(fn)` | `batch(fn)` |
| Untrack | `S.sample(fn)` | `untrack(fn)` |
| onCleanup | `S.cleanup((final) => ...)` | `onCleanup(() => ...)` |
| Explicit deps | `S.on(ev, fn)` | `on(deps, fn)` |
| Unwrap helper | `S.$(v)` | нет |
| Flatten helper | `S.compile(v)` | через `children` |
| Async root | `S.unsafeAsyncRoot(fn)` | createRoot + manual |
| Conflict detection | `S.value` throws on conflict | silently last-wins |
| Low-level node API | exposed (`makeDataNode`, etc.) | hidden |
| `final` flag in cleanup | да | нет |

**Notable S.js-isms not in Solid**:
- **Computation recycling** — null node return when no deps.
- **Conflict detection** в S.value.
- **`final` flag** в cleanup.
- **`S.$` / `S.compile`** convenience helpers.
- **Low-level API exposure**.

**Solid additions**:
- `[get, set]` tuple (clearer API).
- `createMemo` vs `createEffect` distinction.
- Catch errors (`catchError`).
- Transitions / Suspense.
- DevHooks.

---

## 30.17. Что S.js нам показывает

**Дух минимализма**. 832 LOC vs Solid'овских 1829. Те же core ideas, меньше шумного.

**Дизайн-решения которые Solid отвернул**:
- **Single callable signal** — confusion potential. Solid выбрал tuple.
- **Computation recycling** — micro-opt. Solid не делает (always create node).
- **Conflict detection в `S.value`** — strict semantics. Solid silent.
- **Low-level API public** — power. Solid hide.

**Что можно унести в Flint**:
- **`final` flag в cleanup** — useful semantic, easy add.
- **Conflict detection variant** — opt-in via `signal(v, { strict: true })` или подобное.
- **`S.$` recursive unwrap** — convenience для compiler output handling.
- **Computation recycling pattern** — micro-opt, ~50 LOC. Memory saving для apps с many disposable computations.

---

## Что нужно запомнить из Части 30

1. **S.js — прародитель Solid'а**. Те же core ideas (sources/observers, push/pull, owner tree), меньше surface area.

2. **Single callable API**: `signal()` для get, `signal(v)` для set. `arguments.length === 0` distinguishes.

3. **`SYM` symbol marker** — distinguishes S-functions from regular. Used by `S.$` для recursive unwrap.

4. **`S()` returns null или wrapped accessor** based on whether computation was recyclable.

5. **Computation recycling** (S:577-624) — если computation has no sources/owned/cleanups → fold into parent owner. Memory optimization.

6. **`S.root(fn)`** — same as Solid'овский createRoot. `fn.length === 0` → UNOWNED. With args → real scope.

7. **`S.on(ev, fn, seed?, onchanges?)`** — explicit dep tracking. ev tracked, fn sampled. `onchanges=true` skips first run.

8. **`S.data` vs `S.value`** — S.data simple write. S.value adds equality check + conflict detection (throws if same signal written twice with different values in same tick).

9. **`S.freeze(fn)` = batch**. **`S.sample(fn)` = untrack**.

10. **`S.cleanup((final: boolean) => ...)`** — cleanup receives final flag. final=true → permanent dispose. final=false → re-run before next computation.

11. **`S.$(value)` recursive unwrap** — walks SYM-marked functions, returns raw value. Convenience helper.

12. **`unsafeAsyncRoot`** — async root with Promise return. Experimental, leak-prone.

13. **Low-level API exposed**: makeDataNode, makeComputationNode, disposeNode, isFrozen, isListening. For library authors.

14. **No `final` flag in Solid'овском onCleanup** — gap. Easy add для Flint (~5 LOC, useful semantic).

15. **No conflict detection в Solid'е** — silent last-wins. S.js'овский variant catches bugs.

16. **Computation recycling unique to S.js** — Solid always creates node. Could be ported if memory critical.
