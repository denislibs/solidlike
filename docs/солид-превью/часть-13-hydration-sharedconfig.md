# Часть 13. `hydration.ts` + `render/index.ts` — Hydration Foundation

Файлы:
- `references/solid/packages/solid/src/render/hydration.ts` (48 строк)
- `references/solid/packages/solid/src/render/index.ts` (4 строки)

Это **фундамент SSR'а в Solid'е**. Маленький модуль (48 LOC), но от него зависит createResource (Часть 9), runUserEffects (Часть 4), и весь render layer.

---

## 13.1. Зачем это нужно — proблема hydration'а

**SSR scenario**:
1. Сервер рендерит HTML, отправляет client'у.
2. Client грузит JS bundle.
3. Solid должен "оживить" HTML — привязать reactive code к существующим DOM-узлам.

Это **hydration**. Особенности:
- DOM **уже существует** — не нужно create elements.
- State уже потенциально загружен (через resources).
- Нужно идентифицировать какой server-side resource принадлежит какому client-side createResource.

Hydration нужен глобальный shared state — отсюда и `sharedConfig`.

---

## 13.2. `HydrationContext` type (S:3)

```ts
export type HydrationContext = { id: string; count: number };
```

Два поля:
- **`id`** — base path для current scope. Например, "root" или "0a1b".
- **`count`** — counter дочерних context'ов внутри текущего.

Используется для **генерации stable IDs** для resources. Каждый createResource получает ID типа `"root-0a1b-3"` — voicedeterministic from server и client (если код тот же, IDs совпадают).

---

## 13.3. `SharedConfig` type (S:5-17)

```ts
type SharedConfig = {
  context?: HydrationContext;
  resources?: { [key: string]: any };
  load?: (id: string) => Promise<any> | any;
  has?: (id: string) => boolean;
  gather?: (key: string) => void;
  registry?: Map<string, Element>;
  done?: boolean;
  count?: number;
  effects?: Computation<any, any>[];
  getContextId(): string;
  getNextContextId(): string;
};
```

Это **module-level singleton**. Все hydration-aware функции (createResource, runUserEffects) проверяют `sharedConfig.context` — если truthy, мы в hydration mode.

Поля:

- **`context?`** — current `HydrationContext`. **`undefined`** означает "не hydrating, обычный client" — это default state.
- **`resources?`** — Map serialized server data по id. Загружается на client'е до hydration start.
- **`load?: (id) => Promise<any> | any`** — callback "загрузи resource по id". Implementation определяет где брать (window.__SOLID_DATA__, fetch, etc.).
- **`has?: (id) => boolean`** — "есть ли данные для этого id?". Используется в createResource (Часть 9, S:639).
- **`gather?: (key) => void`** — server-side: "собери resource этого ключа для serialization". Используется внутри SSR-фреймворка (SolidStart).
- **`registry?: Map<string, Element>`** — Map element-id → DOM Element. Используется hydratable DOM ops для lookup existing nodes.
- **`done?`** — флаг "hydration done". Когда true — все deferred effects сливаются.
- **`count?`** — count of pending hydration operations.
- **`effects?`** — список Computation'ов, deferred до завершения hydration.
- **`getContextId()`** — current id string (без increment).
- **`getNextContextId()`** — current id + increment counter.

---

## 13.4. `sharedConfig` singleton (S:19-30)

```ts
export const sharedConfig: SharedConfig = {
  context: undefined,
  registry: undefined,
  effects: undefined,
  done: false,
  getContextId() {
    return getContextId(this.context!.count);
  },
  getNextContextId() {
    return getContextId(this.context!.count++);
  }
};
```

**Singleton**, exported, module-level. Все hydration ops его модифицируют через property assignment.

**Default state**: всё undefined / false / методы. Это значит **в обычном CSR-приложении** (no SSR) `sharedConfig.context === undefined` — все hydration checks возвращают false (since `if (sharedConfig.context)` — falsy). **Zero overhead в CSR mode**.

