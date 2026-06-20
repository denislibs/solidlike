# Часть 15. `component.ts` — `createComponent`, `mergeProps`, `splitProps`, `lazy`, `createUniqueId`

Файл: `references/solid/packages/solid/src/render/component.ts` (401 строка).

Это **компонентная модель** Solid'а. Здесь определяется:
- Что значит "Component" в Solid'е (просто function, ничего магического).
- Как props мерджатся (`mergeProps`) и разделяются (`splitProps`).
- Lazy-loaded components.
- TypeScript types для разных видов компонентов (`Component`, `ParentComponent`, `FlowComponent`, `VoidComponent`).

---

## 15.1. Component — это просто function

```ts
export type Component<P extends Record<string, any> = {}> = (props: P) => JSX.Element;
```

**Component = function from props to JSX**. Никаких базовых классов, ничего магического. Просто callable.

Это **главный design choice** Solid'а — vs React'овский `React.Component` или Vue'шный options object. Function = simple, predictable, low overhead.

Подтипы:
- **`ParentComponent`** (S:51) — children optional. `Component<P & { children?: JSX.Element }>`.
- **`FlowComponent`** (S:66) — children required (с custom type). `Component<P & { children: C }>`.
- **`VoidComponent`** (S:38) — children forbidden. `Component<P & { children?: never }>`.
- **`ValidComponent`** (S:73) — union: `Component<any> | keyof JSX.IntrinsicElements | (string & {})`. Для Dynamic'а.

`ComponentProps<T>` (S:82) — extract props type. Для extract'а из существующего компонента.

`Ref<T>` (S:94) — `T | ((val: T) => void)`. Ref может быть direct slot или callback.

---

## 15.2. `createComponent(Comp, props)` (S:96-113)

```ts
export function createComponent<T extends Record<string, any>>(
  Comp: Component<T>,
  props: T
): JSX.Element {
  if (hydrationEnabled) {
    if (sharedConfig.context) {
      const c = sharedConfig.context;
      setHydrateContext(nextHydrateContext());
      const r = IS_DEV
        ? devComponent(Comp, props || ({} as T))
        : untrack(() => Comp(props || ({} as T)));
      setHydrateContext(c);
      return r;
    }
  }
  if (IS_DEV) return devComponent(Comp, props || ({} as T));
  return untrack(() => Comp(props || ({} as T)));
}
```

**Что это**: wrapper, который JSX compiler вызывает для каждого user-component. JSX `<MyComp x={1} />` транслируется в `createComponent(MyComp, { x: 1 })`.

### Hydration branch (S:100-110)

```ts
if (hydrationEnabled) {
  if (sharedConfig.context) {
    const c = sharedConfig.context;
    setHydrateContext(nextHydrateContext());        // descend into child scope
    const r = IS_DEV ? devComponent(...) : untrack(() => Comp(...));
    setHydrateContext(c);                            // restore parent scope
    return r;
  }
}
```

Если hydration enabled И мы внутри hydration context:
1. **Snapshot текущий context** в `c`.
2. **Descend в child** через `setHydrateContext(nextHydrateContext())` — увеличивает id counter родителя, создаёт child context.
3. **Вызываем Comp** (через devComponent или untrack-wrapper).
4. **Restore parent context** в finally pattern (но нет try/finally — если throw, контекст не восстановится; это OK потому что hydration ошибка catastrophic).

Это даёт **hierarchical IDs**: внутри MyComp resources получают `parentId-N-...`.

### Normal branch (S:111-112)

```ts
if (IS_DEV) return devComponent(Comp, props || ({} as T));
return untrack(() => Comp(props || ({} as T)));
```

- **Dev**: `devComponent(Comp, props)` — wraps в Computation для DevTools (Часть 12).
- **Prod**: `untrack(() => Comp(props))` — straight call с **untrack**.

**Зачем untrack**? Component invocation — это **construction phase**. Reads inside Comp(props) (например, `props.foo`) могут происходить **без активного reactive scope** (если Comp создаётся вне createEffect). untrack гарантирует — никакого случайного subscribing.

Но **внутри** Comp компонент может вызвать `createEffect(() => props.foo)` — там уже есть scope и подписка работает.

`props || ({} as T)` — defensive null check. Если JSX runtime передал null props (rare) — substitute empty object.

---

## 15.3. `propTraps` (S:119-148) — Proxy handlers для merged props

