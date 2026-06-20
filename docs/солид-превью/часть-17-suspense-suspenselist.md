# Часть 17. `Suspense.ts` — `Suspense` + `SuspenseList`

Файл: `solid/src/render/Suspense.ts` (212 строк).

В Часть 11 мы рассмотрели transition machinery, в Часть 9 — как `createResource` интегрируется с Suspense. Теперь — **сами компоненты `<Suspense>` и `<SuspenseList>`**.

Это **верхушка айсберга** Suspense'а — компонент-обёртка над всей heavy machinery transition'ов, resources и SuspenseContext'а.

---

## 17.1. Mental model — что делает Suspense

```tsx
<Suspense fallback={<Spinner />}>
  <AsyncComp />     {/* uses createResource inside */}
</Suspense>
```

**Поведение**:
1. AsyncComp начинает рендериться.
2. Если внутри читаются loading resources → они increment counter в SuspenseContext.
3. Suspense видит counter > 0 → switches to fallback.
4. Resource resolves → decrement counter → counter = 0 → Suspense switches back to children.

Это даёт **declarative loading UI**. Нигде нет явного `if (loading) return <Spinner />` — Suspense автоматически detects loading state поднимаясь по context.

---

## 17.2. `Suspense` структура (S:123-212)

```ts
export function Suspense(props: { fallback?: JSX.Element; children: JSX.Element }) {
  let counter = 0,
    show: Accessor<SuspenseListRegisteredState>,
    ctx: HydrationContext | undefined,
    p: Promise<any> | any,
    flicker: Accessor<void> | undefined,
    error: any;
  const [inFallback, setFallback] = createSignal<boolean>(false),
    SuspenseContext = getSuspenseContext(),
    store = {
      increment: () => { if (++counter === 1) setFallback(true); },
      decrement: () => { if (--counter === 0) setFallback(false); },
      inFallback,
      effects: [],
      resolved: false
    },
    owner = getOwner();
  // ... hydration setup ...
  // ... SuspenseList integration ...
  // ... render via SuspenseContext.Provider ...
}
```

### Closure state (S:124-129)

- **`counter`** — count of active pending resources.
- **`show`** — accessor от SuspenseListContext (если внутри SuspenseList).
- **`ctx`** — hydration context snapshot.
- **`p`** — server-loaded suspended promise (для hydration resume).
- **`flicker`** — signal для re-trigger render после hydration suspended-state resolved.
- **`error`** — accumulated error из p's reject.

### Store object (S:131-142)

```ts
const store = {
  increment: () => { if (++counter === 1) setFallback(true); },
  decrement: () => { if (--counter === 0) setFallback(false); },
  inFallback,
  effects: [],
  resolved: false
};
```

Это **SuspenseContext value**. Что передаётся в Provider.

- **`increment()`** — called by createResource когда reads loading resource в этом scope. **Только при первом increment** flag setFallback(true) — потом просто counter++.
- **`decrement()`** — counter--. **Когда counter = 0** → setFallback(false). Suspense exits fallback.
- **`inFallback`** — Accessor, читаемый от resources (для conditional behavior).
- **`effects`** — array отложенных computation'ов (через `runTop` suspense bailout в S:1508).
- **`resolved`** — flag "ever shown content". Used для refresh state.

### Hydration setup (S:144-168)

```ts
if (sharedConfig.context && sharedConfig.load) {
  const key = sharedConfig.getContextId();
  let ref = sharedConfig.load(key);
  if (ref) {
    if (typeof ref !== "object" || ref.s !== 1) p = ref;
    else sharedConfig.gather!(key);
  }
  if (p && p !== "$$f") {
    const [s, set] = createSignal(undefined, { equals: false });
    flicker = s;
    p.then(
      () => {
        if (sharedConfig.done) return set();
        sharedConfig.gather!(key);
        setHydrateContext(ctx);
        set();
        setHydrateContext();
      },
      (err: any) => {
        error = err;
        set();
      }
    );
  }
}
```

Сложный SSR hydration path. Что делает:

1. **Lookup serialized state by key** через `sharedConfig.load(getContextId())`. На server side гипотетически Suspense сохранил own state по этому ключу.

2. **Парсинг ref**:
   - Если non-object или `ref.s !== 1` (suspended state code) → `p = ref` (это pending promise).
   - Если `ref.s === 1` (resolved state) → `sharedConfig.gather!(key)` — schedule deserialization.