`getContextId()` vs `getNextContextId()`:
- `getContextId()` — current id без incrementing counter. Для "peek".
- `getNextContextId()` — incrementing version. **`this.context!.count++`** — post-increment (use current value, then increment). Это значит первый вызов возвращает "id-0", второй "id-1", etc.

`this.context!` — non-null assertion. Если context undefined и кто-то вызывает getContextId() — runtime error. Это OK — означает багу (вызов hydration API вне hydration scope).

---

## 13.5. `getContextId(count)` helper (S:32-36)

```ts
function getContextId(count: number) {
  const num = String(count),
    len = num.length - 1;
  return sharedConfig.context!.id + (len ? String.fromCharCode(96 + len) : "") + num;
}
```

Генерация ID string. Алгоритм:

- `num = String(count)` — number to string.
- `len = num.length - 1` — длина string minus 1.
- Если `len > 0` (count >= 10) → append letter `String.fromCharCode(96 + len)`. ASCII 97 = 'a', 98 = 'b', etc.
- Append `num`.

Примеры:
- count=0 → num="0", len=0 → "id" + "" + "0" = "id0".
- count=5 → "id5".
- count=10 → num="10", len=1 → "id" + "a" + "10" = "ida10".
- count=100 → num="100", len=2 → "id" + "b" + "100" = "idb100".
- count=1234 → "idd1234".

**Зачем letter prefix**? Это **disambiguation для nested contexts**. Например, "id1" (parent counter at 1) vs "id10" (parent counter at 10, child0). Без letter префикса они бы сливались. С — однозначно.

Это **базовый pattern** для генерации hierarchical IDs. Похоже на как UUIDs или React fiber paths.

---

## 13.6. `setHydrateContext` + `nextHydrateContext` (S:38-48)

```ts
export function setHydrateContext(context?: HydrationContext): void {
  sharedConfig.context = context;
}

export function nextHydrateContext(): HydrationContext | undefined {
  return {
    ...sharedConfig.context,
    id: sharedConfig.getNextContextId(),
    count: 0
  };
}
```

### `setHydrateContext(context)`

Просто property assignment. Если passed undefined → exit hydration mode. Если object → enter scope с этим context'ом.

Используется в `runUserEffects` (Часть 4, S:1641):
```ts
if (sharedConfig.context) {
  if (sharedConfig.count) {
    sharedConfig.effects || (sharedConfig.effects = []);
    sharedConfig.effects.push(...queue.slice(0, userLength));
    return;
  }
  setHydrateContext();  // ← exit hydration mode
}
```

Когда все pending operations завершены (`!sharedConfig.count`) → `setHydrateContext()` без args → context = undefined → hydration done.

### `nextHydrateContext()`

Returns **новый** HydrationContext объект:
- `{...sharedConfig.context}` — клонируем существующий (copies id если есть).
- `id: sharedConfig.getNextContextId()` — overriding id с next incremented value.
- `count: 0` — reset counter для children.

