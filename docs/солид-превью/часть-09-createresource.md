# Часть 9. `createResource` — async data fetching

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

Это **#1 gap в Flint** — у нас нет аналога. `createResource` решает "как реактивно фетчить асинхронные данные, отслеживать состояние loading/error/ready, и интегрироваться с Suspense". Без него каждое реальное приложение лепит самодельные обёртки.

Файл реализации: S:548-761. ~210 строк, считая overloads. Внутренних состояний — много, но архитектура чёткая.

---

## 9.1. API и mental model

```ts
// Variant 1: без source
const [resource, { mutate, refetch }] = createResource(fetcher, options?);

// Variant 2: с reactive source
const [resource, { mutate, refetch }] = createResource(source, fetcher, options?);
```

- **`source`** — реактивная функция (`() => S | false | null | undefined`). Возвращает key для fetcher'а. Если **null/false/undefined** → fetcher не вызывается (как `enabled: false` в React Query).
- **`fetcher(sourceValue, info)`** — функция, возвращающая `T | Promise<T>`. Может быть sync (просто данные) или async.
- **`options`** — `{ initialValue, name, deferStream, ssrLoadFrom, storage, onHydrated }`.

Returns:
- **`resource`** — callable, читает текущее value. Также имеет props: `state`, `error`, `loading`, `latest`.
- **`mutate(value)`** — manual override без fetcher'а.
- **`refetch(info?)`** — re-run fetcher с тем же source (info попадёт в `refetching` второго аргумента fetcher'а).

Use case:
```ts
const [user] = createResource(() => userId(), async (id) => {
  return fetch(`/api/users/${id}`).then(r => r.json());
});

// In JSX:
<Show when={!user.loading} fallback={<Spinner />}>
  <div>{user().name}</div>
</Show>
```

При смене `userId()` → fetcher вызывается с новым id → state переходит "ready" → "refreshing" → "ready" (or "errored").

---

## 9.2. Архитектура: 5 signal'ов + 1 Set

```ts
const contexts = new Set<SuspenseContextType>(),
  [value, setValue] = (options.storage || createSignal)(options.initialValue),
  [error, setError] = createSignal<unknown>(undefined),
  [track, trigger] = createSignal(undefined, { equals: false }),
  [state, setState] = createSignal(resolved ? "ready" : "unresolved");
```

Пять реактивных primitives + non-reactive bookkeeping:

| Signal | Что хранит | Trigger |
|---|---|---|
| `value` | Данные (`T \| undefined`) | mutate / loadEnd на success |
| `error` | Error if errored | loadEnd на failure |
| `track` | `undefined` (всегда) | Manual `trigger()` для forced re-track при loading |
| `state` | `"unresolved" \| "pending" \| "ready" \| "refreshing" \| "errored"` | load/loadEnd |

`track` особенный — он с `equals: false` (S:631). Это значит каждый `trigger()` форсит re-notify даже если value не менялось. Используется чтобы forcefully invalidate readers когда стартует новый load.

`contexts: Set<SuspenseContextType>` — non-reactive Set активных Suspense scope'ов, которые ждут эту resource (для increment/decrement counter'а pending промисов).

---

## 9.3. Local state — promise tracking

```ts
let pr: Promise<T> | null = null,
  initP: Promise<T> | T | typeof NO_INIT = NO_INIT,
  id: string | null = null,
  loadedUnderTransition: boolean | null = false,
  scheduled = false,
  resolved = "initialValue" in options,
  dynamic =
    typeof source === "function" && createMemo(source as () => S | false | null | undefined);
```

- **`pr`** — текущий "in flight" promise. Используется для дедупа (если новый load приходит до завершения старого — старый отменяется через `pr === p` check в loadEnd).
- **`initP`** — initial promise/value из SSR-load или initialValue. NO_INIT sentinel когда нет initial data.
- **`id`** — SSR-hydration id для resume'а на client'е.
- **`loadedUnderTransition`** — флаг "загрузка стартовала внутри transition'а" (для Suspense interop).
- **`scheduled`** — антидебаунс. Если уже scheduled, refetch ignored.
- **`resolved`** — флаг "у нас есть initial data" (определяет state init: "ready" vs "unresolved").
- **`dynamic`** — мемоизированный source если он function. Через `createMemo` обёртка чтобы re-runs source реактивно триггерили load.

