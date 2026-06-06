# Часть 14. `solid/web/src/` — Web Target Entry Point

Файлы:
- `solid/web/src/index.ts` (171 строка) — главный публичный API web-target'а
- `solid/web/src/core.ts` (13 строк) — re-export ядра с aliased names
- `solid/web/src/client.ts` (1 строка) — re-export dom-expressions/client
- `solid/web/src/jsx.ts` (1 строка) — re-export JSX types
- `solid/web/src/server-mock.ts` (85 строк) — stubs for browser bundling

Это **точка входа web-target'а**. Когда юзер пишет `import { render, hydrate, Portal, Dynamic } from "solid-js/web"` — он попадает сюда.

---

## 14.1. Архитектура: три слоя

```
solid-js/web (этот пакет)
       ↓
dom-expressions/client.js (render runtime)
       ↓
DOM API (createElement, etc.)
```

`solid/web/src/` — **тонкая обёртка** поверх dom-expressions. Добавляет:
- Solid-specific компоненты: `Portal`, `Dynamic`.
- Re-exports core ядра (`For`, `Show`, etc).
- Browser-specific helpers: `createElement` с SVG support.
- `hydrate` wrapper, который сначала enables hydration.
- Browser-side stubs для server-only функций (renderToString, etc).

---

## 14.2. `core.ts` (13 строк)

```ts
//@ts-nocheck
import { createMemo } from "solid-js";
export {
  getOwner,
  createComponent,
  createRoot as root,
  createRenderEffect as effect,
  sharedConfig,
  untrack,
  mergeProps
} from "solid-js";

export const memo = fn => createMemo(() => fn());
```

Это **renaming module** для dom-expressions. dom-expressions/client.js был написан как **generic runtime**, поддерживающий разные реактивные frameworks (Solid, Lit, etc). Он импортирует **abstract API**:

- `getOwner` — owner introspection.
- `createComponent` — компонент wrapper.
- `root` — scope с lifecycle. **Renamed** из `createRoot` (короче).
- `effect` — reactive computation. **Renamed** из `createRenderEffect` (более generic name).
- `sharedConfig` — hydration state.
- `untrack` — non-tracking scope.
- `mergeProps` — props composition.
- `memo` — value memoization. Solid-specific wrapper: `createMemo(() => fn())` — extra layer of indirection.

**Почему extra layer для `memo`?** dom-expressions ожидает `memo(fn)` = `Accessor<T>`. Solid'овский `createMemo(fn)` тоже Accessor. Но Solid'овский accepts **`(prev) => next`** — fn получает prev. dom-expressions хочет `() => T` (zero-arg). Wrapper `() => fn()` adapts.

---

## 14.3. `client.ts` (1 строка)

```ts
export * from "../../../../node_modules/dom-expressions/src/client.js";
```

Тривиально — re-export всего dom-expressions/client. Так `import { template, insert, spread } from "solid-js/web"` работает.

---

## 14.4. `jsx.ts` (1 строка)

```ts
export type * from "../../../../node_modules/dom-expressions/src/jsx.d.ts";
```

Type-only re-export. JSX types (JSX.Element, JSX.IntrinsicElements, etc.) живут в dom-expressions для shareability с другими renderers.

---

## 14.5. `index.ts` структура (171 строка)

### Imports

```ts
import { getNextElement, insert, spread, SVGElements, hydrate as hydrateCore } from "./client.js";
import {
  createSignal, createMemo, onCleanup, untrack, splitProps, JSX,
  createRoot, sharedConfig, enableHydration, $DEVCOMP,
  ComponentProps, ValidComponent,
  createEffect, getOwner, runWithOwner
} from "solid-js";
```

Импортируем:
- **От dom-expressions/client**: low-level DOM ops (`insert`, `spread`, `SVGElements` Set, `getNextElement` для hydration, `hydrateCore` — hydration entry).
- **От solid-js**: reactive primitives, types, helpers.

### Re-exports

