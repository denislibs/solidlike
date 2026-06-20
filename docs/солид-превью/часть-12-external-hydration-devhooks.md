# Часть 12. External sources, hydration, DevHooks, и оставшиеся утилиты (`createSelector`, `createDeferred`, `enableScheduling`)

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

Финальная часть. Покрывает оставшиеся фрагменты, которые не вписались в предыдущие 11 частей:

1. **External sources** — interop с другими реактивными системами (RxJS, MobX).
2. **SSR / hydration integration** — как Solid знает что он на сервере или восстанавливается из server-render'а.
3. **DevHooks** — крючки для DevTools.
4. **`createSelector`** — O(2) "1-of-N" pattern (мы уже взяли в Flint, но разберём оригинал).
5. **`createDeferred`** — requestIdleCallback-based throttled memo.
6. **`enableScheduling`** — активация time-slicing scheduler'а.
7. **`registerGraph`** + **`devComponent`** — DevTools graph machinery.
8. **Scheduler.ts** — кратко, как Solid'овский React-style scheduler устроен.

---

## 12.1. External sources — interop с другими реактивными системами

### `enableExternalSource` (S:1267-1290)

```ts
export function enableExternalSource(
  factory: ExternalSourceFactory,
  untrack: <V>(fn: () => V) => V = fn => fn()
) {
  if (ExternalSourceConfig) {
    const { factory: oldFactory, untrack: oldUntrack } = ExternalSourceConfig;
    ExternalSourceConfig = {
      factory: (fn, trigger) => {
        const oldSource = oldFactory(fn, trigger);
        const source = factory(x => oldSource.track(x), trigger);
        return {
          track: x => source.track(x),
          dispose() {
            source.dispose();
            oldSource.dispose();
          }
        };
      },
      untrack: fn => oldUntrack(() => untrack(fn))
    };
  } else {
    ExternalSourceConfig = { factory, untrack };
  }
}
```

**Что это**: hook для интеграции **внешней реактивной системы** (например, RxJS Observables, MobX Atoms) в Solid'овский tracking.

**Концепция**: внешняя система имеет свой механизм tracking (например, MobX через autorun). Когда Solid'овская Computation хочет интегрироваться — она оборачивает свою fn через `factory(fn, trigger)`, который возвращает ExternalSource:

```ts
interface ExternalSource {
  track: EffectFunction<any, any>;
  dispose: () => void;
}
```

- `track(prev)` — вызывается вместо `fn(prev)` внутри runComputation. Должен вызвать fn в external-tracking-scope.
- `dispose()` — cleanup при unmount.
- `trigger` — callback от Solid'а, который external система должна вызывать когда её source изменился (чтобы Solid знал re-run).

### Chaining

Если кто-то уже установил ExternalSourceConfig — `enableExternalSource` **chains** их (S:1271-1289). Новый factory оборачивает старый. Это позволяет несколько integration'ов одновременно (RxJS + MobX).

Cascade dispose: `dispose()` нового source ⊃ dispose() старого.

### Используется в createComputation (S:1475-1497)

Мы видели в Часть 3. Каждая Computation создаётся с обёрткой:

```ts
if (ExternalSourceConfig && c.fn) {
  const sourceFn = c.fn;
  const [track, trigger] = createSignal<void>(undefined, { equals: false });
  const ordinary = ExternalSourceConfig.factory(sourceFn, trigger);
  onCleanup(() => ordinary.dispose());
  // ... wraps c.fn:
  c.fn = x => {
    track();
    if (Transition && Transition.running) { ... }
    return ordinary.track(x);
  };
}
```

Создаётся служебный signal `track/trigger` (равенство false, чтобы always trigger). External source factory создаёт `ordinary`. `c.fn` заменяется обёрткой:
1. `track()` — подписываемся на наш служебный signal (чтобы trigger мог нас разбудить).
2. transition wrapping (если в transition).
3. `ordinary.track(x)` — фактически вызывает user fn в external-tracking scope.

### Use case

Если у тебя есть RxJS Observable и хочешь, чтобы Solid Computation реагировал на его emit'ы — пишешь factory:

