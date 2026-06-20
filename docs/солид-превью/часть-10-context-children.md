# Часть 10. `createContext` / `useContext` / `children` / `on` / `onMount`

Файл: `references/solid/packages/solid/src/reactive/signal.ts`. Все ссылки `S:line`.

Часть 10 покрывает **API-слой компонентного DI и children-композиции** в Solid. Эти функции маленькие (createContext = 12 LOC, useContext = 7 LOC), но их понимание ключевое для интеграции с любым framework'ом, который строит UI деревья.

Также сюда же — `on` (explicit dep tracking) и `onMount` (post-render callback), потому что они тематически связаны.

---

## 10.1. `createContext` построчно (S:1193-1204)

```ts
export function createContext<T>(
  defaultValue?: T,
  options?: EffectOptions
): Context<T | undefined> {
  const id = Symbol("context");
  return { id, Provider: createProvider(id, options), defaultValue };
}
```

8 строк. Возвращает объект `Context<T>`:

```ts
export interface Context<T> {
  id: symbol;
  Provider: ContextProviderComponent<T>;
  defaultValue: T;
}
```

Три поля:
- **`id`** — уникальный Symbol. Используется как ключ в `Owner.context[id]`.
- **`Provider`** — компонент-функция, которая создаёт scope с заданным value.
- **`defaultValue`** — fallback если useContext вызван вне Provider.

**Что Provider делает** (см. `createProvider` S:1777-1791):

```ts
function createProvider(id: symbol, options?: EffectOptions) {
  return function provider(props: FlowProps<{ value: unknown }>) {
    let res;
    createRenderEffect(
      () =>
        (res = untrack(() => {
          Owner!.context = { ...Owner!.context, [id]: props.value };
          return children(() => props.children);
        })),
      undefined,
      options
    );
    return res;
  };
}
```

Provider компонент:
1. Создаёт `createRenderEffect` (синхронный, потому что нужно установить context до rendering детей).
2. Внутри effect:
   - **`untrack(...)`** — чтобы изменения props.value не triggered re-render (это explicit pattern: context is meant to be stable).
   - **`Owner!.context = { ...Owner!.context, [id]: props.value }`** — клонирование context'а с новым ключом. **Здесь ключевой момент**: новый объект context'а, не мутация. Это значит created позже children получат новый context, ранее созданные — старый.
   - **`children(() => props.children)`** — резолвим JSX children через children helper (см. ниже).
3. Возвращает резолвленных children.

Owner здесь — это **Computation того renderEffect'а**, который создаётся в Provider. Дети этого Computation'а наследуют его context (через createComputation S:1449).

---

## 10.2. `useContext` построчно (S:1214-1219)

```ts
export function useContext<T>(context: Context<T>): T {
  let value: undefined | T;
  return Owner && Owner.context && (value = Owner.context[context.id]) !== undefined
    ? value
    : context.defaultValue;
}
```

5 строк. Lookup:

1. `Owner` truthy И
2. `Owner.context` truthy И
3. `Owner.context[context.id]` не undefined

→ возвращаем найденное value.

Иначе → `context.defaultValue`.

**Важно**: lookup **ТОЛЬКО** на текущем Owner.context. Никаких walk вверх по owner-chain. Это работает потому что **context inheritance делается через clone-on-write** в createComputation (S:1449): каждый child копирует ссылку на parent.context. Когда Provider создаёт новый context-object с дополнительным key — дети созданные после видят его. Дети созданные до — нет.

Это **structural sharing**. Дёшево по памяти (один объект на провайдер), быстро на lookup (одна property access).

**Trade-off**: если ты создаёшь Provider после того как дети уже созданы — те children не увидят новый value. Это и есть **eager inheritance semantics** Solid.

Аналог в Flint: мы используем тот же подход (`createComputation` копирует `context = Owner.context`) — F:512. Но у нас context используется только для DI_PROVIDERS и ERROR_HANDLERS, не для user-level context API. Это **gap** — `createContext` у нас нет.

---

## 10.3. `children` построчно (S:1233-1243)

```ts
export function children(fn: Accessor<JSX.Element>): ChildrenReturn {
  const children = createMemo(fn);
  const memo = IS_DEV
    ? createMemo(() => resolveChildren(children()), undefined, { name: "children" })
    : createMemo(() => resolveChildren(children()));
  (memo as ChildrenReturn).toArray = () => {
    const c = memo();
    return Array.isArray(c) ? c : c != null ? [c] : [];
  };
  return memo as ChildrenReturn;
}
```

11 строк. Делает три вещи:

1. **`createMemo(fn)`** — кеширует raw JSX-thunk вызов. Это значит `props.children` (который часто bound to component fn) кешируется.
2. **`createMemo(() => resolveChildren(children()))`** — резолвит JSX в "ResolvedChildren" (массив или скаляр). resolveChildren (см. ниже) разворачивает arrays-of-thunks, выполняет nested functions.
3. **`.toArray()`** method — wraps in array если не уже массив.

