# Часть 11. Transition / Suspense — concurrent rendering

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

Это **самая сложная** часть Solid'а. Transition + Suspense вместе занимают ~30% complexity всего файла — каждый branch в `readSignal`/`writeSignal`/`runComputation`/`completeUpdates`/`cleanNode` имеет дополнительный transition-вариант через `tValue`/`tState`/`tOwned`.

Мы во Flint **этого вообще не делаем** — пропустили целиком. Эта часть — для понимания **что мы НЕ имплементировали** и насколько большая task'а это была бы.

---

## 11.1. Зачем нужны transitions

**Проблема**: write в signal → синхронный re-run всех зависимых computation'ов → возможны тяжёлые операции (фильтрация 10k записей, layout calculation) → frame drops, jank.

**React'овское решение через useTransition**:
```jsx
const [isPending, startTransition] = useTransition();

const handleChange = (e) => {
  startTransition(() => {
    setHeavyFilter(e.target.value);  // ← inside transition
  });
};
```

Что даёт:
- Write inside transition → React **не block'ает** main thread немедленно.
- Старый UI (со старым value) остаётся видимым.
- React в background-priority пересчитывает дерево с новым value.
- Когда готово — atomic commit нового UI.
- `isPending` — флаг во время этой "computation in flight" фазы.

Solid'овская семантика — та же. API:

```ts
const [pending, start] = useTransition();
start(() => setHeavyFilter(value));
pending();  // true пока transition running
```

Plus более низкоуровневый `startTransition(fn)` который возвращает Promise<void>.

**Suspense** — поверх transitions: если внутри transition есть async resources которые "pending" → весь UI остаётся на старом state пока promise'ы не resolved'ились (или show fallback если новые resources).

---

## 11.2. Архитектура: shadow graph

Идея: вместо того чтобы синхронно apply write → клонируем "теневое" состояние signal'а. Все computation'ы которые читают signal внутри transition — видят shadow value. Когда transition ready — atomic commit shadow в real.