3. **Setup flicker signal** для pending state:
   - `[s, set] = createSignal(undefined, { equals: false })` — equals: false → always trigger.
   - `flicker = s` — signal accessor.
   - On promise resolve: restore hydration ctx, call set() to trigger re-render. Then exit hydration ctx.
   - On reject: set error + trigger set().

`"$$f"` — special marker "frozen state" (server already started showing fallback, client should keep showing it).

### SuspenseList integration (S:170-174)

```ts
const listContext = useContext(SuspenseListContext);
if (listContext) show = listContext.register(store.inFallback);
let dispose: undefined | (() => void);
onCleanup(() => dispose && dispose());
```

Если мы внутри SuspenseList — register этого Suspense'а. Get accessor showing whether SuspenseList wants us to show content or fallback.

### Provider rendering (S:176-211)

```ts
return createComponent(SuspenseContext.Provider, {
  value: store,
  get children() {
    return createMemo(() => {
      if (error) throw error;
      ctx = sharedConfig.context!;
      if (flicker) {
        flicker();
        return (flicker = undefined);
      }
      if (ctx && p === "$$f") setHydrateContext();
      const rendered = createMemo(() => props.children);
      return createMemo((prev: JSX.Element) => {
        const inFallback = store.inFallback(),
          { showContent = true, showFallback = true } = show ? show() : {};
        if ((!inFallback || (p && p !== "$$f")) && showContent) {
          store.resolved = true;
          dispose && dispose();
          dispose = ctx = p = undefined;
          resumeEffects(store.effects);
          return rendered();
        }
        if (!showFallback) return;
        if (dispose) return prev;
        return createRoot(disposer => {
          dispose = disposer;
          if (ctx) {
            setHydrateContext({ id: ctx.id + "F", count: 0 });
            ctx = undefined;
          }
          return props.fallback;
        }, owner!);
      });
    }) as unknown as JSX.Element;
  }
});
```

**Render через `createComponent(Provider, ...)`** — wrapping children в SuspenseContext.Provider.

**`get children()`** — getter для props.children. Lazy evaluation — Provider's component вызовет `props.children` при mounting.

**Triple-nested memo**:

1. **Outer memo** (S:179) — main wrapper, throws errors, handles flicker.
2. **`rendered = createMemo(() => props.children)`** — memoize child JSX. Important: каждый раз когда мы exiting fallback и returning to content — мы read `rendered()`, который reuse'ит already-evaluated children.
3. **Inner memo** (S:188) — actual switch between content и fallback.

### Inner memo body (S:188-208)

```ts
return createMemo((prev: JSX.Element) => {
  const inFallback = store.inFallback(),
    { showContent = true, showFallback = true } = show ? show() : {};
  if ((!inFallback || (p && p !== "$$f")) && showContent) {
    store.resolved = true;
    dispose && dispose();
    dispose = ctx = p = undefined;
    resumeEffects(store.effects);
    return rendered();
  }
  if (!showFallback) return;
  if (dispose) return prev;
  return createRoot(disposer => {
    dispose = disposer;
    if (ctx) {
      setHydrateContext({ id: ctx.id + "F", count: 0 });
      ctx = undefined;
    }
    return props.fallback;
  }, owner!);
});
```

Логика:

**Show content** (S:191-197): если `!inFallback` (counter = 0) ИЛИ есть hydration promise (`p`) + не frozen, И SuspenseList не блокирует content:
- Mark resolved = true.
- **Dispose fallback** if currently shown.
- **`resumeEffects(store.effects)`** — деferred effects (через runTop suspense bailout) сливаются в текущую очередь.
- **Return `rendered()`** — actual children memo.

**Don't show** (S:198): если SuspenseList сказал don't show fallback either → return undefined (nothing).