Зачем double memo? Потому что:
- Первый memo подписывается на reactive sources внутри fn. Если deps меняются — пересчёт.
- Второй memo — final resolved children. Может measure stable equality, если деревья глубоко не меняются.

### `resolveChildren` (S:1759-1775)

```ts
function resolveChildren(children: JSX.Element | Accessor<any>): ResolvedChildren {
  if (typeof children === "function" && !children.length) return resolveChildren(children());
  if (Array.isArray(children)) {
    const results: any[] = [];
    for (let i = 0; i < children.length; i++) {
      const result = resolveChildren(children[i]);
      if (Array.isArray(result)) {
        if (result.length < 32768) results.push.apply(results, result);
        else for (let j = 0; j < result.length; j++) results.push(result[j]);
      } else {
        results.push(result);
      }
    }
    return results;
  }
  return children as ResolvedChildren;
}
```

Recursive:
- **Function без args** → вызываем (это accessor) и recurse в результат. Это разворачивает thunk'ы из JSX.
- **Array** → recurse в каждый element, flatten в results.
  - `< 32768`: `push.apply` (fast spread).
  - `>= 32768`: explicit for-loop (avoids stack overflow на больших массивах).
- **Else** (string/element/null) → return as is.

После resolveChildren — получаем flat массив (или скаляр) of resolved values.

### Use case

```tsx
function ListWrapper(props) {
  const c = children(() => props.children);  // ← stable memoized accessor
  
  createEffect(() => {
    console.log("child count:", c.toArray().length);
  });
  
  return <div>{c()}</div>;
}
```

Без `children` helper: `props.children` в JSX — это thunk-функция (compiler-emitted). Если ты вызываешь её несколько раз → reactive functions inside re-evaluate каждый раз. С `children` — один раз cached.

---

## 10.4. `on` — explicit dep tracking (S:955-987)

```ts
export function on<S, Next extends Prev, Prev = Next>(
  deps: AccessorArray<S> | Accessor<S>,
  fn: OnEffectFunction<S, Init | Prev, Next>,
  options?: OnOptions
): EffectFunction<Init | Next | Prev, Next | undefined> {
  const isArray = Array.isArray(deps);
  let prevInput: S;
  let defer = options && options.defer;
  return prevValue => {
    let input: S;
    if (isArray) {
      input = Array(deps.length) as unknown as S;
      for (let i = 0; i < deps.length; i++) (input as any)[i] = deps[i]();
    } else input = deps();
    if (defer) {
      defer = false;
      return prevValue;
    }
    const result = untrack(() => fn(input, prevInput, prevValue));
    prevInput = input;
    return result;
  };
}
```

Helper для использования с createEffect/createMemo. Делает явный tracking — fn получает values deps как аргументы, не должен сам их читать.

Использование:
```ts
createEffect(on(() => a(), (a) => console.log(a)));
// vs
createEffect(() => { const _a = a(); console.log(_a); });
```

С `on`:
- **deps explicit** — `() => a()` или `[() => a(), () => b()]`.
- **fn body внутри untrack** — не подпишется случайно на лишнее.
- **`defer: true` option** — пропускает первый run, только реагирует на changes.
- **Previous deps + previous value** — fn получает `(input, prevInput, prevValue)`.

Возвращает functions, которую передаёшь в createEffect/createMemo.

В Flint этого helper'а нет. Можно эмулировать вручную через untrack, но `on` дешевле и эргономичнее.

---

## 10.5. `onMount` (S:995-997)

```ts
export function onMount(fn: () => void) {
  createEffect(() => untrack(fn));
}
```

2 строки. Просто createEffect, который вызывает fn **один раз** через untrack (никаких подписок).

Используется для "после mount" callback'ов. Поскольку createEffect внутри createRoot deferred до конца updateFn (Часть 8), onMount fires **после** того как все render-effects (включая DOM init) отработали. Это и есть "mount complete".

```ts
function MyComponent() {
  onMount(() => {
    // DOM is now mounted
    document.getElementById('foo').focus();
  });
  return <div id="foo">...</div>;
}
```

В Flint есть `onMount` в `lifecycle.ts` (другая реализация — через scheduler, не через effect). Похожая семантика.

---

## 10.6. Полный сценарий: ThemeContext

```ts
const ThemeContext = createContext<'light' | 'dark'>('light');

function App() {
  return (
    <ThemeContext.Provider value="dark">
      <Page />
    </ThemeContext.Provider>
  );
}

function Page() {
  const theme = useContext(ThemeContext);
  return <div class={`theme-${theme}`}>Hello</div>;
}
```

Что происходит:

**1. createContext("light"):**
- id = Symbol("context") (unique per createContext call).
- Provider = closure что компонент с этим id.
- defaultValue = "light".
- return { id, Provider, defaultValue }.

**2. JSX compiler — `<ThemeContext.Provider value="dark">` rendering:**
- Вызывается Provider({ value: "dark", children: [...JSX of Page] }).
- Внутри Provider:
  - createRenderEffect:
    - fn():
      - untrack(() => {
        - Owner.context = { ...prevContext, [id]: "dark" };
        - **return children(() => props.children)** — мемоизирует JSX children.
      - })
    - res = резолвленные children.
  - return res.