```ts
export * from "./client.js";

export {
  For, Show, Suspense, SuspenseList, Switch, Match,
  Index, ErrorBoundary, mergeProps
} from "solid-js";

export * from "./server-mock.js";
```

Re-export'им:
- Все из client.js (dom-expressions) — `template`, `insert`, etc.
- Из solid-js — все control-flow компоненты + `mergeProps`.
- Из server-mock — stubs `renderToString` etc.

Это даёт **unified entry point** — один import gives you DOM ops, reactive primitives, и flow components.

---

## 14.6. Browser environment constants (S:36-38)

```ts
export const isServer: boolean = false;
export const isDev: boolean = "_SOLID_DEV_" as unknown as boolean;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
```

- **`isServer = false`** — мы в browser bundle, всегда false. **Server bundle** (separate file: `solid/web/server/`) экспортирует `isServer = true`. User проверяет: `if (isServer) /* server path */ else /* client path */`. Tree-shaker удаляет dead branches.
- **`isDev`** — build-time replace, как в core'е (`"_SOLID_DEV_"` → `true`/`false`).
- **`SVG_NAMESPACE`** — URI для SVG createElement.

---

## 14.7. `createElement(tagName, isSVG, is)` (S:40-44)

```ts
function createElement(tagName: string, isSVG = false, is = undefined): HTMLElement | SVGElement {
  return isSVG
    ? document.createElementNS(SVG_NAMESPACE, tagName)
    : document.createElement(tagName, { is });
}
```

Тонкая обёртка над DOM API:
- SVG → `createElementNS(SVG_NAMESPACE, ...)`.
- Иначе → `createElement(tagName, { is })`. `is` — это для customElements (extends built-in).

Используется в `createDynamic` (S:147) и `Portal` (S:89).

Это **single point of element creation**. Если хочешь добавить performance pool elements — здесь.

---

## 14.8. `hydrate` wrapper (S:46-49)

```ts
export const hydrate: typeof hydrateCore = (...args) => {
  enableHydration();
  return hydrateCore(...args);
};
```

Wraps `hydrateCore` (from dom-expressions):
1. `enableHydration()` — Solid'овский flag-flip, activate hydration в core.
2. Forward to `hydrateCore`.

**Why two-step?** `enableHydration` живёт в core (solid-js), `hydrateCore` живёт в dom-expressions. Solid'овский web bundle делает их sequential для convenience.

`enableHydration` (где-то в core, не разбирали — это просто `let _hydration = true`) — flag, который ProtectsThe от lazy resource fetching до DOM ready.

---

## 14.9. `Portal` компонент построчно (S:58-111)

```ts
export function Portal<T extends boolean = false, S extends boolean = false>(props: {
  mount?: Node;
  useShadow?: T;
  isSVG?: S;
  ref?: ...;
  children: JSX.Element;
}) {
  const { useShadow } = props,
    marker = document.createTextNode(""),
    mount = () => props.mount || document.body,
    owner = getOwner();
  let content: undefined | (() => JSX.Element);
  let hydrating = !!sharedConfig.context;

  createEffect(
    () => {
      if (hydrating) (getOwner() as any).user = hydrating = false;
      content || (content = runWithOwner(owner, () => createMemo(() => props.children)));
      const el = mount();
      if (el instanceof HTMLHeadElement) {
        const [clean, setClean] = createSignal(false);
        const cleanup = () => setClean(true);
        createRoot(dispose => insert(el, () => (!clean() ? content!() : dispose()), null));
        onCleanup(cleanup);
      } else {
        const container = createElement(props.isSVG ? "g" : "div", props.isSVG),
          renderRoot =
            useShadow && container.attachShadow
              ? container.attachShadow({ mode: "open" })
              : container;
        Object.defineProperty(container, "_$host", {
          get() { return marker.parentNode; },
          configurable: true
        });
        insert(renderRoot, content);
        el.appendChild(container);
        props.ref && (props as any).ref(container);
        onCleanup(() => el.removeChild(container));
      }
    },
    undefined,
    { render: !hydrating }
  );
  return marker;
}
```