---

## 9.4. `loadEnd` и `completeLoad` (S:641-667)

Общая точка завершения для всех load-завершений (success/error/cancellation).

```ts
function loadEnd(p: Promise<T> | null, v: T | undefined, error?: any, key?: S) {
  if (pr === p) {                                  // ← дедуп: только если это наш текущий promise
    pr = null;
    key !== undefined && (resolved = true);
    if ((p === initP || v === initP) && options.onHydrated)
      queueMicrotask(() => options.onHydrated!(key, { value: v }));
    initP = NO_INIT;
    if (Transition && p && loadedUnderTransition) {
      Transition.promises.delete(p);
      loadedUnderTransition = false;
      runUpdates(() => {
        Transition!.running = true;
        completeLoad(v, error);
      }, false);
    } else completeLoad(v, error);
  }
  return v;
}
function completeLoad(v: T | undefined, err: any) {
  runUpdates(() => {
    if (err === undefined) setValue(() => v);
    setState(err !== undefined ? "errored" : resolved ? "ready" : "unresolved");
    setError(err);
    for (const c of contexts.keys()) c.decrement!();
    contexts.clear();
  }, false);
}
```

**`loadEnd`**:
1. **Дедуп через `pr === p`** — если за время promise'а уже стартовал новый load (pr изменился), мы игнорируем этот результат. Это predisposed-race-conditions safety.
2. `pr = null` — очищаем in-flight indicator.
3. `key !== undefined && (resolved = true)` — если key был передан (т.е. реальная загрузка, не nullсamtra), помечаем как resolved (теперь у нас всегда есть data).
4. **onHydrated callback** — для SSR. Если этот load из initial SSR-data — вызываем onHydrated через microtask.
5. **Transition handling** — если мы внутри transition + loadedUnderTransition → удаляем из transition.promises, помечаем not-loaded, делаем `completeLoad` через `runUpdates(..., false)` с running=true.
6. Иначе — straightforward `completeLoad`.

**`completeLoad`**:
- `runUpdates(_, false)` — batch'им все state updates.
- Если нет error → setValue(v).
- setState — "errored" / "ready" / "unresolved" based on err+resolved.
- setError(err).
- Decrement Suspense counter'ы — все waiting контексты получают "this promise resolved" сигнал.
- Clear contexts.

Важно: **value, state, error — все 3 setter'а вызываются внутри одного batch'а**. Это значит downstream subscribers получают **один** re-run, видят consistent snapshot.

---

## 9.5. `read()` — Suspense-aware accessor (S:669-687)

```ts
function read() {
  const c = SuspenseContext && useContext(SuspenseContext),
    v = value(),
    err = error();
  if (err !== undefined && !pr) throw err;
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
  return v;
}
```

Это **тело `resource()` accessor'а**. Что происходит:

1. **Получаем активный Suspense context** через useContext.
2. **Читаем value() и error()** — это subscribe на оба signal'а.
3. **Если есть error И нет in-flight promise'а — throw**. Resource в "errored" state без planned recovery → пусть caller увидит.
4. **Если внутри tracking-scope (Listener) + не user-effect + есть Suspense**:
   - Создаём `createComputed` — синхронный side-effect внутри Updates phase.
   - Внутри: `track()` (подписываемся на trigger). Если есть pending promise:
     - Если это transition load в resolved Suspense → push в Transition.promises.
     - Иначе → increment Suspense counter, добавить себя в contexts.

Это даёт Suspense две вещи:
- **Когда читается loading resource внутри Suspense → counter инкрементится** → Suspense знает "wait for this promise".
- **Когда promise resolved → completeLoad → decrement** → Suspense выводит counter в 0 → exits fallback.

5. **Return v** — последнее value.

`Listener && !Listener.user` — для интеграции только с pure / render-effects, не с user-effects (user-effects получают direct error throw, без Suspense intermediation).

---

## 9.6. `load(refetching)` — главный fetcher (S:688-735)