Это даёт **hierarchical descent**. Каждый "child scope" получает свой id (через increment parent'а), и свой counter for its children.

Используется внутри component lifecycle и flow components — каждый раз когда mounting nested component, генерируем новый context для его scope.

---

## 13.7. `render/index.ts` (4 строки)

```ts
export * from "./component.js";
export * from "./flow.js";
export * from "./Suspense.js";
export { sharedConfig } from "./hydration.js";
```

**Barrel re-export**. Просто collects всё из child modules в один import path. Stuff from render/ это:
- component.ts → `createComponent`, `lazy`, `mergeProps`, `splitProps`, `untrack`-related helpers.
- flow.ts → `Show`, `For`, `Index`, `Switch`, `Match`, `Dynamic`, `ErrorBoundary`.
- Suspense.ts → `Suspense`, `SuspenseList`.
- hydration.ts → `sharedConfig` (только sharedConfig, не helpers).

Note: `setHydrateContext` / `nextHydrateContext` НЕ re-exported. Они internal для core'а. User не нужен.

---

## 13.8. Полный сценарий: SSR + hydration end-to-end

```html
<!-- Server-rendered HTML -->
<html>
<body>
  <div data-hk="0a1b">User: Alice</div>
  <script>
    window.__SOLID_DATA__ = {
      "0a1b-0": { name: "Alice" }
    };
  </script>
  <script src="bundle.js"></script>
</body>
</html>
```

### Client-side load

```ts
// In bundle.js:
import { sharedConfig } from "solid-js";
import { hydrate } from "solid-js/web";

// Set up data loader
sharedConfig.load = (id) => window.__SOLID_DATA__[id];
sharedConfig.has = (id) => id in window.__SOLID_DATA__;

// Begin hydration
hydrate(() => <App />, document.body);
```

`hydrate` (in solid-js/web) внутренне:
1. Sets `sharedConfig.context = { id: "0a1b", count: 0 }` через setHydrateContext.
2. Renders App в hydration mode — каждый DOM op находит existing element через `sharedConfig.registry`.
3. Каждый `createResource` checks `sharedConfig.has(id)` — если data есть, использует resume вместо fetch.
4. После initial render: user-effects не запускаются immediately (deferred в `sharedConfig.effects`).
5. Когда hydration complete (count=0): `setHydrateContext()` (без args) → context=undefined → user-effects сливаются в нормальную очередь и запускаются.

**Net result**: client'у не нужно делать fetch для already-loaded data. DOM не пересоздаётся. User-effects запускаются consistently после full hydration.

---

## 13.9. Сравнение с Flint

Flint **не имеет** SSR / hydration infrastructure. У нас нет `sharedConfig`, нет `HydrationContext`, нет ID generation.

Если будем делать SSR — нужно создать эквивалент:

```ts
// proposed flint hydration.ts
type HydrationContext = { id: string; count: number };

export const hydrationConfig = {
  context: null as HydrationContext | null,
  resources: null as Map<string, any> | null,
  effects: null as Computation[] | null,
  done: false,
  count: 0,
  
  getNextContextId(): string {
    const c = this.context!;
    const num = String(c.count++);
    return c.id + (num.length > 1 ? String.fromCharCode(96 + num.length - 1) : "") + num;
  },
};

export function setHydrateContext(ctx?: HydrationContext) {
  hydrationConfig.context = ctx ?? null;
}

export function nextHydrateContext(): HydrationContext {
  return {
    id: hydrationConfig.getNextContextId(),
    count: 0,
  };
}
```

Плюс изменения в нашем `flushAsyncEffects` (или эквиваленте runUserEffects) для deferred handling effects.

Плюс изменения в каждом DOM-op (вместо `document.createElement(...)` → `hydrationConfig.registry?.get(id) || document.createElement(...)`).

**Стоимость в Flint**: ~150-200 LOC infrastructure + integration в DOM runtime. Не критично, но не маленько.

---

## 13.10. Что нужно запомнить из Части 13

1. **`sharedConfig` — global singleton** для hydration state. В CSR без SSR — undefined / false. Zero overhead.

2. **`HydrationContext = { id, count }`** — hierarchical ID generation context. id = path, count = next child index.

3. **`getNextContextId()` post-increment** — returns current id с current count, потом increment'ит. Это даёт unique ID per call.

4. **`getContextId(count)` algorithm** — `id + letterPrefix(if count >= 10) + count`. Letter prefix disambiguates "id1" vs "id10".

5. **`setHydrateContext(undefined)` exits hydration mode**. Used by runUserEffects when all pending resolved.

6. **`nextHydrateContext()` clones current** + overrides id + resets count. For descending into child scopes.

7. **`render/index.ts` is barrel**. Re-exports component/flow/Suspense + only `sharedConfig` from hydration (not helpers).

8. **createResource integration** — checks `sharedConfig.has(id)` + `sharedConfig.load(id)` для resume serialized data instead of fresh fetch.

9. **runUserEffects integration** — defers user-effects в `sharedConfig.effects` пока hydration не done. Это даёт consistent first paint без side-effects.

10. **Flint gap**: нет вообще. ~150-200 LOC, если будем делать SSR.