Сложная функция. **Что делает**: рендерит children в указанное место DOM (`props.mount` или document.body), но **с reactive ownership** в текущем scope.

Use case: modals, tooltips. Они должны быть out-of-flow в DOM (часто document.body), но **logically** belong к текущему компоненту (subscribe to его state, диспозятся вместе с ним).

### Setup (S:70-75)

```ts
const { useShadow } = props,
  marker = document.createTextNode(""),
  mount = () => props.mount || document.body,
  owner = getOwner();
let content: undefined | (() => JSX.Element);
let hydrating = !!sharedConfig.context;
```

- `marker` — текстовый узел, который будет insert'нут на оригинальное место (где Portal был "called"). Это **placeholder** в DOM tree, позволяет `_$host` access ниже работать.
- `mount` — reactive accessor mount-точки. Default: document.body.
- `owner = getOwner()` — captured scope, для runWithOwner ниже.
- `content` — lazy memoized children. Once initialized в effect — reuse.
- `hydrating` — флаг "мы внутри hydration".

### Main effect (S:77-109)

```ts
createEffect(() => { ... }, undefined, { render: !hydrating });
```

- `{ render: !hydrating }` — это hidden option в createEffect (Часть 8, S:358). `render: true` означает "это render-effect, не user-effect" (флаг `c.user = false` в S:369).
- В обычном mode (not hydrating) → render=true → high priority.
- В hydrating mode → render=false → user=true → defer.

### Effect body начало (S:78-82)

```ts
if (hydrating) (getOwner() as any).user = hydrating = false;
content || (content = runWithOwner(owner, () => createMemo(() => props.children)));
```

- Если `hydrating`: switch текущего effect'а к user-mode (`getOwner().user = false` — wait, this sets it false? But user=true means user-effect. Hmm. Maybe this is "remove user flag during hydration to make it run sync"). Также set `hydrating = false` (это outer var) чтобы next runs не делали этого.
- `content` lazy init: **через runWithOwner(owner, ...)** — это **критично**. createMemo created **в owner scope** (исходный owner), не в effect scope. Это значит: dispose effect не disposes memo. Memo лежит "выше", связан с outer scope.

`createMemo(() => props.children)` — memoize children. props.children это thunk; memo вызывает его и кеширует.

### Branch: HEAD mount (S:83-87)

```ts
const el = mount();
if (el instanceof HTMLHeadElement) {
  const [clean, setClean] = createSignal(false);
  const cleanup = () => setClean(true);
  createRoot(dispose => insert(el, () => (!clean() ? content!() : dispose()), null));
  onCleanup(cleanup);
}
```

Special-case для `<head>`. Зачем особенный? Потому что head элементы (meta, title, link) обычно не должны быть в <div> wrapper. Insert напрямую.

`createRoot` отдельный — head-вставка имеет свою lifetime. `dispose` callback вызывается когда `clean()` становится true (через cleanup function). `onCleanup(cleanup)` — at Portal disposing, setClean(true) triggers dispose of inner root.

Trick: `insert(el, () => (!clean() ? content!() : dispose()), null)` — function-as-content. Если clean → call dispose. Иначе → content. Effect chain.

### Branch: regular mount (S:88-105)

```ts
const container = createElement(props.isSVG ? "g" : "div", props.isSVG),
  renderRoot = useShadow && container.attachShadow ? container.attachShadow({ mode: "open" }) : container;

Object.defineProperty(container, "_$host", {
  get() { return marker.parentNode; },
  configurable: true
});
insert(renderRoot, content);
el.appendChild(container);
props.ref && (props as any).ref(container);
onCleanup(() => el.removeChild(container));
```