```ts
enableExternalSource((fn, trigger) => {
  let subscription;
  return {
    track(x) {
      let result;
      // Run fn, capturing RxJS subscribes inside (mock here)
      result = fn(x);
      // If we want to re-run when any observable emits — subscribe
      // (real impl needs RxJS-specific subscribe-tracking)
      return result;
    },
    dispose() { subscription?.unsubscribe(); }
  };
});
```

Это **нишевый API**. Большинство приложений его не используют. Solid его сохраняет для interop с legacy/non-Solid реактивностью.

В Flint этого **нет** — gap, но низко-приоритетный.

---

## 12.2. SSR / hydration integration

Solid'овский core знает про SSR через **`sharedConfig`** объект (импортируется из `../render/hydration.js`, S:27).

Ссылки в core'е:

### В createResource (S:636-640)

```ts
if (sharedConfig.context) {
  id = sharedConfig.getNextContextId();
  if (options.ssrLoadFrom === "initial") initP = options.initialValue as T;
  else if (sharedConfig.load && sharedConfig.has!(id)) initP = sharedConfig.load(id);
}
```

При **hydration** (`sharedConfig.context` truthy — мы загружаемся из server-render'а):
- Получаем unique `id` от sharedConfig.
- Если `ssrLoadFrom === "initial"` → используем initialValue из опций.
- Иначе → пытаемся загрузить serialized data из sharedConfig.load (это data которая была serialized на сервере в HTML stream).

Это **resume pattern** — resource на client'е не делает new fetch, а берёт уже-загруженные данные.

### В runUserEffects (S:1635-1646)

```ts
if (sharedConfig.context) {
  if (sharedConfig.count) {
    sharedConfig.effects || (sharedConfig.effects = []);
    sharedConfig.effects.push(...queue.slice(0, userLength));
    return;
  }
  setHydrateContext();
}
if (sharedConfig.effects && (sharedConfig.done || !sharedConfig.count)) {
  queue = [...sharedConfig.effects, ...queue];
  userLength += sharedConfig.effects.length;
  delete sharedConfig.effects;
}
```

Во время hydration — user-effects **откладываются** в `sharedConfig.effects`. Когда hydration done (`sharedConfig.done` или `!sharedConfig.count`) — отложенные effects сливаются в текущий queue.

Это даёт **consistent SSR — first paint** без side-effects: эффекты не запускаются пока DOM не synchronized с server-state'ом.

### `setHydrateContext()` (S:1641)

Реset'ит hydration state на client side. После всех effects прогнаны — мы вышли из hydration mode.

### Цена в core

Каждая reactive операция теоретически проверяет `sharedConfig.context`. Но это **module-level state**, и JIT inline'ит его как `null` пока hydration не активна.

В Flint этого **нет**. Если бы добавляли SSR — нужно было бы:
1. Создать `sharedConfig` объект.
2. Интегрировать в createResource (когда мы его добавим).
3. Интегрировать в runUserEffects (или эквивалент во Flint).
4. Сделать `setHydrateContext` API.

---

## 12.3. DevHooks — крючки для DevTools

### Объявление (S:64-75)

```ts
export const DevHooks: {
  afterUpdate: (() => void) | null;
  afterCreateOwner: ((owner: Owner) => void) | null;
  afterCreateSignal: ((signal: SignalState<any>) => void) | null;
  afterRegisterGraph: ((sourceMapValue: SourceMapValue) => void) | null;
} = {
  afterUpdate: null,
  afterCreateOwner: null,
  afterCreateSignal: null,
  afterRegisterGraph: null
};
```

Четыре hooks. Все начинают как null. DevTools (через user — solid-devtools package или похожий) устанавливает их в свои callback'и.

### Вызовы

**`afterCreateOwner(owner)`** — при создании Owner. Используется в:
- `createRoot` (S:174): `if (IS_DEV) DevHooks.afterCreateOwner && DevHooks.afterCreateOwner(root);`.
- `createComputation` (S:1499): `if (IS_DEV) DevHooks.afterCreateOwner && DevHooks.afterCreateOwner(c);`.

DevTools используют это чтобы строить tree owner'ов в реальном времени.

**`afterCreateSignal(s)`** (`@deprecated`) — при создании signal. Используется в:
- `createSignal` (S:248).

Помечен deprecated в пользу `afterRegisterGraph`. Старое API для DevTools.

**`afterRegisterGraph(value)`** — при регистрации источника в graph. Используется в `registerGraph` (S:1156-1163) (см. ниже).

**`afterUpdate()`** — после каждой завершённой волны (completeUpdates без pending work). S:1601: `else if (IS_DEV) DevHooks.afterUpdate && DevHooks.afterUpdate();`.

DevTools использует чтобы refresh их UI после каждого batch'а.

### Zero overhead in prod

Все вызовы обёрнуты в `if (IS_DEV) ...`. В prod `IS_DEV === false` → весь код выпиливается tree-shaker'ом.

### `registerGraph` (S:1156-1163)

```ts
export function registerGraph(value: SourceMapValue): void {
  if (Owner) {
    if (Owner.sourceMap) Owner.sourceMap.push(value);
    else Owner.sourceMap = [value];
    value.graph = Owner;
  }
  if (DevHooks.afterRegisterGraph) DevHooks.afterRegisterGraph(value);
}
```

Добавляет `value` (SignalState или Memo) в `Owner.sourceMap` массив. Это даёт DevTools'ам **tree-структуру**: для каждого Owner — список signals/memos, созданных в его scope.

`value.graph = Owner` — back-pointer, для O(1) lookup parent'а.

Используется в `createSignal` (S:247) внутри `if (IS_DEV)` blockа.

При cleanNode (S:1718): `IS_DEV && delete node.sourceMap;` — освобождаем sourceMap при dispose.

### Cost

DevTools всё это **зависит от `IS_DEV`**. В prod — никаких sourceMap полей, никаких registerGraph вызовов. Zero cost.

В Flint у нас **полностью нет** DevHooks infrastructure. Это значит написать DevTools для Flint потребует:
1. Добавить `IS_DEV` constant (через build-time replace).
2. Добавить DevHooks object.
3. Вставить hooks в createSignal/createComputation/createRoot/completeUpdates.
4. Добавить optional `name`, `sourceMap` поля на Owner и SignalState.
5. Implement `registerGraph`-like API.

~50-80 LOC + minimal runtime impact. Желательно если хотим Solid-style DevTools.

### `devComponent` (S:1136-1154)

```ts
export function devComponent<P, V>(Comp: (props: P) => V, props: P): V {
  const c = createComputation(
    () =>
      untrack(() => {
        Object.assign(Comp, { [$DEVCOMP]: true });
        return Comp(props);
      }),
    undefined,
    true,
    0
  ) as DevComponent<P>;
  c.props = props;
  c.observers = null;
  c.observerSlots = null;
  c.name = Comp.name;
  c.component = Comp;
  updateComputation(c);
  return (c.tValue !== undefined ? c.tValue : c.value) as V;
}
```

Used by JSX compiler in dev mode для **wrapping компонентов в трекинг-Computation**.

Создаёт memo (pure=true, state=0 CLEAN), который вызывает `Comp(props)` через untrack. Additional поля:
- `props` — props объект для DevTools inspection.
- `name = Comp.name` — имя для display.
- `component = Comp` — back-ref на функцию.
- `[$DEVCOMP]: true` — marker на самой Comp.

В prod это **inlined** обычным вызовом `Comp(props)`. JSX compiler знает.

---

## 12.4. `createSelector` построчно (S:834-875)

```ts
export function createSelector<T, U = T>(
  source: Accessor<T>,
  fn: EqualityCheckerFunction<T, U> = equalFn as TODO,
  options?: BaseOptions
): (key: U) => boolean {
  const subs = new Map<U, Set<Computation<any>>>();
  const node = createComputation(
    (p: T | undefined) => {
      const v = source();
      for (const [key, val] of subs.entries())
        if (fn(key, v) !== fn(key, p!)) {
          for (const c of val.values()) {
            c.state = STALE;
            if (c.pure) Updates!.push(c);
            else Effects!.push(c);
          }
        }
      return v;
    },
    undefined,
    true,
    STALE,
    IS_DEV ? options : undefined
  ) as Memo<any>;
  updateComputation(node);
  return (key: U) => {
    const listener = Listener;
    if (listener) {
      let l: Set<Computation<any>> | undefined;
      if ((l = subs.get(key))) l.add(listener);
      else subs.set(key, (l = new Set([listener])));
      onCleanup(() => {
        l.delete(listener);
        !l.size && subs.delete(key);
      });
    }
    return fn(
      key,
      Transition && Transition.running && Transition.sources.has(node) ? node.tValue : node.value!
    );
  };
}
```

**Проблема которую решает**: 1000 элементов в `<For>`, у каждого `class={selectedId() === id ? "active" : ""}` → при изменении selectedId все 1000 effects пересчитываются. Это O(N).

**createSelector**: O(2). Только два effect'а пересчитываются — старый-selected и новый-selected.

### Как устроено

`subs` — Map: `key → Set<Computation>`. Все listeners для определённого key.

Главная computation (`node`) запускается при изменении source. Внутри:
- Получаем `v = source()` — текущее value.
- Для каждого `(key, val)` в subs:
  - Если `fn(key, prev) !== fn(key, v)` (membership changed) → mark all listeners в `val` как STALE и push в queue.

То есть: source changes → walk subs Map → для каждой group keys checks "was this key matching? is it now?" — если changed, notify listeners.

Только **changed groups** получают invalidation. Если 1000 items имеют unique ids и selectedId шёл 5→7, то только 2 groups (key=5 и key=7) меняли membership. 998 не трогаются.

### Returned predicate

```ts
return (key: U) => {
  const listener = Listener;
  if (listener) {
    // Subscribe listener to this key's group
    let l = subs.get(key);
    if (l) l.add(listener);
    else subs.set(key, (l = new Set([listener])));
    onCleanup(() => {
      l.delete(listener);
      !l.size && subs.delete(key);
    });
  }
  return fn(key, ...transition aware lookup of node.value);
};
```

При вызове `isSelected(id)`:
- Если есть Listener → добавляем его в `subs.get(key)`.
- onCleanup: удаляем себя из set'а; если set пуст — удаляем key из map.
- Return `fn(key, node.value)` — actual equality check.

Это **manual subscription** через subs map, в дополнение к обычной auto-subscription через readSignal.

### Сравнение с Flint

У нас createSelector тоже реализован (F:925-981). Очень похоже.

---

## 12.5. `createDeferred` построчно (S:782-806)

```ts
export function createDeferred<T>(source: Accessor<T>, options?: DeferredOptions<T>) {
  let t: Task,
    timeout = options ? options.timeoutMs : undefined;
  const node = createComputation(
    () => {
      if (!t || !t.fn)
        t = requestCallback(
          () => setDeferred(() => node.value as T),
          timeout !== undefined ? { timeout } : undefined
        );
      return source();
    },
    undefined,
    true
  ) as Memo<any>;
  const [deferred, setDeferred] = createSignal(
    Transition && Transition.running && Transition.sources.has(node) ? node.tValue : node.value,
    options
  );
  updateComputation(node);
  setDeferred(() =>
    Transition && Transition.running && Transition.sources.has(node) ? node.tValue : node.value
  );
  return deferred;
}
```

**Что делает**: создаёт "throttled" derived signal. Когда `source()` меняется — обновление deferred signal'а откладывается через `requestCallback` (idle scheduler), не происходит синхронно.

Use case: тяжёлый search filter. User типает быстро → каждая клавиша меняет `searchInput()` → но `deferredSearch()` (через createDeferred) обновляется только когда browser в idle.

### Implementation

`node` — memo, который при пересчёте:
- Если `!t || !t.fn` (нет pending task или она уже выполнена) → `requestCallback(() => setDeferred(...), { timeout })`.
- Возвращает `source()` — это и есть subscribe на source.

`deferred/setDeferred` — обычный signal. Setter вызывается через requestCallback с current node.value.

**Flow**:
1. User reads deferred() — subscribe на deferred signal.
2. source changes → node memo invalidate → node re-runs → `requestCallback(...)` schedules.
3. ... idle time ...
4. requestCallback fires → setDeferred(node.value) → deferred signal updates → subscribers re-run.

Это **decoupling rapid changes from heavy reactions**.

В Flint этого нет. Можно эмулировать через `effect + setTimeout`, но не так чисто.

---

## 12.6. `enableScheduling` (S:1062-1064)

```ts
export function enableScheduling(scheduler = requestCallback) {
  Scheduler = scheduler;
}
```

Простейшая функция. Устанавливает global Scheduler. По default — `requestCallback` (cooperative scheduler).

После этого:
- `scheduleQueue` (S:1609-1625) активируется в transitions.
- Каждый runTop раздаётся через Scheduler — даёт browser'у возможность yield'ить.

**Только в transitions**. Normal updates не используют scheduler.

В Flint этого нет.

---

## 12.7. `scheduler.ts` — кратко

177 строк. Solid'овский port React Scheduler'а.

**Что делает**: implements `requestCallback(fn, options?)` — cooperative scheduler.

Внутри:
- `taskQueue: Task[]` — отсортированная по `expirationTime`.
- `scheduleCallback` — abstracted scheduler primitive:
  - В browser с MessageChannel → MessageChannel-based (fast, не blocked by DOM events).
  - Иначе → setTimeout(fn, 0).
- `yieldInterval = 5` — деpending по умолчанию 5ms work между yield'ами.
- `maxYieldInterval = 300` — максимум 300ms можно работать без yield (для long-overdue tasks).
- `shouldYield()` — checks `navigator.scheduling.isInputPending` (если доступен) для **prioritization input handling**.

Алгоритм:
1. `requestCallback(fn, { timeout })` — добавляет Task в queue, sorted by expirationTime.
2. MessageChannel triggers worker.
3. Worker pops Tasks, runs их по одному.
4. Each task получает `didTimeout` flag — если true, должна быстро завершиться.
5. Если task возвращает function (continuation) → reschedule её.
6. Если `shouldYield()` returns true → break loop, post message to continue.

Это даёт **interruptible task execution**. Browser получает control между tasks → может handle input/render frames.

Используется только если `enableScheduling()` вызван И идёт transition. Все другие places (normal updates, effects) — синхронные.

В Flint Scheduler-машинерии нет.

---

## 12.8. Сводный обзор: что было разобрано в 12 частях

| Часть | Тема | Строк в .md |
|---|---|---|
| 1 | Сетап, типы, модульное состояние | 340 |
| 2 | readSignal / writeSignal | 636 |
| 3 | createComputation / runComputation / updateComputation / runTop | 842 |
| 4 | runUpdates / completeUpdates / runQueue / runUserEffects | 625 |
| 5 | lookUpstream / markDownstream — push-mark / pull-validate | 540 |
| 6 | cleanNode / onCleanup / catchError / handleError | 822 |
| 7 | createRoot / untrack / batch / runWithOwner | 749 |
| 8 | createMemo / createEffect / createRenderEffect / createComputed / createReaction | 714 |
| 9 | createResource | 601 |
| 10 | createContext / useContext / children / on / onMount | 390 |
| 11 | Transition / Suspense — concurrent rendering | 592 |
| 12 | External sources / hydration / DevHooks / utilities | (текущая) |
| **Total** | **~7000+ строк разбора** | |

**Файл Solid'а**: 1829 строк. **Разбор**: 7000+ строк. Compression ratio: ~1:4 — каждая строка кода требует ~4 строк объяснения для понимания "что", "как" и "почему".

---

## 12.9. Финальные выводы — что взять в Flint

Из всего что разобрали:

### High-priority (короткие, big value)

1. **`createResource`** (~100 LOC simplified) — async data, #1 gap.
2. **`createReaction`** (~30 LOC) — explicit single-shot tracking. Для интеграций.
3. **`on(deps, fn, opts)`** (~30 LOC) — explicit dep tracking helper. Часто требуется.
4. **`onMount`** через createEffect+untrack pattern — у нас уже есть.
5. **`createContext`/`useContext`** (~50 LOC) — JSX-friendly context API. Параллельно DI.

### Medium-priority (полезные, средняя цена)

6. **DevHooks infrastructure** (~80 LOC) — для собственных DevTools.
7. **`createDeferred`** (~30 LOC) — throttled signal через idle scheduler. Удобно для search/filter.
8. **`IS_DEV`** constant (~build-time replace setup) — zero-cost dev warnings.
9. **`createRoot` warning** для Owner === null — простой добавок, не позволит leak'ам пройти незамеченным.

### Low-priority (большие, нишевые)

10. **`createComputed`** — почти то же что наш renderEffect. Не нужен.
11. **External sources** (`enableExternalSource`) — для RxJS interop. Нишево.
12. **SSR / hydration integration** — нужно если будем делать SSR (большой проект).
13. **`enableScheduling`** + Scheduler — для time-slicing. Только если делать transitions.

### Не брать

14. **Transitions / Suspense** — огромная поверхность, добавит 500+ LOC и overhead везде. Только если позиционироваться как "concurrent rendering ready".
15. **`onError`** — deprecated, плохой паттерн.
16. **`runUserEffects` 2-pass split** — у нас уже разделение через bipartite queues. Достаточно.
17. **Все DevTools-specific поля** (name, sourceMap, internal) — если не делать DevTools.

---

## Что нужно запомнить из Части 12

1. **External sources** — interop hook для других reactive систем. enableExternalSource оборачивает каждый Computation. Chains если несколько integrations.

2. **SSR integration через `sharedConfig`** — core знает о hydration. createResource use'ет для resume serialized data. runUserEffects откладывает effects пока hydration не done.

3. **DevHooks — 4 коллбэка + IS_DEV gate**. Zero cost в prod (tree-shaken). В dev — DevTools building owner-tree, signal-graph, update timeline.

4. **`registerGraph`** добавляет SignalState/Memo в `Owner.sourceMap` (только dev). Это даёт DevTools'ам tree view.

5. **`devComponent`** — JSX-compiled wrapper в dev, дополнительные поля (props/name/component). В prod inlined.

6. **`createSelector`** — O(2) instead of O(N) для "1-of-N selected". Использует Map<key, Set<listener>> для targeted invalidation.

7. **`createDeferred`** — throttled derived через requestCallback. Decouples rapid input from heavy reactions.

8. **`enableScheduling`** — устанавливает global Scheduler. Активирует scheduleQueue branch в completeUpdates (только в transitions).

9. **Scheduler.ts** — port React Scheduler. MessageChannel-based, cooperative yield через `shouldYield()` каждые 5ms. Используется только в `scheduleQueue` в transitions.

10. **Из всех 1829 строк Solid'а**: ~50% — core reactive (Parts 1-7), ~25% — public API (Part 8), ~25% — Suspense/Transition/SSR/DevTools (Parts 9-12). Flint покрыл первые 50%. Остальное — выбираем что брать.

---

## Что осталось НЕ разобрано в Solid'е

Чтобы быть честным — мы пропустили:

- **Type definitions для overloads** — все эти `function createSignal<T>(): ...; function createSignal<T>(value: T, options?: ...): ...; function createSignal<T>(...)` варианты. Это для TypeScript'а, не runtime.
- **Imports/exports types** — JSX, FlowComponent, etc — внешние типы.
- **`equalFn`** — это просто `=== check`.
- **`mutateContext`** в onError (deprecated) — слегка прошлись в Часть 6.
- **`resumeEffects`** — упомянули в Part 11.
- **Scheduler.ts internals** — упомянули кратко в Part 12.7.

Всё остальное разобрано построчно с примерами и сравнениями с Flint.

---

**Конец разбора Solid'а. 12 частей, ~7500 строк документации.** Если будут вопросы по любой части — указывай номер и тему.