```ts
const propTraps: ProxyHandler<{
  get: (k: string | number | symbol) => any;
  has: (k: string | number | symbol) => boolean;
  keys: () => string[];
}> = {
  get(_, property, receiver) {
    if (property === $PROXY) return receiver;
    return _.get(property);
  },
  has(_, property) {
    if (property === $PROXY) return true;
    return _.has(property);
  },
  set: trueFn,
  deleteProperty: trueFn,
  getOwnPropertyDescriptor(_, property) {
    return {
      configurable: true,
      enumerable: true,
      get() { return _.get(property); },
      set: trueFn,
      deleteProperty: trueFn
    };
  },
  ownKeys(_) {
    return _.keys();
  }
};
```

**Что это**: trap config для Proxy объектов, которые `mergeProps` создаёт.

**Target object** имеет три callbacks: `get(k)`, `has(k)`, `keys()`. Trap'ы делегируют им:

- **`get`**: `$PROXY` → return receiver (Solid marker). Иначе `_.get(property)`.
- **`has`**: `$PROXY` → true. Иначе `_.has(property)`.
- **`set` / `deleteProperty`**: `trueFn` (no-op returning true). Это значит **immutable** — set/delete silently fail.
- **`getOwnPropertyDescriptor`**: возвращает синтетический descriptor с getter.
- **`ownKeys`**: returns array от `_.keys()`.

**`$PROXY` symbol**: marker для detection "это Solid proxy". `mergeProps` uses to detect nested Solid proxies для optimal merging.

**Immutability**: mergeProps/splitProps возвращают **read-only views**. User не может mutate их. Если хочет mutable copy — `{...props}`.

`trueFn()` (S:115): `function trueFn() { return true; }` — небольшой helper.

---

## 15.4. `mergeProps(...sources)` построчно (S:198-276)

```ts
export function mergeProps<T extends unknown[]>(...sources: T): MergeProps<T> {
  let proxy = false;
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    proxy = proxy || (!!s && $PROXY in (s as object));
    sources[i] =
      typeof s === "function" ? ((proxy = true), createMemo(s as EffectFunction<unknown>)) : s;
  }
  if (SUPPORTS_PROXY && proxy) {
    return new Proxy({...}, propTraps);
  }
  // ... non-proxy path
}
```

**Что делает**: мерджит несколько props источников в один. Late sources override earlier. Supports reactive props через function-based sources.

### Setup pass (S:201-207)

```ts
let proxy = false;
for (let i = 0; i < sources.length; i++) {
  const s = sources[i];
  proxy = proxy || (!!s && $PROXY in (s as object));
  sources[i] =
    typeof s === "function" ? ((proxy = true), createMemo(s as EffectFunction<unknown>)) : s;
}
```

Pre-process sources:
- Detect **proxy needed**: если any source — `$PROXY` (existing Solid proxy) или function → нужен Proxy mode.
- **Wrap functions в createMemo**: function source treated as reactive accessor. Wrapping в memo cache'ит result.

### Proxy branch (S:208-232)

```ts
if (SUPPORTS_PROXY && proxy) {
  return new Proxy(
    {
      get(property) {
        for (let i = sources.length - 1; i >= 0; i--) {
          const v = resolveSource(sources[i])[property];
          if (v !== undefined) return v;
        }
      },
      has(property) { ... similar reverse loop ... },
      keys() {
        const keys = [];
        for (let i = 0; i < sources.length; i++)
          keys.push(...Object.keys(resolveSource(sources[i])));
        return [...new Set(keys)];
      }
    },
    propTraps
  ) as unknown as MergeProps<T>;
}
```

Создаёт Proxy с custom get/has/keys:

- **`get(property)`**: walk sources **reverse** (last to first), return first non-undefined. **Late sources win** — это и есть merge semantics.
- **`has(property)`**: same logic reversed.
- **`keys()`**: collect ВСЕ keys from all sources, deduplicate через Set.

`resolveSource(s)` (S:187-189):
```ts
function resolveSource(s: any) {
  return !(s = typeof s === "function" ? s() : s) ? {} : s;
}
```