- Создаём container — `<div>` (или `<g>` для SVG).
- Если useShadow → attach shadow root → renderRoot это shadow root.
- **`_$host` getter** — magic property. Возвращает родителя marker'а (исходное место Portal'а в DOM). Это используется event delegation (events bubble через DOM tree, но logically нужны на host'е).
- `insert(renderRoot, content)` — DOM op: рендерит content внутри renderRoot. Подписывается на content memo.
- `el.appendChild(container)` — добавляет container в mount target.
- ref forwarding если есть.
- onCleanup — removeChild при unmount.

### Return marker (S:110)

```ts
return marker;
```

Portal "is" — это marker (text node). Marker возвращается JSX runtime'у — он insert'ит его на место Portal в DOM tree. Реальный content где-то совсем в другом месте.

---

## 14.10. `createDynamic` построчно (S:131-159)

```ts
export function createDynamic<T extends ValidComponent>(
  component: () => T | undefined,
  props: ComponentProps<T>
): JSX.Element {
  const cached = createMemo<Function | string | undefined>(component);
  return createMemo(() => {
    const component = cached();
    switch (typeof component) {
      case "function":
        if (isDev) Object.assign(component, { [$DEVCOMP]: true });
        return untrack(() => component(props));

      case "string":
        const isSvg = SVGElements.has(component);
        const el = sharedConfig.context
          ? getNextElement()
          : createElement(component, isSvg, untrack(() => props.is));
        spread(el, props, isSvg);
        return el;

      default:
        break;
    }
  }) as unknown as JSX.Element;
}
```

**Что делает**: рендерит dynamic component — может быть **function** (Solid component) или **string** (tag name).

### Setup (S:135)

```ts
const cached = createMemo<Function | string | undefined>(component);
```

Memoize component accessor. Это значит downstream re-renders только когда component identity меняется (function reference change, или string tag change).

### Main memo (S:136-158)

```ts
return createMemo(() => {
  const component = cached();
  switch (typeof component) {
    case "function": ...
    case "string": ...
    default: ...
  }
});
```

Outer createMemo — это return JSX.Element. switch на тип.

### Function case (S:138-142)

```ts
case "function":
  if (isDev) Object.assign(component, { [$DEVCOMP]: true });
  return untrack(() => component(props));
```

- В dev: помечаем component как DevComponent (для DevTools).
- `untrack(() => component(props))` — call функцию с props. **untrack** — потому что props объект reactive (через getters), и component инициализация не должна subscribe.

### String case (S:143-153)

```ts
case "string":
  const isSvg = SVGElements.has(component);
  const el = sharedConfig.context
    ? getNextElement()
    : createElement(component, isSvg, untrack(() => props.is));
  spread(el, props, isSvg);
  return el;
```

- Check SVG (через imported SVGElements Set from dom-expressions).
- **Hydration branch**: `sharedConfig.context` truthy → `getNextElement()` — берёт existing element from server-rendered DOM.
- **Normal branch**: `createElement(...)` — создаём новый.
- `spread(el, props, isSvg)` — main dom-expressions function. Принимает все props и устанавливает их (attributes, events, classList, ref, etc.). Smart: reactive props через effect'ы, static — прямо.

### Default case (S:155-156)

`break` — return undefined. JSX runtime обработает (typically renders nothing).

---

## 14.11. `Dynamic` компонент (S:168-171)

```ts
export function Dynamic<T extends ValidComponent>(props: DynamicProps<T>): JSX.Element {
  const [, others] = splitProps(props, ["component"]);
  return createDynamic(() => props.component, others as ComponentProps<T>);
}
```

Тонкая обёртка. `splitProps` отделяет `component` от остальных props. Passing accessor `() => props.component` + остальные props в createDynamic.

API:
```tsx
<Dynamic component={multiline() ? 'textarea' : 'input'} value={value()} />
```

При смене multiline() → cached memo сменится → main memo пересчитается → новый element (или Component вызов).

---

## 14.12. `server-mock.ts` построчно (85 строк)

```ts
//@ts-nocheck
function throwInBrowser(func: Function) {
  const err = new Error(`${func.name} is not supported in the browser, returning undefined`);
  console.error(err);
}

export function renderToString<T>(fn, options?): string { throwInBrowser(renderToString); }
export function renderToStringAsync<T>(fn, options?): Promise<string> { throwInBrowser(renderToStringAsync); }
export function renderToStream<T>(fn, options?): {...} { throwInBrowser(renderToStream); }

export function ssr(template: string[] | string, ...nodes: any[]): { t: string } {}
export function ssrElement(...): { t: string } {}
export function ssrClassList(value): string {}
export function ssrStyle(value): string {}
export function ssrAttribute(key, value): string {}
export function ssrHydrationKey(): string {}
export function resolveSSRNode(node): string {}
export function escape(html: string): string {}

// + deprecated pipeToWritable / pipeToNodeWritable
```

**Что это**: stub-функции для server-only API.

**Зачем**: bundler-friendly imports. Если user код пишет `import { renderToString } from "solid-js/web"`, и потом building с browser target — bundler берёт **этот** module (через package.json `exports`/`browser` field), а не server module.

Без этих stubs — bundler выдал бы error "renderToString не exists". С — есть, но runtime throw.

`throwInBrowser` — runtime error message с function name (for debugging).

`ssrElement`, `ssrClassList` и т.п. — **silent stubs** (empty body, void). Compiled JSX может содержать ssrElement calls (если SSR mode сompilation). В browser bundle они должны не fail — just return undefined.

**Smart pattern** — pay zero overhead. Все эти функции в browser bundle stripped через tree-shaking если не используются. Если используются (mistake) — throw runtime.

---

## 14.13. Сравнение с Flint

| Feature | Solid web | Flint |
|---|---|---|
| `render(fn, target)` | через dom-expressions hydrate | `render(component, target)` в @flint/core (render.ts) |
| `hydrate(fn, target)` | `enableHydration` + hydrate | нет |
| `Portal` | да, через text-node marker + createEffect | нет |
| `Dynamic` / `createDynamic` | да | нет |
| `For`, `Show`, `Suspense` re-exports | да | да (в @flint/core control-flow.ts) |
| `mergeProps` re-export | да | да (в @flint/core props.ts) |
| `isServer` flag | да | нет |
| `isDev` flag | build-time replace | runtime setDevMode |
| Browser-side server stubs | да | нет |

Главные gaps в Flint:
- **`Portal`** — useful для modals, не имеем. ~50 LOC.
- **`Dynamic`** — useful когда component это reactive. ~30 LOC.
- **`isServer` flag** — для conditionally branching code. Нужно если делаем SSR.
- **Server-mock stubs** — нужно если делаем SSR.

---

## Что нужно запомнить из Части 14

1. **`solid/web/src/` — тонкая обёртка над dom-expressions**. Adds Solid-specific composition: Portal, Dynamic, hydrate wrapper.

2. **`core.ts` — renaming module** для dom-expressions. Maps Solid'овские имена в generic (`createRoot → root`, `createRenderEffect → effect`).

3. **`client.ts` / `jsx.ts` — single-line re-exports** из dom-expressions. Так "import from solid-js/web" работает.

4. **`Portal` использует text-node marker + createEffect**. Marker — placeholder в DOM tree (для event delegation через `_$host`). Real content в другом месте через `insert`.

5. **`_$host` magic property** — getter, возвращает `marker.parentNode`. Используется event system для delegated events bubbling.

6. **`createDynamic` — switch on `typeof component`**: function → call с untrack, string → create element + spread props. SVG check через imported Set.

7. **`Dynamic` = splitProps + createDynamic**. Отделяет `component` prop от остальных.

8. **`server-mock.ts` = browser-bundle stubs** для server API. Runtime throw для render*, silent void для ssr*. Bundler-friendly.

9. **`isServer = false`** в этом модуле; server bundle экспортирует `isServer = true`. Pattern для conditional code.

10. **`isDev = "_SOLID_DEV_" as unknown as boolean`** — build-time string replace. В prod становится `false`, branches dead-code-eliminated.

11. **Portal effects pattern для hydration**: `(getOwner() as any).user = hydrating = false` — runtime mutation Effect-узла для switching между render/user-effect mode. Hack-y но работает.

12. **Flint gaps**: нет Portal, Dynamic, isServer, server-mock. Полезно бы добавить Portal (~50 LOC) и Dynamic (~30 LOC).