```ts
function load(refetching: R | boolean = true) {
  if (refetching !== false && scheduled) return;
  scheduled = false;
  const lookup = dynamic ? dynamic() : (source as S);
  loadedUnderTransition = Transition && Transition.running;
  if (lookup == null || lookup === false) {
    loadEnd(pr, untrack(value));
    return;
  }
  if (Transition && pr) Transition.promises.delete(pr);
  let error: unknown;
  const p =
    initP !== NO_INIT
      ? (initP as T | Promise<T>)
      : untrack(() => {
          try {
            return fetcher(lookup, {
              value: value(),
              refetching
            });
          } catch (fetcherError) {
            error = fetcherError;
          }
        });
  if (error !== undefined) {
    loadEnd(pr, undefined, castError(error), lookup);
    return;
  } else if (!isPromise(p)) {
    loadEnd(pr, p, undefined, lookup);
    return p;
  }
  pr = p;
  if ("v" in p) {
    if ((p as any).s === 1) loadEnd(pr, p.v as T, undefined, lookup);
    else loadEnd(pr, undefined, castError(p.v), lookup);
    return p;
  }
  scheduled = true;
  queueMicrotask(() => (scheduled = false));
  runUpdates(() => {
    setState(resolved ? "refreshing" : "pending");
    trigger();
  }, false);
  return p.then(
    v => loadEnd(p, v, undefined, lookup),
    e => loadEnd(p, undefined, castError(e), lookup)
  ) as Promise<T>;
}
```

Самая большая функция в createResource. Пошагово:

### Дебаунс (S:689-690)

```ts
if (refetching !== false && scheduled) return;
scheduled = false;
```