If function → call (it's accessor). Else use as-is. If falsy → `{}`. Этот lazy resolve позволяет reactive props subscribe только при actual read.

**Когда возвращаемся Proxy**:
- При каждом `props.foo` read → trap → reverse-loop → call resolveSource(s) → maybe trigger memo recompute → fresh value.
- Это даёт **always-up-to-date reactive props**. Свежо при каждом read.

### Non-proxy branch (S:233-275)

Объяснение работа когда не нужен Proxy (все sources — plain objects, не reactive):

```ts
const sourcesMap: Record<string, any[]> = {};
const defined: Record<string, PropertyDescriptor | undefined> = Object.create(null);

for (let i = sources.length - 1; i >= 0; i--) {
  const source = sources[i] as Record<string, any>;
  if (!source) continue;
  const sourceKeys = Object.getOwnPropertyNames(source);
  for (let i = sourceKeys.length - 1; i >= 0; i--) {
    const key = sourceKeys[i];
    if (key === "__proto__" || key === "constructor") continue;
    const desc = Object.getOwnPropertyDescriptor(source, key)!;
    if (!defined[key]) {
      defined[key] = desc.get
        ? {
            enumerable: true,
            configurable: true,
            get: resolveSources.bind((sourcesMap[key] = [desc.get.bind(source)]))
          }
        : desc.value !== undefined
          ? desc
          : undefined;
    } else {
      const sources = sourcesMap[key];
      if (sources) {
        if (desc.get) sources.push(desc.get.bind(source));
        else if (desc.value !== undefined) sources.push(() => desc.value);
      }
    }
  }
}
const target: Record<string, any> = {};
const definedKeys = Object.keys(defined);
for (let i = definedKeys.length - 1; i >= 0; i--) {
  const key = definedKeys[i],
    desc = defined[key];
  if (desc && desc.get) Object.defineProperty(target, key, desc);
  else target[key] = desc ? desc.value : undefined;
}
return target as any;
```

Альтернативный путь — без Proxy. Использует property descriptors.

**Algorithm**:
1. Walk sources reverse. For each key:
   - If first time seen → save descriptor (or wrap getter в resolveSources).
   - If subsequent → add this source's getter to that key's array.
2. Build target object:
   - If multiple sources have key → defineProperty с merged getter.
   - If single source с value → plain assign.

`resolveSources` (S:191-196):
```ts
function resolveSources(this: (() => any)[]) {
  for (let i = 0, length = this.length; i < length; ++i) {
    const v = this[i]();
    if (v !== undefined) return v;
  }
}
```

Walks bound getters, returns first non-undefined.

**`__proto__` and `constructor` skip** — security (prototype pollution).

**Когда non-proxy faster**? Когда все sources static — нет reactive overhead. Каждый read = direct property access.

### `MergeProps<T>` type (S:172-185)

Long recursive TypeScript type. Strips function wrappers, overrides keys recursively. Cool but not essential for understanding runtime.

---

## 15.5. `splitProps(props, ...keys)` (S:287-353)

```ts
export function splitProps<...>(props: T, ...keys: K): SplitProps<T, K> {
  const len = keys.length;

  if (SUPPORTS_PROXY && $PROXY in props) {
    // proxy path
  }
  // non-proxy path
}
```

**Что делает**: разделяет props объект на N+1 subset'ов: для каждого `keys[i]` (массив ключей) — subset, плюс остальное в last position.

Use case:
```ts
const [forSelf, rest] = splitProps(props, ["component"]);
// forSelf = { component: ... }
// rest = { ... everything else }
```

### Proxy path (S:293-328)

```ts
if (SUPPORTS_PROXY && $PROXY in props) {
  const blocked = len > 1 ? keys.flat() : keys[0];
  const res = keys.map(k => {
    return new Proxy(
      {
        get(property) { return k.includes(property) ? props[property as any] : undefined; },
        has(property) { return k.includes(property) && property in props; },
        keys() { return k.filter(property => property in props); }
      },
      propTraps
    );
  });
  res.push(
    new Proxy(
      {
        get(property) { return blocked.includes(property) ? undefined : props[property as any]; },
        has(property) { return blocked.includes(property) ? false : property in props; },
        keys() { return Object.keys(props).filter(k => !blocked.includes(k)); }
      },
      propTraps
    )
  );
  return res as SplitProps<T, K>;
}
```

Если props это Solid Proxy — создаём **N filtered Proxy views**:
- For each keys[i]: new Proxy with get/has/keys filtered to include only those keys.
- Plus last Proxy with everything **NOT** in any keys[] (blocked = flat keys).

**Lazy**: ничего не копируется. Each Proxy proxies через props on read. Reactive props остаются reactive.

`blocked = len > 1 ? keys.flat() : keys[0]` — micro-optimization: для одного keys group не call flat().

### Non-proxy path (S:329-352)

```ts
const objects: Record<string, any>[] = [];
for (let i = 0; i <= len; i++) {
  objects[i] = {};
}

for (const propName of Object.getOwnPropertyNames(props)) {
  let keyIndex = len;

  for (let i = 0; i < keys.length; i++) {
    if (keys[i].includes(propName)) {
      keyIndex = i;
      break;
    }
  }

  const desc = Object.getOwnPropertyDescriptor(props, propName)!;
  const isDefaultDesc =
    !desc.get && !desc.set && desc.enumerable && desc.writable && desc.configurable;
  isDefaultDesc
    ? (objects[keyIndex][propName] = desc.value)
    : Object.defineProperty(objects[keyIndex], propName, desc);
}

return objects as any;
```

For plain props object:
1. Create N+1 empty objects.
2. For each property:
   - Find which keys[i] contains its name (or len-th = catch-all).
   - **If default descriptor** (plain value, enumerable, writable, configurable) → direct assign.
   - **Else** (has getter/setter, special config) → defineProperty (preserve reactivity).

`isDefaultDesc` check — performance. Default descriptors handled with simple `=`. Special handled with defineProperty.

Это **partitioning copy**. Output objects не reactive — это copies. (Vs proxy path где они proxies.)

---

## 15.6. `lazy(fn)` (S:356-395)

```ts
export function lazy<T extends Component<any>>(
  fn: () => Promise<{ default: T }>
): T & { preload: () => Promise<{ default: T }> } {
  let comp: () => T | undefined;
  let p: Promise<{ default: T }> | undefined;
  const wrap: T & { preload?: () => void } = ((props: any) => {
    const ctx = sharedConfig.context;
    if (ctx) {
      const [s, set] = createSignal<T>();
      sharedConfig.count || (sharedConfig.count = 0);
      sharedConfig.count++;
      (p || (p = fn())).then(mod => {
        !sharedConfig.done && setHydrateContext(ctx);
        sharedConfig.count!--;
        set(() => mod.default);
        setHydrateContext();
      });
      comp = s;
    } else if (!comp) {
      const [s] = createResource<T>(() => (p || (p = fn())).then(mod => mod.default));
      comp = s;
    }
    let Comp: T | undefined;
    return createMemo(() =>
      (Comp = comp())
        ? untrack(() => {
            if (IS_DEV) Object.assign(Comp!, { [$DEVCOMP]: true });
            if (!ctx || sharedConfig.done) return Comp!(props);
            const c = sharedConfig.context;
            setHydrateContext(ctx);
            const r = Comp!(props);
            setHydrateContext(c);
            return r;
          })
        : ""
    ) as unknown as JSX.Element;
  }) as T;
  wrap.preload = () => p || ((p = fn()).then(mod => (comp = () => mod.default)), p);
  return wrap as T & { preload: () => Promise<{ default: T }> };
}
```

**Code-splitting wrapper**. Принимает dynamic import factory:
```ts
const LazyComp = lazy(() => import("./MyComp"));
// In JSX: <LazyComp x={1} />
```

Когда LazyComp используется — Solid loads module asynchronously, рендерит empty/Suspense пока loading.

### Closure state (S:359-360)

```ts
let comp: () => T | undefined;
let p: Promise<{ default: T }> | undefined;
```

- `comp` — accessor returning loaded component (or undefined пока loading).
- `p` — cached promise. Single-shot — call fn() только один раз.

### wrap function (S:361-392)

Это и есть returned component. Принимает props.

### Hydration branch (S:362-373)

```ts
const ctx = sharedConfig.context;
if (ctx) {
  const [s, set] = createSignal<T>();
  sharedConfig.count || (sharedConfig.count = 0);
  sharedConfig.count++;
  (p || (p = fn())).then(mod => {
    !sharedConfig.done && setHydrateContext(ctx);
    sharedConfig.count!--;
    set(() => mod.default);
    setHydrateContext();
  });
  comp = s;
}
```

Если hydrating:
- Создаём `signal<T>()` (undefined initial).
- `sharedConfig.count++` — increment "pending operations" counter (hydration ждёт).
- Load module:
  - На completion: restore hydration context, decrement counter, set component.

Это даёт hydration **wait for lazy modules**.

### Normal branch (S:374-377)

```ts
else if (!comp) {
  const [s] = createResource<T>(() => (p || (p = fn())).then(mod => mod.default));
  comp = s;
}
```

Normal mode: use `createResource` (Часть 9). Resource manages loading state, Suspense integration.

`if (!comp)` — если comp уже создан (previous render), reuse. Single instance per lazy().

### Render logic (S:378-391)

```ts
let Comp: T | undefined;
return createMemo(() =>
  (Comp = comp())
    ? untrack(() => {
        if (IS_DEV) Object.assign(Comp!, { [$DEVCOMP]: true });
        if (!ctx || sharedConfig.done) return Comp!(props);
        const c = sharedConfig.context;
        setHydrateContext(ctx);
        const r = Comp!(props);
        setHydrateContext(c);
        return r;
      })
    : ""
);
```

createMemo:
- `comp()` — try to read component (subscribes to signal/resource).
- Если loaded → call Comp(props) с hydration context restoration if needed.
- Если not loaded → return "" (empty string fallback).

### preload (S:393)

```ts
wrap.preload = () => p || ((p = fn()).then(mod => (comp = () => mod.default)), p);
```

Manual preload. Caller может вызвать `LazyComp.preload()` чтобы start fetch без actually rendering. Pre-warm cache.

---

## 15.7. `createUniqueId()` (S:397-401)

```ts
let counter = 0;
export function createUniqueId(): string {
  const ctx = sharedConfig.context;
  return ctx ? sharedConfig.getNextContextId() : `cl-${counter++}`;
}
```

Tiny helper. Generates unique ID string.

- **Hydration mode**: `sharedConfig.getNextContextId()` — деterministic ID (same on server и client).
- **Normal mode**: `cl-${counter++}` — runtime-only id, prefix "cl-" (client). Counter — module-level, monotonic.

Use case: aria attributes, label-for, etc. Components want stable IDs.

---

## 15.8. `enableHydration()` (S:16-19)

```ts
let hydrationEnabled = false;
export function enableHydration() {
  hydrationEnabled = true;
}
```

Module-level flag. Called by `hydrate()` (Часть 14) before hydration starts. Activates hydration branches в createComponent + lazy.

**One-way flag**. Once true — stays true. No disable.

---

## 15.9. Сравнение с Flint

| Feature | Solid | Flint |
|---|---|---|
| `Component` type | function | function (в @flint/template) |
| `createComponent` | yes (JSX runtime calls) | yes (jsx-runtime.ts) |
| `mergeProps` | yes (proxy or descriptors) | yes (props.ts) — упрощённая версия |
| `splitProps` | yes (proxy or copy) | yes (props.ts) |
| `lazy()` | yes (с hydration) | нет |
| `createUniqueId()` | yes | нет |
| `enableHydration` | yes | нет |
| `ParentComponent` / `FlowComponent` types | yes | similar (children types) |
| `$PROXY` marker | yes | нет |
| `untrack` wrap в createComponent | yes | yes (по идее в jsx-runtime) |

**Главные gaps**:
- **`lazy()`** — code-splitting. Big value, нет.
- **`createUniqueId()`** — useful для a11y. Easy add, ~10 LOC.
- **`$PROXY` detection** для mergeProps optimal path. Performance.

---

## Что нужно запомнить из Части 15

1. **Component = function**, никаких classes. Подтипы (Parent/Flow/Void) — только TypeScript.

2. **`createComponent(Comp, props)` = JSX runtime entry**. Wraps Comp call в `untrack` (предотвращает случайный subscribe at construction). В dev — через devComponent (DevTools).

3. **`createComponent` hydration branch** — descends в child context через `nextHydrateContext()`, restores в parent. Это даёт hierarchical IDs.

4. **`propTraps`** — Proxy handler для merged/split props. Set/delete = no-op (immutable views). `$PROXY` marker для detection.

5. **`mergeProps`** — late sources win. Function sources wrapped в createMemo. Proxy path (reactive props) vs non-proxy path (descriptor merging).

6. **`splitProps`** — partitioning. Proxy path = filtered views (lazy, reactive). Non-proxy path = copies (eager, static).

7. **`lazy(fn)`** — dynamic import wrapper. Returns Component function. Suspense-aware через createResource. Hydration-aware через counter. `.preload()` для prefetch.

8. **`createUniqueId()`** — stable IDs. Hydration: deterministic. Normal: counter с "cl-" prefix.

9. **`$PROXY` symbol** — runtime marker "this is Solid Proxy". mergeProps detects nested proxies для optimal path.

10. **`__proto__` + `constructor` skipped** в mergeProps — prototype pollution защита.