**Shadow fields** (Часть 1):
- `SignalState.tValue?` — shadow value.
- `Computation.tState?` — shadow state.
- `Memo.tOwned?` — shadow children (computation'ы созданные inside transition).

**Transition state** глобал (S:117-127):

```ts
export interface TransitionState {
  sources: Set<SignalState<any>>;        // signals с pending tValue
  effects: Computation<any>[];            // effects deferred to commit
  promises: Set<Promise<any>>;            // pending async resources
  disposed: Set<Computation<any>>;        // nodes marked for deferred dispose
  queue: Set<Computation<any>>;           // nodes scheduled через Scheduler
  scheduler?: (fn: () => void) => unknown;
  running: boolean;                        // флаг "в фазе recompute"
  done?: Promise<void>;                    // resolve при commit
  resolve?: () => void;
}
```

**`Transition` global** (S:52) — указатель на текущую active transition или null.

**Phases**:
1. **Initiate**: `startTransition(fn)` → создаёт Transition → запускает fn в shadow mode.
2. **Accumulate**: writes идут в tValue вместо value. computation'ы пересчитываются через tState/tOwned. Real graph не трогается.
3. **Wait**: если есть promises (от Suspense'нутых resources) — ждём.
4. **Commit**: когда все promises resolved → `completeUpdates` finishes transition → tValue → value, tOwned → owned, disposed.forEach(cleanNode).

---

## 11.3. `startTransition` построчно (S:1073-1102)

```ts
export function startTransition(fn: () => unknown): Promise<void> {
  if (Transition && Transition.running) {
    fn();
    return Transition.done!;
  }
  const l = Listener;
  const o = Owner;
  return Promise.resolve().then(() => {
    Listener = l;
    Owner = o;
    let t: TransitionState | undefined;
    if (Scheduler || SuspenseContext) {
      t =
        Transition ||
        (Transition = {
          sources: new Set(),
          effects: [],
          promises: new Set(),
          disposed: new Set(),
          queue: new Set(),
          running: true
        });
      t.done || (t.done = new Promise(res => (t!.resolve = res)));
      t.running = true;
    }
    runUpdates(fn, false);
    Listener = Owner = null;
    return t ? t.done : undefined;
  });
}
```

### Re-entry guard (S:1074-1077)

```ts
if (Transition && Transition.running) {
  fn();
  return Transition.done!;
}
```

Если уже внутри transition + running → просто execute fn (она добавит writes в текущую transition).

### Snapshot Owner/Listener (S:1078-1079)

```ts
const l = Listener;
const o = Owner;
```

Сохраняем для восстановления после Promise.resolve().then().

### Microtask defer (S:1080)

```ts
return Promise.resolve().then(() => { ... });
```

Transition стартует **в microtask'е**, не sync. Это означает любые pending sync writes сначала отрабатывают, потом transition берёт shadow snapshot.

### Setup transition (S:1083-1097)

```ts
let t: TransitionState | undefined;
if (Scheduler || SuspenseContext) {
  t = Transition || (Transition = {
    sources: new Set(),
    effects: [],
    promises: new Set(),
    disposed: new Set(),
    queue: new Set(),
    running: true
  });
  t.done || (t.done = new Promise(res => (t!.resolve = res)));
  t.running = true;
}
```

**Создаём Transition ТОЛЬКО если** есть Scheduler ИЛИ SuspenseContext. Это значит:
- В простых приложениях без Suspense/Scheduler → `startTransition` becomes no-op transition-wise (просто runs fn через runUpdates).
- В приложениях с Suspense — full machinery.

Это pay-per-use оптимизация.

### Run + cleanup (S:1098-1100)

```ts
runUpdates(fn, false);
Listener = Owner = null;
return t ? t.done : undefined;
```

`runUpdates(fn, false)` — write-wave. Inside fn writes go through writeSignal which sees `Transition.running === true` → пишет в tValue.

После fn → reset Listener/Owner (мы в microtask'е, не в normal scope).

Return Promise<void> = transition.done, который resolve'ится в completeUpdates на коммите.

---

## 11.4. Как writes ведут себя в transition

Возвращаемся к `writeSignal` (S:1332-1367):

```ts
if (Transition) {
  const TransitionRunning = Transition.running;
  if (TransitionRunning || (!isComp && Transition.sources.has(node))) {
    Transition.sources.add(node);
    node.tValue = value;
  }
  if (!TransitionRunning) node.value = value;
} else node.value = value;
```

**Если `Transition` exists**:
- **Если running ИЛИ (не memo self-publish И уже в sources)** → пишем в `tValue`, регистрируем в `sources`.
- **Если НЕ running** → пишем и в `value` тоже (commit).

**Если `Transition === null`** → просто `value`.

Это даёт **transactional writes** — внутри transition value не меняется, только tValue. Subscribers, читающие через readSignal с `Transition.running`, получат tValue (S:1328). Все остальные — старый value.

---

## 11.5. Как reads ведут себя в transition

`readSignal` (S:1293-1330):

```ts
const runningTransition = Transition && Transition.running;
if (
  (this as Memo<any>).sources &&
  (runningTransition ? (this as Memo<any>).tState : (this as Memo<any>).state)
) {
  if (state === STALE) updateComputation(...);
  else lookUpstream...;
}
if (Listener) { /* subscribe — same as normal */ }
if (runningTransition && Transition!.sources.has(this)) return this.tValue;
return this.value;
```

Главные branches:
- Memo dirty check: `runningTransition ? tState : state`.
- Recompute через updateComputation passes через runComputation which uses `Transition.sources.has(node) ? tValue : value` (S:1375).
- Return: `runningTransition && sources.has(this) ? tValue : value`.

**Эффект**: внутри transition computation'ы видят **consistent shadow snapshot** signals. Снаружи — все ещё old value.

---

## 11.6. Как Computation'ы пересчитываются в transition

`runComputation` (S:1393-1430) — мы видели в Часть 3:

```ts
if (!node.updatedAt || node.updatedAt <= time) {
  if (node.updatedAt != null && "observers" in node) {
    writeSignal(node as Memo<any>, nextValue, true);
  } else if (Transition && Transition.running && node.pure) {
    if (!Transition.sources.has(node as Memo<any>)) node.value = nextValue;
    Transition.sources.add(node as Memo<any>);
    (node as Memo<any>).tValue = nextValue;
  } else node.value = nextValue;
  node.updatedAt = time;
}
```

Memo first run inside transition:
- updatedAt is null → не the first branch.
- Transition.running + pure → second branch:
  - **Также пишем `node.value = nextValue`** для committed view (если узел не в sources, это first-time creation в transition — also commit).
  - Add to sources.
  - **Write `tValue = nextValue`** для shadow view.

Это значит memo'ы которые **впервые создаются** внутри transition имеют корректные value И tValue. Если transition cancel'ится — value останется (никаких rollback'ов для новых memo'ов).

---

## 11.7. Children в transition

`createComputation` (S:1432-1502) — мы видели в Часть 3:

```ts
if (Owner === null) /* warning */;
else if (Owner !== UNOWNED) {
  if (Transition && Transition.running && (Owner as Memo<Init, Next>).pure) {
    if (!(Owner as Memo<Init, Next>).tOwned) (Owner as Memo<Init, Next>).tOwned = [c];
    else (Owner as Memo<Init, Next>).tOwned!.push(c);
  } else {
    if (!Owner.owned) Owner.owned = [c];
    else Owner.owned.push(c);
  }
}
```

Внутри transition + Owner pure → push в `tOwned`. Иначе в `owned`.

**Why pure only?** Потому что non-pure children (createEffect) deferred до commit anyway — нет смысла tracking их в shadow tree.

При commit в completeUpdates: `(v as Memo<any>).owned = (v as Memo<any>).tOwned!` (S:1583) — shadow children становятся real.

При abort (rare, не explicit Solid API — но conceptually):
- tOwned остаётся untouched.
- Если completeUpdates пройдёт без `finish transition` (есть pending promises) → нам надо ждать.
- На abort — нужно cleanup'нуть tOwned children, restore old owned. Solid этого не делает explicitly (нет abort API), но conceptually это easy: cleanNode each tOwned, set tOwned = undefined.

---

## 11.8. `completeUpdates` transition branch (S:1562-1597)

Мы видели в Части 4. Главные branches:

**finish transition** (S:1564-1589) — все promises resolved + queue empty:
```ts
const sources = Transition.sources;
const disposed = Transition.disposed;
Effects!.push.apply(Effects, Transition!.effects);   // ← deferred effects merged
res = Transition.resolve;
for (const e of Effects!) {
  "tState" in e && (e.state = e.tState!);             // ← shadow state → real state
  delete e.tState;
}
Transition = null;                                      // ← transition over
runUpdates(() => {
  for (const d of disposed) cleanNode(d);              // ← deferred disposes
  for (const v of sources) {
    v.value = v.tValue;                                // ← commit shadow value
    if ((v as Memo<any>).owned) {
      for (let i = 0, len = (v as Memo<any>).owned!.length; i < len; i++)
        cleanNode((v as Memo<any>).owned![i]);          // ← cleanup old children
    }
    if ((v as Memo<any>).tOwned) (v as Memo<any>).owned = (v as Memo<any>).tOwned!;  // ← swap to new children
    delete v.tValue;
    delete (v as Memo<any>).tOwned;
    (v as Memo<any>).tState = 0;
  }
  setTransPending(false);                              // ← UI exits pending state
}, false);
```

Это **commit phase**. Big atomic operation:
1. Move Transition.effects → Effects (для drain'а).
2. Move tState → state на каждом effect.
3. Transition = null (мы вышли).
4. nested runUpdates:
   - Dispose marked nodes.
   - Для каждого signal в sources:
     - commit value = tValue.
     - cleanup old owned children.
     - swap owned = tOwned.
     - delete shadow fields.
   - setTransPending(false) → UI uses new state.

**bail out** (S:1590-1596) — есть pending promises:
```ts
Transition.running = false;
Transition.effects.push.apply(Transition.effects, Effects!);
Effects = null;
setTransPending(true);
return;
```

- Transition.running = false (we're sleeping).
- Move Effects → Transition.effects (для later use).
- Effects = null.
- setTransPending(true) → UI показывает что pending.
- Return — completeUpdates exits without dropping Transition.

Когда promise resolved (через Suspense decrement) → возможно re-trigger completeUpdates с empty promises → finish branch.

---

## 11.9. `useTransition` (S:1120-1122)

```ts
export function useTransition(): Transition {
  return [transPending, startTransition];
}
```

2 строки.

`transPending` это глобальный signal (S:1105):
```ts
const [transPending, setTransPending] = createSignal(false);
```

setTransPending вызывается из completeUpdates (false при commit, true при bail). transPending() — accessor, читай в UI чтобы reactively know "is transition active".

Returns tuple `[pending, start]`. Used by user:
```ts
const [pending, start] = useTransition();
start(() => setHeavyFilter(value));
// ↑ writes to setHeavyFilter будут в shadow mode
// pending() returns true пока transition running

```

---

## 11.10. Suspense integration

Solid's `Suspense` компонент (не в этом файле — в `packages/solid/web/`, etc) использует созданный через `getSuspenseContext` (S:1262-1264) контекст:

```ts
export function getSuspenseContext() {
  return SuspenseContext || (SuspenseContext = createContext<SuspenseContextType | undefined>());
}
```

SuspenseContextType:
```ts
export type SuspenseContextType = {
  increment?: () => void;
  decrement?: () => void;
  inFallback?: () => boolean;
  effects?: Computation<any>[];
  resolved?: boolean;
};
```

- `increment/decrement` — counter pending promises (увеличивается при resource read, уменьшается при resolve).
- `inFallback` — boolean accessor "сейчас ли мы в fallback mode".
- `effects` — deferred effects, отложенные пока fallback показывается.
- `resolved` — флаг "transition Suspense uses".

**Как resource integrates** (мы видели в Части 9):
```ts
// In createResource read():
if (Listener && !Listener.user && c) {
  createComputed(() => {
    track();
    if (pr) {
      if (c.resolved && Transition && loadedUnderTransition) Transition.promises.add(pr);
      else if (!contexts.has(c)) {
        c.increment!();
        contexts.add(c);
      }
    }
  });
}
```

При reading loading resource → increment Suspense counter + add to `contexts` Set.

**В completeLoad**:
```ts
for (const c of contexts.keys()) c.decrement!();
contexts.clear();
```

При resolve → decrement counter (Suspense считает: counter 0 → exit fallback).

**`runTop` Suspense bailout** (S:1508):
```ts
if (node.suspense && untrack(node.suspense.inFallback!)) return node.suspense.effects!.push(node);
```

Если computation's Suspense в fallback mode → не run computation сейчас. Отложить в `suspense.effects`. Когда Suspense exits fallback → resumeEffects (S:1124-1127):

```ts
export function resumeEffects(e: Computation<any>[]) {
  Effects!.push.apply(Effects, e);
  e.length = 0;
}
```

Move suspended effects → current Effects queue для drain'а.

---

## 11.11. Полный сценарий: startTransition с heavy memo

```ts
const [filter, setFilter] = createSignal("");
const filtered = createMemo(() => {
  const items = bigList();
  return items.filter(i => i.name.includes(filter()));  // ← heavy
});

const [pending, start] = useTransition();

// User types:
start(() => setFilter("apple"));
```

### Step 1: useTransition init

`startTransition` and `transPending` module-level. transPending() = false.

### Step 2: User triggers start()

`startTransition(fn)`:
- Transition null + running false → not re-entry.
- Snapshot l=Listener=null, o=Owner=whatever.
- Promise.resolve().then(() => { ... }):
  - Microtask later:
  - Listener = l, Owner = o.
  - `if (Scheduler || SuspenseContext)` — let's say SuspenseContext truthy (Solid initializes it lazily via getSuspenseContext).
  - Create Transition = `{sources: new Set(), effects: [], promises: new Set(), disposed: new Set(), queue: new Set(), running: true}`.
  - done = new Promise; resolve callback stored.
  - running = true.
  - runUpdates(fn, false):
    - Updates = [], Effects = [], ExecCount++.
    - fn():
      - setFilter("apple"):
        - writeSignal(filterState, "apple"):
          - **Transition exists** → `filterState.tValue = "apple"`, sources.add(filterState). value stays "".
          - filterState.observers = [filtered]. runUpdates inner:
            - loop o = filtered:
              - `runningTransition ? !o.tState : !o.state`. tState was undefined (CLEAN equivalent). `!undefined === true`. → enter.
              - o.pure === true → push Updates.
              - filtered is Memo with observers? Probably has downstream effects → push there too.
              - markDownstream(filtered) — propagates PENDING to downstream.
            - filtered.tState = STALE (not state!).
    - completeUpdates:
      - Updates = [filtered, ...downstream].
      - runQueue(Updates):
        - runTop(filtered):
          - state checks via tState (running) → STALE → updateComputation:
            - cleanNode(filtered): sources detach (clean tValue subscription).
            - runComputation:
              - Listener = Owner = filtered.
              - fn(): bigList() → reads non-transitioned signal → returns same array. filter() → through readSignal → `runningTransition && sources.has(filterState)` → returns **tValue = "apple"**. → filter "apple".
              - Restore.
              - Publish: writeSignal(filtered, newArray, true):
                - Transition running → `node.tValue = newArray`, sources.add.
                - filtered.observers loop... mark downstream pending/stale.
        - Continue downstream...
      - All Updates done.
      - **Transition branch in completeUpdates**:
        - `if (!Transition.promises.size && !Transition.queue.size)` → likely true (no resources used here).
        - **Finish transition**:
          - Move Transition.effects → Effects. (Transition.effects empty here? Probably yes.)
          - For each effect: state = tState; delete tState.
          - Transition = null.
          - nested runUpdates:
            - For each source in sources (filterState, filtered):
              - value = tValue → filterState.value = "apple", filtered.value = newArray.
              - cleanup old owned, swap owned = tOwned (probably no tOwned).
              - delete tValue, tOwned. tState = 0.
            - setTransPending(false) — UI sees pending=false.
          - res = Transition.resolve → call res() → transition Promise resolves.

### Result

After transition commit:
- filterState.value = "apple".
- filtered.value = filtered new array.
- Все downstream effects re-run в normal mode.
- transPending() = false.

**Что было выиграно**: heavy filter computation произошла **в microtask после кончика этой volkov'ой**, не в main thread'е call'а start(). Если бы было ещё больше — ещё бы deferred (через Scheduler если enabled).

**Но это уже не concurrent rendering** в React'овском смысле. Solid's transition — это batching + Suspense waiting. Не time-slicing.

---

## 11.12. Сравнение с Flint

| Feature | Solid | Flint |
|---|---|---|
| `startTransition(fn)` | да | **нет** |
| `useTransition()` | да | **нет** |
| Shadow graph (tValue/tState/tOwned) | да | **нет** |
| `Transition.promises` Set | да | — |
| `Transition.disposed` Set | да | — |
| Suspense | да | — |
| `getSuspenseContext()` | да | — |
| `resumeEffects` | да | — |
| Time-slicing через Scheduler | да | — |

**Полностью отсутствует в Flint.** Чтобы добавить — это:
- 5-7 новых полей на каждой структуре (tValue/tState/tOwned).
- TransitionState global.
- Ветка `if (Transition?.running)` в каждой горячей функции (readSignal, writeSignal, runComputation, completeUpdates, cleanNode, createComputation).
- Suspense component + machinery.
- ~500-800 LOC added к нашему signal-v2.ts.

**Цена** — увеличение complexity и runtime overhead **во всех reactive операциях** (даже без transition'ов проверки `if (Transition?.running)` присутствуют).

**Польза** — позиционирование "concurrent rendering ready", interop с future patterns.

---

## Что нужно запомнить из Части 11

1. **Transition = shadow graph**. Каждое поле имеет shadow-версию (tValue/tState/tOwned). Writes идут в shadow, real graph не трогается до commit.

2. **`startTransition` defers через microtask** (Promise.resolve().then(...)). Это позволяет существующим sync writes отработать первыми.

3. **Pay-per-use init**: Transition state создаётся ТОЛЬКО если есть Scheduler или SuspenseContext. Простые apps без Suspense — startTransition превращается в обычный batch.

4. **Каждая reactive функция имеет transition branch**. readSignal returns tValue, writeSignal writes tValue, createComputation pushes к tOwned, completeUpdates commits, cleanNode не disposes pure-узлы (через reset).

5. **`completeUpdates` finish branch** — atomic commit: move Transition.effects → Effects, state = tState, value = tValue, owned = tOwned, dispose marked.

6. **`completeUpdates` bail branch** — если pending promises есть, save Effects в Transition.effects, set pending=true, ждать.

7. **Suspense через counter**. createResource increments при read внутри Suspense, decrements при resolve. Suspense exit fallback когда counter = 0.

8. **Time-slicing через Scheduler** — раздаёт каждый runTop через scheduler. **Только в transition**. Не работает в normal mode.

9. **`tOwned` для shadow children** — pure-Computation'ы created inside transition попадают в tOwned, не owned. На commit — swap. На abort — discard.

10. **Это огромная поверхность** для adding в Flint (~5-7 новых полей в каждой структуре, branch в каждой hot функции, ~500-800 LOC). Польза — concurrent rendering. Цена — везде +overhead и +complexity.