Если refetching truthy И `scheduled === true` (уже подписан refetch в текущем microtask'е) → skip. Это защищает от 100 refetch'ей за один tick.

### Получение lookup key (S:691)

```ts
const lookup = dynamic ? dynamic() : (source as S);
```

Если source была function → используем memoized `dynamic()`. Иначе — статичный source.

### Mark transition state (S:692)

```ts
loadedUnderTransition = Transition && Transition.running;
```

Запоминаем флаг "мы стартанули внутри transition". Используется в loadEnd для commit логики.

### Null/false key — skip fetch (S:693-696)

```ts
if (lookup == null || lookup === false) {
  loadEnd(pr, untrack(value));
  return;
}
```

Conditional fetching pattern. Если source возвращает null/false/undefined → не fetch'аем, просто complete с current value. Это enable/disable.

### Cancel pending transition promise (S:697)

```ts
if (Transition && pr) Transition.promises.delete(pr);
```

Старый promise больше не нужен — удаляем из transition queue.

### Вызов fetcher (S:699-711)

```ts
let error: unknown;
const p =
  initP !== NO_INIT
    ? (initP as T | Promise<T>)
    : untrack(() => {
        try {
          return fetcher(lookup, {
            value: value(),
            refetching
          });
        } catch (fetcherError) {
          error = fetcherError;
        }
      });
```

**Если есть initP** (SSR init) → используем его (можем быть Promise или T). Иначе — вызываем fetcher.

**`untrack`** вокруг fetcher — фетчер не должен subscribe ни на что. Иначе createResource превратится в auto-refetch monster.

Sync throw fetcher'а ловится через try/catch → error stored.

### Sync fail / sync success (S:712-718)

```ts
if (error !== undefined) {
  loadEnd(pr, undefined, castError(error), lookup);
  return;
}
else if (!isPromise(p)) {
  loadEnd(pr, p, undefined, lookup);
  return p;
}
```

Sync error → loadEnd с error.
Sync success (fetcher вернул T, не Promise) → loadEnd с value.

### Set in-flight (S:719)

```ts
pr = p;
```

Запоминаем promise. Это и есть тот pr, который loadEnd сравнит позже для дедупа.

### "v" in p — SSR pre-resolved promise (S:720-724)

```ts
if ("v" in p) {
  if ((p as any).s === 1) loadEnd(pr, p.v as T, undefined, lookup);
  else loadEnd(pr, undefined, castError(p.v), lookup);
  return p;
}
```

Hack для SSR. Если promise имеет custom `.v` и `.s` поля — это pre-resolved (для serialization). Sync extract value/error через них.

### Set "pending" state + schedule debounce (S:725-730)

```ts
scheduled = true;
queueMicrotask(() => (scheduled = false));
runUpdates(() => {
  setState(resolved ? "refreshing" : "pending");
  trigger();
}, false);
```

- Помечаем `scheduled = true`, сбрасываем через microtask.
- В batch'е: state → "refreshing" (если уже было ready) или "pending". `trigger()` — форсит re-read через equals:false signal'а.

### Attach .then (S:731-734)

```ts
return p.then(
  v => loadEnd(p, v, undefined, lookup),
  e => loadEnd(p, undefined, castError(e), lookup)
) as Promise<T>;
```

Resolve → loadEnd с value. Reject → loadEnd с castError'ом.

Передаём именно `p` в loadEnd (не `pr`!) — потому что pr мог измениться к моменту resolve'а если стартовал новый load. Это и есть точка дедупа.

---

## 9.7. Resource API properties через defineProperties (S:736-753)

```ts
Object.defineProperties(read, {
  state: { get: () => state() },
  error: { get: () => error() },
  loading: {
    get() {
      const s = state();
      return s === "pending" || s === "refreshing";
    }
  },
  latest: {
    get() {
      if (!resolved) return read();
      const err = error();
      if (err && !pr) throw err;
      return value();
    }
  }
});
```

`read` это уже function (S:669). Через `defineProperties` добавляем getters: state, error, loading, latest.

Это даёт API:
- `resource()` — value (Suspense-aware).
- `resource.state` — "unresolved" / "pending" / etc.
- `resource.error` — Error if errored.
- `resource.loading` — boolean.
- `resource.latest` — last successful value (не throws на error если есть resolved data).

`latest` особенный — он **не throws** во время loading/error если data once resolved. Это полезно для "show old data while loading new".

---

## 9.8. Initialization (S:754-756)

```ts
let owner = Owner;
if (dynamic) createComputed(() => ((owner = Owner), load(false)));
else load(false);
```

`owner = Owner` — snapshot для refetch'а через runWithOwner.

**Если dynamic** (source была function) — `createComputed` подписывается на dynamic(). Каждый раз когда source меняется → fn запускается → `owner = Owner` (refresh snapshot) + `load(false)` (re-fetch).

**Если static** — один раз load.

`createComputed` вместо `createEffect` потому что нужен **синхронный** trigger в Updates phase, не отложенный.

---

## 9.9. Return tuple (S:757-760)

```ts
return [
  read as Resource<T>,
  { refetch: info => runWithOwner(owner, () => load(info)), mutate: setValue }
];
```

- `read` cast'нут в Resource type.
- `refetch` — через runWithOwner (captured owner), чтобы любые createComputed'ы внутри load привязались к правильному scope'у.
- `mutate` — просто setValue (без fetcher).

---

## 9.10. Что Flint мог бы взять — упрощённая версия

Полный createResource имеет Suspense interop, SSR hydration, transition logic. Для базовой версии Flint нам нужно ~80-100 LOC:

```ts
type Resource<T> = {
  (): T | undefined;
  loading: boolean;
  error: unknown;
  state: 'unresolved' | 'pending' | 'ready' | 'refreshing' | 'errored';
  latest: T | undefined;
};

type ResourceActions<T> = {
  mutate: (v: T | undefined) => void;
  refetch: () => Promise<T> | void;
};

export function createResource<T, S>(
  sourceOrFetcher: (() => S | null | undefined | false) | ((k: true) => T | Promise<T>),
  fetcherOrOptions?: ((k: S, info: { value: T | undefined, refetching: boolean }) => T | Promise<T>) | { initialValue?: T },
  options?: { initialValue?: T }
): [Resource<T>, ResourceActions<T>] {
  let source: typeof sourceOrFetcher;
  let fetcher: any;
  let opts: any;
  
  if (typeof fetcherOrOptions === 'function') {
    source = sourceOrFetcher;
    fetcher = fetcherOrOptions;
    opts = options || {};
  } else {
    source = () => true as any;
    fetcher = sourceOrFetcher;
    opts = fetcherOrOptions || {};
  }
  
  let pr: Promise<T> | null = null;
  const resolved = 'initialValue' in opts;
  const value = signal<T | undefined>(opts.initialValue);
  const error = signal<unknown>(undefined);
  const state = signal<Resource<T>['state']>(resolved ? 'ready' : 'unresolved');
  
  const owner = getOwner();
  
  function load() {
    const key = typeof source === 'function' ? source() : source;
    if (key == null || key === false) return;
    
    let err: unknown;
    let p: T | Promise<T> | undefined;
    untrack(() => {
      try { p = fetcher(key, { value: untrack(() => value.value), refetching: pr !== null }); }
      catch (e) { err = e; }
    });
    
    if (err !== undefined) { state.value = 'errored'; error.value = err; return; }
    if (!(p instanceof Promise)) { value.value = p; state.value = 'ready'; return p; }
    
    pr = p;
    state.value = state.peek() === 'ready' ? 'refreshing' : 'pending';
    
    return p.then(
      v => { if (pr === p) { pr = null; batch(() => { value.value = v; state.value = 'ready'; error.value = undefined; }); } return v; },
      e => { if (pr === p) { pr = null; batch(() => { state.value = 'errored'; error.value = e; }); } throw e; }
    );
  }
  
  // Wire source → load
  if (typeof source === 'function' && source !== (() => true)) {
    renderEffect(() => { source(); load(); });
  } else {
    load();
  }
  
  const read = (() => {
    const e = error.value;
    if (e !== undefined && !pr) throw e;
    return value.value;
  }) as Resource<T>;
  
  Object.defineProperties(read, {
    state: { get: () => state.value },
    error: { get: () => error.value },
    loading: { get: () => { const s = state.value; return s === 'pending' || s === 'refreshing'; } },
    latest: { get: () => value.value },
  });
  
  return [read, {
    mutate: (v) => { value.value = v; state.value = v === undefined ? 'unresolved' : 'ready'; },
    refetch: () => runWithOwner(owner, load),
  }];
}
```

**Чего НЕ хватает в моей версии**:
- Suspense interop (нужен SuspenseContext).
- SSR hydration (нужен sharedConfig integration).
- Transition awareness.
- Debounce через `scheduled` (мы будем дёргать fetcher 100 раз если source меняется 100 раз).
- onHydrated callback.
- Custom storage (опция).

Но **базовая семантика** есть. Это ~80 LOC vs Solid'овских ~180. Достаточно для MVP.

---

## 9.11. Сравнение с Flint (текущим)

| Feature | Solid | Flint |
|---|---|---|
| Async data fetcher | createResource | **нет** |
| Suspense integration | да | — |
| SSR hydration | да | — |
| Transition awareness | да | — |
| Source-driven refetch | да (createComputed обёртка) | — |
| Race condition guard | да (pr === p check) | — |
| Sync return from fetcher | да | — |
| Loading/refreshing distinction | да | — |
| Mutate without fetcher | да | — |
| Refetch with info | да | — |
| Conditional fetch (null source) | да | — |
| onHydrated callback | да | — |
| Custom storage option | да | — |
| Latest accessor (no-throw) | да | — |

**У нас есть только `resource` примитив** (packages/core/src/resource.ts), который **гораздо проще** — это просто `signal({ data, loading, error })` без всей машинерии Solid'а.

---

## Что нужно запомнить из Части 9

1. **5 internal signals** (`value`, `error`, `track`, `state` + non-reactive bookkeeping). `track` с `equals:false` для forced re-notify.

2. **`pr`-based дедуп** в loadEnd. Если за время promise'а стартовал новый load (`pr !== p`) — результат игнорируется. Защита от race condition.

3. **Conditional fetching** через null/false source — fetcher не вызывается, просто complete с current value. enable/disable pattern.

4. **`untrack` вокруг fetcher** — критично. Без этого resource бесконечно reretch'илась бы.

5. **`createComputed` для source-driven refetch** — синхронная обёртка над source, триггерит load на каждое source-change.

6. **Suspense integration через Set<SuspenseContextType>**. При read внутри Suspense + есть pending promise → increment counter. При loadEnd → decrement + clear contexts.

7. **`completeLoad` через batch** (внутри runUpdates) — value/state/error setter'ы атомарные.

8. **`latest` getter — не throws** во время loading/error если есть resolved data. Полезно для "old data while loading new".

9. **`refetch` через runWithOwner** — captured owner на init'е. Это позволяет refetch из любого callback'а (например, click handler) без breaking ownership tree.

10. **SSR magic через "v" in p** — pre-resolved promise через custom поля. Hack для serialization данных с сервера.