После: текущий Owner (это и есть Computation от createRenderEffect) имеет context = `{ [themeId]: "dark" }`.

**3. JSX of Page() рендерится в этом scope (внутри Provider's render effect's runComputation):**
- Page() is called.
- Внутри Page:
  - `const theme = useContext(ThemeContext)`:
    - Owner = ??? (мы где-то внутри renderEffect from Provider, потенциально создавая дочерний effect).
    - Owner.context[ThemeContext.id] = "dark" (через inheritance).
    - Returns "dark".
- `<div class="theme-dark">...` рендерится.

**Важная деталь**: useContext работает потому что в момент вызова useContext, `Owner.context` уже скопирован из Provider's context (через createComputation в JSX runtime). Если бы Page() был cre'нут до Provider — он бы получил default "light".

---

## 10.7. Сравнение с Flint

| API | Solid | Flint |
|---|---|---|
| `createContext(defaultValue)` | да | **нет** — у нас DI через InjectionToken |
| `useContext(ctx)` | да | **нет** |
| Provider компонент | да | **нет** |
| `children(fn)` | да | **нет** (есть partial аналог в `@flint/core` через `children` helper) |
| `resolveChildren` | да | внутренняя |
| `on(deps, fn, opts)` | да | **нет** |
| `onMount(fn)` | createEffect + untrack | да (через lifecycle.ts) |
| `onCleanup(fn)` | да | да |

**Главные gaps**:

1. **`createContext` / `useContext`** — у нас вместо этого `InjectionToken` + `inject(token)`, который **typesafe и работает через Owner.context[DI_PROVIDERS]** — concept похожий, но другое API. Полезно было бы добавить ergonomic-context для tree-state (theme, locale).

2. **`children` helper** — JSX-specific, у нас в @flint/core есть аналог. Используется одинаково.

3. **`on`** — простой helper, можно easily добавить (~15 LOC).

4. **`onMount` идиоматический паттерн** — у нас есть.

---

## 10.8. Provider edge cases

### Issue: prop.value меняется

```tsx
<ThemeContext.Provider value={theme()}>
  <Page />
</ThemeContext.Provider>
```

Если `theme()` меняется → Provider's render-effect re-runs → новый context object → но **только для НОВЫХ детей, созданных в этом re-run**.

Существующие children (созданные при первом render Provider'а) — их Computation уже имеет старый context-pointer. Они **НЕ узнают** про новое значение.

Это **известный gotcha Solid'а**. Чтобы реакционно потреблять context — нужно использовать `signal()`/`createMemo()` внутри context-value:

```tsx
const themeSignal = createMemo(() => theme());
<ThemeContext.Provider value={themeSignal}>...
// inside: useContext(ThemeContext)() — теперь это accessor, reads track theme()
```

Это **idiomatic pattern** в Solid'е — context value часто signal-like.

### Issue: Provider без children (lazy)

```tsx
<ThemeContext.Provider value="dark">
  {() => <Page />}  {/* lazy thunk */}
</ThemeContext.Provider>
```

`children(() => props.children)` обрабатывает thunk через resolveChildren — Page() будет вызван внутри Provider's scope (правильный context).

Если бы children просто `<Page />` — то Page() мог быть вызван при construction props объекта **до** Provider scope установился → wrong context.

JSX compiler usually генерирует children как thunks для этого reason.

---

## Что нужно запомнить из Части 10

1. **`createContext` = Symbol + Provider компонент + defaultValue**. Symbol уникален per call → не collision между context'ами.

2. **`useContext` lookup ТОЛЬКО на текущем Owner.context** — не walk вверх. Работает через clone-on-write inheritance в createComputation.

3. **Provider клонирует `Owner.context`** (`{...prev, [id]: value}`) — children created in this scope получают новый context. Existing — no.

4. **`children(fn)` = double memo + toArray** — кеширует JSX-thunk + резолвит nested function/arrays через `resolveChildren`.

5. **`resolveChildren` flatten'ит nested arrays + invokes функции без args** (это thunks). Used internally by Provider, control flow.

6. **`on(deps, fn)` = explicit tracking helper**. Body wrapped в untrack. Returns function ready для createEffect/createMemo.

7. **`onMount(fn) = createEffect(() => untrack(fn))`** — простая обёртка, runs once без подписок. Fires после render thanks to createEffect deferred semantics.

8. **Provider's prop value НЕ reactive для existing children**. Нужно использовать signals внутри context value если хочешь reactive context.

9. **JSX children обычно thunks** (compiler-emitted) → resolveChildren их разворачивает. Без этого Page() мог бы вызваться вне Provider scope.

10. **Flint gaps**: нет `createContext` (есть InjectionToken альтернатива), нет `on` helper. `children`/`onMount` есть. Возможные добавления: createContext (low-cost wrapper над Owner.context), on (15 LOC).