**Already showing fallback** (S:199): если `dispose` set → fallback уже rendered, return `prev` (memo's previous return) — keep status quo.

**First time showing fallback** (S:200-207):
- `createRoot(disposer => ...)` — separate scope для fallback. Дает own dispose.
- Hydration: `setHydrateContext({ id: ctx.id + "F", count: 0 })` — descend в "fallback" sub-scope (id с "F" suffix). Server и client shadow context.
- Return `props.fallback` — fallback JSX.

**Critical detail**: `createRoot(disposer, owner!)` — second arg `owner` это **detachedOwner** parameter (Часть 7, S:150). Это значит fallback's root attached to **original Suspense owner**, не to current render scope. Защита от cleanup issues когда suspense внутри других reactive scopes.

---

## 17.3. `SuspenseListContext` (S:17-28)

```ts
type SuspenseListContextType = {
  register: (inFallback: Accessor<boolean>) => Accessor<SuspenseListRegisteredState>;
};

type SuspenseListRegisteredState = { showContent: boolean; showFallback: boolean };
interface SuspenseListState extends Array<SuspenseListRegisteredState> {
  inFallback: boolean;
}

const suspenseListEquals = (a: SuspenseListRegisteredState, b: SuspenseListRegisteredState) =>
  a.showContent === b.showContent && a.showFallback === b.showFallback;
const SuspenseListContext = createContext<SuspenseListContextType>();
```

Context, который SuspenseList создаёт и Suspense'ы внутри потребляют.

- **`register(inFallback)`** — Suspense calls это с своим `inFallback` accessor. Возвращает Accessor giving `{ showContent, showFallback }` — control inherited from list.
- **`SuspenseListRegisteredState`** — what list tells each child. `showContent: false` — hide content (показать fallback). `showFallback: false` — hide fallback (показать ничего).

`suspenseListEquals` — comparator для **deduplication updates**: list state changes часто, не каждое изменение требует rerender for каждого child.

---

## 17.4. `SuspenseList` (S:35-110)

```ts
export function SuspenseList(props: {
  children: JSX.Element;
  revealOrder: "forwards" | "backwards" | "together";
  tail?: "collapsed" | "hidden";
}) {
  let [wrapper, setWrapper] = createSignal(() => ({ inFallback: false })),
    show: Accessor<{ showContent: boolean; showFallback: boolean }>;

  const listContext = useContext(SuspenseListContext);
  const [registry, setRegistry] = createSignal<Accessor<boolean>[]>([]);
  if (listContext) {
    show = listContext.register(createMemo(() => wrapper()().inFallback));
  }
  const resolved = createMemo<SuspenseListState>(
    (prev: Partial<SuspenseListState>) => { /* compute new state */ },
    { inFallback: false } as unknown as SuspenseListState
  );
  setWrapper(() => resolved);

  return createComponent(SuspenseListContext.Provider, {
    value: {
      register: (inFallback: Accessor<boolean>) => {
        let index: number;
        setRegistry(registry => {
          index = registry.length;
          return [...registry, inFallback];
        });
        return createMemo(() => resolved()[index], undefined, {
          equals: suspenseListEquals
        });
      }
    },
    get children() {
      return props.children;
    }
  });
}
```

### Idea

`<SuspenseList revealOrder="forwards">` — multiple `<Suspense>` inside. Control reveal order:
- **"forwards"** — заявить первый ready, потом next, и так далее. Если #1 not ready, #2 и #3 wait даже если ready.
- **"backwards"** — наоборот, последний first.
- **"together"** — все сразу когда все ready.

`tail` option: "collapsed" — show last loading's fallback as placeholder. "hidden" — show nothing.

### Implementation

`wrapper` signal — current state object. Initially `() => ({ inFallback: false })`.
`registry` signal — array of Suspense `inFallback` accessors.

If **nested** в outer SuspenseList → register self.

`resolved` memo — compute current `SuspenseListState[]` (per-child decisions) based on registry + revealOrder + tail. Большая computation, см. (S:50-87) для full logic.

**Provider** value gives child Suspenses `register` callback. Each Suspense на registration:
- Push its inFallback accessor.
- Return memo giving resolved[index] — its row in list state.

### Algorithm для "together" (S:57-65)

```ts
if (reveal === "together") {
  const all = reg.every(inFallback => !inFallback());
  const res: SuspenseListState = reg.map(() => ({
    showContent: all && showContent,
    showFallback
  })) as SuspenseListState;
  res.inFallback = !all;
  return res;
}
```

Check `every` Suspense not-in-fallback. If all ready → all show content. Else → none shows content.

### Algorithm для "forwards"/"backwards" (S:67-86)

```ts
let stop = false;
let inFallback = prev.inFallback as boolean;
const res: SuspenseListState = [] as any;
for (let i = 0, len = reg.length; i < len; i++) {
  const n = reverse ? len - i - 1 : i,
    s = reg[n]();
  if (!stop && !s) {
    res[n] = { showContent, showFallback };
  } else {
    const next = !stop;
    if (next) inFallback = true;
    res[n] = {
      showContent: next,
      showFallback: !tail || (next && tail === "collapsed") ? showFallback : false
    };
    stop = true;
  }
}
if (!stop) inFallback = false;
res.inFallback = inFallback;
return res;
```

Walk children (reversed if backwards). Maintain `stop` flag:
- Before first not-ready → showContent: true.
- At first not-ready → showContent: false, showFallback: maybe (per tail logic).
- After → showContent: false, showFallback: false (if tail !== "collapsed").

`inFallback` flag for outer SuspenseList (nested case).

---

## 17.5. Полный сценарий

```tsx
<SuspenseList revealOrder="forwards" tail="collapsed">
  <Suspense fallback={<Spinner />}><UserList /></Suspense>
  <Suspense fallback={<Spinner />}><PostList /></Suspense>
  <Suspense fallback={<Spinner />}><Comments /></Suspense>
</SuspenseList>
```

Все три Suspense'а internally имеют createResource. Suppose:
- UserList loads 100ms.
- PostList loads 50ms.
- Comments loads 200ms.

**Without SuspenseList** — appears: PostList (50ms), UserList (100ms), Comments (200ms). Possibly jarring UI shifts.

**With SuspenseList forwards**:
- t=0: all 3 fallbacks shown.
- t=50ms: PostList ready but **blocked** (UserList not yet). All still fallbacks.
- t=100ms: UserList ready → show UserList content. PostList also ready → show. Comments still fallback (with "collapsed" — just spinner).
- t=200ms: Comments ready → show.

Stable left-to-right reveal. Better UX.

---

## 17.6. Сравнение с Flint

Flint **не имеет** Suspense и SuspenseList. Это **полностью пропущено** — связано с тем что у нас нет:
- `createResource` (нет async data primitive).
- Transition machinery (нет concurrent rendering).
- `getSuspenseContext` (нет SuspenseContext).
- `resumeEffects` (нет deferred effect resumption).

**Чтобы добавить Suspense в Flint** — необходимо сначала:
1. Создать `createResource` (Часть 9 — ~100 LOC simplified).
2. Создать SuspenseContext infrastructure (~30 LOC).
3. Создать Suspense component (~80 LOC).
4. Интеграция в `flushAsyncEffects` (или эквивалент `runTop`) — bailout если suspense.inFallback.

Полный package — **~300-400 LOC** в @flint/core.

SuspenseList — optional, ещё +100 LOC.

**Cost vs benefit**: high cost, but unique value-proposition в "Vue/React do this — мы тоже". Без него declarative async UI не возможен.

---

## Что нужно запомнить из Части 17

1. **`Suspense` — обёртка над SuspenseContext.Provider**. Provider value = store с increment/decrement counter API.

2. **createResource calls `store.increment()`** при reading inside Suspense + loading. `store.decrement()` при resolve.

3. **`counter === 1` тригер**: первый increment switches setFallback(true). `counter === 0` switches back.

4. **Triple-nested memo** в Suspense render: outer (errors/flicker), middle (rendered children memo), inner (content/fallback switch).

5. **`rendered = createMemo(() => props.children)`** — memoize children, reuse при exit-fallback. Без этого children destroyed/recreated на каждый toggle.

6. **`createRoot(disposer, owner!)` для fallback** — second arg = detachedOwner. Fallback attached к Suspense's owner, не к current render context.

7. **`resumeEffects(store.effects)`** — при exit fallback, deferred effects merged в текущую Effects queue для drain.

8. **Hydration: `setHydrateContext({ id: ctx.id + "F", count: 0 })`** — fallback gets separate ID space с "F" suffix. Server и client agree.

9. **SuspenseList = orchestrate multiple Suspense'es**. Через context's register callback. revealOrder controls order.

10. **`suspenseListEquals` comparator** — deduplication updates. Each child gets memo с этим equals, only changes if showContent/showFallback differ.

11. **`forwards`/`backwards`/`together`** algorithms — walk registry, маркируем "stop after first not-ready". `tail` controls показ ли fallback'ов после stop.

12. **`flicker` signal** — re-trigger render механизм для hydration resume.

13. **Flint gap**: полностью отсутствует. ~300-400 LOC если будем делать. Зависит от createResource который тоже отсутствует.
