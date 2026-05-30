# Reconciler в Flint: подробный разбор

Файл — `packages/core/src/reconciler.ts`, ~340 строк. Здесь происходит вся магия "обновить список", причём общая для template'ов и JSX.

## Что такое reconciling

Когда `ChildPart` получает на вход **массив** значений (вместо одного):

```ts
html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.text}</li>`)}</ul>`
```

или

```tsx
<ul>{items.map(it => <li key={it.id}>{it.text}</li>)}</ul>
```

…thunk возвращает `Renderable[]`. Если бы мы каждый раз сносили все `<li>` и создавали заново, это бы:
- потеряло DOM identity (focus, video position, FLIP-снапшоты)
- разрушило бы Custom Element'ы (parts disposed, listeners gone)
- было бы медленно (N create vs N update)

Reconciler делает diff: что осталось, что добавилось, что переместилось, что исчезло — и делает **минимум** DOM-мутаций.

## Renderable — общая абстракция template + JSX

```ts
export type Renderable = TemplateResult | JSXNode;
```

Reconciler работает с обоими типами через общий интерфейс. Это значит **в одном списке можно смешивать** template-результаты и JSX-узлы:

```tsx
items.value.map(it =>
  it.kind === 'fancy'
    ? html`<li key=${it.id} class="fancy">${it.text}</li>`
    : <li key={it.id}>{it.text}</li>
)
```

Reconciler разруливает каждый item по-своему, но key-comparison и общий algorithm — единые.

## MountedItem — единица учёта

```ts
interface MountedItem {
  nodes: Node[];      // top-level DOM узлы этого item'а (могут быть множественные)
  parts: Part[];      // реактивные привязки внутри item'а
  result: Renderable; // последнее значение, которым мы его обновили
}
```

`ChildPart.items: MountedItem[]` — текущий снимок отрендеренного списка. На каждый reconcile pass `reconcile()` принимает старый `prev: MountedItem[]` и новый `results: Renderable[]`, возвращает новый `next: MountedItem[]`.

## Точка входа — `reconcile()` выбирает стратегию

```ts
export function reconcile(parent, marker, prev, results): MountedItem[] {
  const allKeyed = results.length > 0 && results.every(r => getRenderKey(r) !== undefined);
  const oldKeyed = prev.length === 0 || prev.every(it => getRenderKey(it.result) !== undefined);
  if (allKeyed && oldKeyed) return reconcileKeyed(parent, marker, prev, results);
  // ... [warnings про missing keys]
  return reconcileIndexed(parent, marker, prev, results);
}
```

Условие переключения на **keyed** path:
- **Все** новые items имеют key (`undefined` не считается)
- **Все** старые items имеют key — ИЛИ prev пустой (первый рендер)

Любая дырка в keyed-инварианте → indexed path для всего списка. Это сознательный выбор: либо ты keyed, либо нет — частично keyed reconcile это полу-меры, которые легко рассыпаются.

Если допущена частичная keyed (mixed) — варн в dev mode:

```
[Flint] List of 5 items has keys on some items but not all — the reconciler
falls back to index-based diffing for the whole list. Either add `key=` to
every item or remove all keys.
```

Полностью без ключей в multi-item списке — отдельный варн `no-keys` с объяснением почему это плохо (теряются Custom Element lifecycle, focus, refs, animations).

Single-item списки от варна освобождены — реордерить нечего.

## Извлечение ключа — `getRenderKey`

```ts
function getRenderKey(r: Renderable): unknown | undefined {
  if (isTemplateResult(r)) return getTemplateKey(r);  // ищет `key=` attr hole
  return (r as JSXNode).key;                            // jsx() ставит в .key
}
```

**Template:** ключ это атрибут `key=${...}`. Парсер шаблона при `parseTemplate` находит attribute-part с `name === 'key'` и запоминает его `holeIndex` в `parsed.keyIndex`. `getTemplateKey(result)` возвращает `result.values[parsed.keyIndex]`.

При commit ChildPart key-attribute **не пишется в DOM** — `commitAttribute` явно проверяет `if (part.name === 'key') { part.current = value; return; }`. То есть это "виртуальный" атрибут чисто для reconciler'а.

**JSX:** при `jsx(type, props, key)` factory вытаскивает `key` (либо из третьего аргумента TS-runtime, либо из props) и кладёт в `node.key`. В DOM тоже не идёт — `classifyProp` маркирует `key` как `'ignored'`.

`undefined` означает **отсутствие ключа** (явно `key={undefined}` — то же самое). `null`, `0`, `''`, `false` — валидные ключи (если стабильны).

## `sameShape` — когда можно переиспользовать item

```ts
function sameShape(prev: Renderable, next: Renderable): boolean {
  if (isTemplateResult(prev) && isTemplateResult(next)) {
    return prev.strings === next.strings;   // identity (один call-site)
  }
  if (isJSXNode(prev) && isJSXNode(next)) {
    return prev.type === next.type;          // 'div' === 'div'
  }
  return false;                               // template vs JSX → разная shape
}
```

**Template equality по `strings` identity** — JavaScript дедуплицирует `TemplateStringsArray` по call-site. То есть:
```ts
function row(it) { return html`<li key=${it.id}>${it.text}</li>`; }
```
Каждый вызов `row()` возвращает новый `TemplateResult`, но все они shar `strings` — это один и тот же массив, выделенный один раз при загрузке модуля.

Поэтому `prev.strings === next.strings` — это проверка "из одного ли литерала". Если ДА — мы знаем что parts metadata одинаковый, и можно просто обновить values.

**JSX equality по `type`** — `'div' === 'div'`, `'my-card' === 'my-card'`. Props и children — на этом уровне не сравниваются (это работа update'а внутри item'а).

`sameShape: false` → нужно сносить старый item и создавать новый.

## Создание нового item — `createItem`

```ts
export function createItem(result: Renderable, parentNs?: string | null): MountedItem {
  if (isTemplateResult(result)) {
    const parsed = parseTemplate(result);
    const fragment = document.importNode(parsed.fragment, true);
    const nodes = [...fragment.childNodes];
    const parts = parsed.parts.map(meta => createPartFromMeta(fragment, meta));
    for (const part of parts) commitFromValues(part, result.values);
    return { nodes, parts, result };
  }
  // JSX
  const fragment = document.createDocumentFragment();
  const mounted = mountJSXForReconciler(result, fragment, parentNs ?? null);
  return { nodes: mounted.nodes, parts: mounted.parts, result };
}
```

Это **mini-mount внутри reconciler'а**. По сути копия `template.mount` или `jsx-mount.mountJSXNode`, но возвращает MountedItem.

**Template path:**
1. `parseTemplate(result)` — из кэша или скомпилировать
2. `importNode(fragment, true)` — живая копия (важно: НЕ cloneNode, чтобы Custom Element'ы апгрейднулись)
3. Снимок child nodes — `nodes` (массив, потому что фрагмент может иметь несколько top-level элементов)
4. Создать Parts по path-metadata
5. Сделать первый commit с values — это запустит реактивные effect'ы для signal/thunk hole'ов

**JSX path:**
1. Создать DocumentFragment как staging area
2. `mountJSXForReconciler(node, fragment, parentNs)` — рекурсивный обход JSXNode-дерева, создание DOM, регистрация parts
3. Передаём `parentNs` — для случая `<svg>` keyed list внутри: чтобы `<circle>` создавался в SVG namespace даже когда staging-фрагмент сам namespace-less

В обоих случаях **узлы пока висят в фрагменте**, не в DOM. Reconciler insert'ит их через `insertNodes` (см. ниже).

## Обновление существующего item — `updateItem`

Три ветки, по типу item'а:

### 1. Template → Template

```ts
if (isTemplateResult(item.result) && isTemplateResult(next)) {
  for (const sub of item.parts) commitFromValues(sub, next.values);
  item.result = next;
  return;
}
```

**Самый эффективный path.** parts остаются те же — мы лишь скармливаем им новые `values`. Каждая часть выполнит свой `commit<Kind>`, который через `reactive()` обновит DOM (или сделает no-op если значение `Object.is`-равно прошлому).

DOM identity полностью сохранена. Включая Custom Element'ы — они получают новые property-значения через `commitProperty`, которое пишет в их input-signal'ы, и они реактивно перерендериваются у себя.

### 2. JSX single-element root → JSX single-element root

```ts
const rootEl = singleElementRoot(item.nodes);
if (rootEl && typeof next.type === 'string') {
  for (const sub of item.parts) disposePart(sub);
  if (!(next.type as string).includes('-')) {
    while (rootEl.firstChild) rootEl.removeChild(rootEl.firstChild);
  }
  item.parts = patchJSXForReconciler(next, rootEl);
  item.result = next;
  return;
}
```

JSX-узлы создают новые plain-объекты на каждый render (нет кэша). Reconciler не может просто "обновить values" — структура props и children разная.

Но мы можем сохранить **корневой DOM-элемент**:
1. Disposed старые parts (отписки от signal'ов, listener'ы)
2. Для **обычного HTML**: очищаем `rootEl.firstChild` — старые JSX-children разрушаются, чтобы новые можно было замонтить
3. Для **Custom Element** (tag содержит `-`): **НЕ чистим children!** Custom Element сам владеет своим содержимым (рендер через `render()` пишет в light/shadow DOM). Очистка children сломала бы компонент
4. `patchJSXForReconciler(next, rootEl)` — повторно прогоняем `applyProp` для каждого нового prop'а, создавая свежие parts на том же rootEl. Для CE props идут в input-signal'ы → reactive render внутри компонента подхватывает изменение

**Результат:** DOM identity корневого элемента сохранена. FLIP-анимации не теряют точку отсчёта. Focus на input'е внутри не сбрасывается, если это Custom Element (потому что мы не чистим его light DOM).

### 3. JSX Fragment или shape mismatch

```ts
const anchor = item.nodes[0] ?? null;
for (const sub of item.parts) disposePart(sub);
for (const n of item.nodes) (n as ChildNode).remove?.();
const fragment = document.createDocumentFragment();
const mounted = mountJSXForReconciler(next, fragment, nsOf(parent));
if (anchor && anchor.parentNode) {
  anchor.parentNode.insertBefore(fragment, anchor);
} else {
  parent.appendChild(fragment);
}
item.nodes = mounted.nodes;
item.parts = mounted.parts;
item.result = next;
```

JSX Fragment (`<>...</>`) рендерится в **несколько top-level nodes**. У них нет общего DOM-родителя внутри списка — они просто соседи. In-place patch невозможен (нет single rootEl).

**Solution:** dispose + remount в той же позиции. Якорь — первый узел старого item'а, новые узлы вставляются перед ним; затем старые удаляются.

Position сохранена, **inner DOM identity — нет**. Если у тебя в keyed list Fragments, при reorder содержимое будет полностью пересоздаваться. Рекомендация: оборачивай keyed item в один корневой элемент.

### Defensive: shape change

Если `sameShape()` сказал true, мы не должны попасть в этот случай. Но defensive branch:

```ts
for (const sub of item.parts) disposePart(sub);
for (const n of item.nodes) (n as ChildNode).remove?.();
const created = createItem(next, nsOf(parent));
for (const n of created.nodes) parent.appendChild(n);
```

`parent.appendChild` — потому что мы вне `for`-loop с cursor'ом; это просто defensive recovery.

## `reconcileIndexed` — позиционная стратегия

Когда ключей нет (или они частичные), идём позиционно:

```ts
export function reconcileIndexed(parent, marker, prev, results) {
  const next: MountedItem[] = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i]!;
    if (i < prev.length && sameShape(prev[i]!.result, result)) {
      // Шейпы совпадают на позиции i → in-place update
      const item = prev[i]!;
      updateItem(item, result, parent);
      next.push(item);
    } else {
      // Иначе — снести старое (если есть) на этой позиции, создать новое
      if (i < prev.length) {
        for (const sub of prev[i]!.parts) disposePart(sub);
        for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
      }
      const created = createItem(result, nsOf(parent));
      insertNodes(parent, created.nodes, marker);  // вставка перед marker (в конец)
      next.push(created);
    }
  }
  // Хвост — старые items за пределами нового length
  for (let i = results.length; i < prev.length; i++) {
    for (const sub of prev[i]!.parts) disposePart(sub);
    for (const n of prev[i]!.nodes) (n as ChildNode).remove?.();
  }
  return next;
}
```

**Хорошо работает когда:**
- Список фиксированной длины, items меняются по содержимому
- Только append/pop в конец
- Все items одного shape (типичный `arr.map(x => html\`<li>${x}</li>\`)`)

**Плохо работает когда:**
- Удаляется/вставляется элемент в начале/середине — все последующие item'ы "сдвигаются" по индексу, теряют identity, переиспользуются под чужими данными, могут не пройти `sameShape` если форма различается

**Корнер кейсы:**
- `results.length > prev.length` — лишние позиции уходят в `createItem` (новые)
- `results.length < prev.length` — хвост `prev` диспозится
- Любое несовпадение shape на позиции i → snip+create

`insertNodes(parent, nodes, marker)` ставит новые узлы **перед маркером** — это означает "в конец списка", потому что marker всегда последний узел в видимой части ChildPart.

## `reconcileKeyed` — главный алгоритм

```ts
function reconcileKeyed(parent, marker, prev, results) {
  // 1. Индексация старых items по ключу
  const oldByKey = new Map<unknown, MountedItem>();
  for (const item of prev) {
    const k = getRenderKey(item.result);
    if (oldByKey.has(k)) warnOnce(`dup-key:${String(k)}`, ...);
    oldByKey.set(k, item);
  }

  // 2. Проверка дубликатов в новых ключах
  const seenNewKeys = new Set<unknown>();
  for (const r of results) {
    const k = getRenderKey(r);
    if (seenNewKeys.has(k)) warnOnce(`dup-key:${String(k)}`, ...);
    seenNewKeys.add(k);
  }

  // 3. Право-налево проход с cursor'ом
  const next: MountedItem[] = [];
  let cursor: Node = marker;
  for (let i = results.length - 1; i >= 0; i--) {
    const result = results[i]!;
    const key = getRenderKey(result);
    let item = oldByKey.get(key);
    if (item && sameShape(item.result, result)) {
      // 3a. Совпадение — переиспользуем
      oldByKey.delete(key);
      updateItem(item, result, parent);
      const last = item.nodes[item.nodes.length - 1]!;
      if (last.nextSibling !== cursor) {
        moveNodes(parent, item.nodes, cursor);
      }
    } else {
      // 3b. Same key но другая shape, или нет старого — разрушить старое если было, создать
      if (item) {
        oldByKey.delete(key);
        for (const sub of item.parts) disposePart(sub);
        for (const n of item.nodes) (n as ChildNode).remove?.();
      }
      item = createItem(result, nsOf(parent));
      insertNodes(parent, item.nodes, cursor);
    }
    cursor = item.nodes[0]!;
    next.unshift(item);
  }

  // 4. Не использованные старые items — снести
  for (const stale of oldByKey.values()) {
    for (const sub of stale.parts) disposePart(sub);
    for (const n of stale.nodes) (n as ChildNode).remove?.();
  }
  return next;
}
```

### Зачем право-налево?

Стандартный keyed-reconcile трюк. Идём с конца, держим `cursor` — узел, **перед которым** должен оказаться текущий item.

Изначально `cursor = marker` (конец списка). На каждой итерации:
1. Берём `result[i]`
2. Находим old item по ключу
3. Если позиция уже правильная (`last.nextSibling === cursor`) — ничего не двигаем
4. Иначе — перемещаем перед cursor'ом
5. cursor := первый узел этого item'а (теперь следующий item должен оказаться перед ним)

**Преимущество:** проверка `last.nextSibling === cursor` ловит случай "item уже на месте" — даже если массив изменился (другие items пришли/ушли), если конкретно этот item остался стоять между правильными соседями, его не двигаем.

**Альтернатива** — лево-направо с reference на следующего стабильного, но право-налево естественнее с `insertBefore`/`moveBefore` (оба API "вставить перед").

### Same key, разная shape — что делать

```ts
} else {
  if (item) {
    // у нас есть item с этим ключом, но shape другая (например div→span)
    oldByKey.delete(key);
    for (const sub of item.parts) disposePart(sub);
    for (const n of item.nodes) (n as ChildNode).remove?.();
  }
  item = createItem(result, nsOf(parent));
  insertNodes(parent, item.nodes, cursor);
}
```

Если ключ совпадает но shape другая — пользователь повторно использовал тот же id для другого типа узла. Reconciler сносит старый и создаёт новый. DOM identity потеряна, но логически это всё-таки "тот же" ключ.

Случай редкий — в типичных приложениях один ключ всегда сопровождается одной shape.

### Stale items

После прохода `oldByKey` содержит те ключи, которые **не появились** в новом results. Они удаляются — `disposePart` + `node.remove()`. Это естественные "deletes".

### `cursor = item.nodes[0]`

Cursor устанавливается на **первый** узел только что обработанного item'а. На следующей итерации мы вставим/обновим предыдущий item, и он должен оказаться перед cursor'ом → правильно: перед первым узлом следующего.

### `next.unshift(item)`

Поскольку мы идём справа налево, items добавляются в `next` в обратном порядке. `unshift` восстанавливает правильный порядок (left-to-right).

## Помощники: `insertNodes` и `moveNodes`

### `insertNodes` — для **новых** узлов

```ts
function insertNodes(parent: Node, nodes: Node[], before: Node): void {
  if (nodes.length === 1) {
    parent.insertBefore(nodes[0]!, before);
    return;
  }
  const frag = document.createDocumentFragment();
  for (const n of nodes) frag.appendChild(n);
  parent.insertBefore(frag, before);
}
```

Single-node — прямой `insertBefore`. Multi-node — заворачиваем в `DocumentFragment` и вставляем одним вызовом. Браузер делает **одну layout invalidation** вместо N.

DocumentFragment — это магический контейнер: когда вставляешь его через insertBefore, его дети **извлекаются** и вставляются как соседи в parent. Фрагмент остаётся пустым.

### `moveNodes` — для **уже-подсоединённых** узлов (reorder)

```ts
function moveNodes(parent: Node, nodes: Node[], before: Node): void {
  const move = (parent as Node & NodeWithMoveBefore).moveBefore;
  if (typeof move === 'function') {
    for (const n of nodes) move.call(parent, n, before);
    return;
  }
  for (const n of nodes) parent.insertBefore(n, before);
}
```

**Это второй слой оптимизации.** Когда узел уже в DOM и его нужно переставить в той же родительской позиции, проблема: DOM-spec говорит, что `insertBefore(connectedNode, ref)` сначала **отсоединяет** узел от старого места (срабатывает `disconnectedCallback` у Custom Element'а), потом вставляет в новое (срабатывает `connectedCallback`).

Это разрушительно для Custom Element'ов: Flint disconnect = dispose parts + clear children + dispose injector. На reconnect — полный re-mount.

**`Node.prototype.moveBefore`** (Chromium 133+, Safari TP) — атомарный move без disconnect/connect. Web Components сохраняют parts, injector, listeners, активные WAAPI-animations.

Каждый вызов moveNodes пробует `parent.moveBefore` (без кэша — простой prototype-lookup) и fallback'ит к `insertBefore` если API недоступен.

В fallback-случае каждый `insertBefore` поочерёдно (без фрагмента) — потому что nodes уже привязаны, и фрагмент-обёртка их бы отсоединил, что мы и пытаемся избежать.

## Warnings — три типа

В `dev mode` (через `dev.ts:isDevMode()`), `warnOnce` дедуплицирует по ключу:

| Ключ | Когда | Сообщение |
|---|---|---|
| `'no-keys'` | multi-item список без ни одного ключа | "rendered without keys" |
| `'mixed-keys'` | часть items с ключом, часть без | "keys on some items but not all" |
| `'dup-key:K'` | один ключ K встречается дважды в old или new | "Duplicate key K" |

Все варны идут через `[Flint]` prefix в `console.warn`. В проде silent.

## Custom Element handling — две тонкости

### updateItem не чистит children CE

```ts
if (!(next.type as string).includes('-')) {
  while (rootEl.firstChild) rootEl.removeChild(rootEl.firstChild);
}
```

Custom Element тег содержит дефис (`my-button`, `todo-item`). Если бы reconciler чистил их children, он бы стёр результат собственного `render()` компонента. Свойства которые мы переapply'им через `patchJSXForReconciler` потекут в input-сигналы, **но** реактивный render не запустится повторно если значения не изменились, а DOM уже чистый → визуальная поломка.

### Reorder через moveBefore вместо insertBefore

Описано выше — атомарное перемещение без teardown компонента.

Вместе эти две защиты делают keyed reordering Custom Element'ов **безболезненным** (на современных браузерах), сохраняя state, focus, scroll position, активные анимации.

## Mixed Template + JSX в одном списке

Поддерживается через `sameShape`:
- Item был template, новый item тоже template со того же call-site → переиспользуется
- Item был JSX, новый JSX с тем же `type` → переиспользуется
- Item был template, новый JSX (или наоборот) → `sameShape: false` → re-create

Это даёт гибкость: можно условно рендерить разные форматы в одном keyed-списке:

```tsx
items.map(it =>
  it.featured
    ? <featured-card key={it.id} item={it} />
    : html`<li key=${it.id}>${it.title}</li>`
)
```

Reordering между ними работает, in-place update внутри shape — тоже.

## JSX adapter hooks — слабая связь

Reconciler **не импортирует** `jsx-mount.ts` напрямую — он бы тащил JSX runtime даже в template-only приложение, ломая tree-shaking.

Вместо этого — back-channel:

```ts
let jsxMount: JSXMountFn | null = null;
let jsxPatch: JSXPatchFn | null = null;

export function _setJSXMountForReconciler(fn) { jsxMount = fn; }
export function _setJSXPatchForReconciler(fn) { jsxPatch = fn; }
```

`jsx-mount.ts` при первой загрузке регистрирует свои функции:

```ts
_setJSXMountForReconciler((node, container, parentNs) => { ... });
_setJSXPatchForReconciler((node, target) => { ... });
```

Если JSX runtime никогда не импортирован, эти хуки остаются `null`. Reconciler в этом случае при попытке reconcil'ить JSX-элемент бросает:

```
Flint: JSX node in a reconciled list but the JSX runtime is not loaded.
Import @flint/core/jsx-runtime somewhere in your entry.
```

Tree-shaker (esbuild/rollup) знает что эти хуки undefined → JSX runtime + jsx-mount.ts вырезаются из bundle template-only приложения.

## Namespace propagation — для SVG/MathML

```ts
function nsOf(node: Node): string | null {
  return (node as Element).namespaceURI ?? null;
}
```

Reconciler передаёт `nsOf(parent)` в `createItem`. Это нужно когда keyed-list лежит **внутри `<svg>`**:

```tsx
<svg>
  {points.map(p => <circle key={p.id} cx={p.x} cy={p.y} r={3} />)}
</svg>
```

Когда reconciler делает `createItem(circleNode)`, он создаёт DocumentFragment как staging area. У фрагмента нет namespace. Без передачи `parentNs`, `mountJSXForReconciler` создал бы `<circle>` через `createElement` (HTML namespace) — невидимый круг.

С `parentNs = SVG_NS`, `mountJSXForReconciler` → `mountJSXNode` идёт через `createElementNS(SVG_NS, 'circle')`. Правильный SVG-круг.

## Performance характеристики

| Операция | Сложность | Замечания |
|---|---|---|
| `reconcile` selector | O(N) | Two linear scans для allKeyed/oldKeyed |
| `reconcileIndexed` | O(N) | Best case — все shapes match |
| `reconcileKeyed` | O(N) + O(P) | P = размер `prev`; одна Map-индексация + один проход |
| Reorder без mutation | O(N) проверок `nextSibling` | Items "на месте" не двигаются |
| Worst-case keyed | O(N) DOM moves | Полная инверсия списка |
| Memory | O(N) на oldByKey | Map создаётся каждый pass — аллокация под GC |

Для типичных размеров (десятки items) это очень дёшево. Для тысяч — заметная аллокация Map, можно оптимизировать (переиспользовать структуру) если профайлер укажет.

## Edge cases

### Empty new array

```ts
items.value = [];
```

`results.length === 0` → `allKeyed = false` (т.к. `results.length > 0` это часть условия). Идём в `reconcileIndexed`. Главный for-loop не выполнится. Хвостовой loop `for (i = 0; i < prev.length; i++)` снесёт всё прошлое.

`ChildPart.items = []`. Marker остаётся. На следующее обновление с не-массивом ChildPart переходит в single-mode и работает как обычно.

### `prev.length === 0`, new есть items

Первый рендер списка. `oldKeyed = true` (потому что `prev.length === 0`). Если `allKeyed` — идём в keyed. `oldByKey` пуст, все items падают в `else` branch (создать новые). Работает корректно.

### Один и тот же массив (identity equal)

`signal.value` setter: `Object.is(prev, next)` → return. Reconciler даже не дёргается. Поэтому immutable-style updates (`[...arr, newItem]`) важны — иначе ничего не обновится.

### Key переименовался

```ts
// Render 1: [{ id: 'a' }] → key='a'
// Render 2: [{ id: 'A' }] → key='A'
```

`oldByKey = {a: item}`. Для нового item key='A' → `oldByKey.get('A') === undefined` → создать новый. Старый item с ключом 'a' остался в `oldByKey` → попадёт в stale cleanup → удалится.

То есть **смена ключа = unmount + remount**. Reconciler не пытается "угадать" что это тот же логический item.

### Дубликаты ключей в `prev` или `results`

`warnOnce` дважды (один из oldByKey loop, один из seenNewKeys loop). Но reconciler продолжит работать — `oldByKey.set(k, item)` перезапишет первого, и только последний duplicate с этим ключом получит шанс на reuse. Остальные с тем же ключом окажутся в stale cleanup.

### `nsOf(parent)` для DocumentFragment

```ts
function nsOf(node: Node): string | null {
  return (node as Element).namespaceURI ?? null;
}
```

`DocumentFragment.namespaceURI` undefined → null. Это OK — defaultит к HTML namespace в downstream.

### Custom Element shape change на тот же ключ

```ts
// Render 1: <my-card key={1} />
// Render 2: <my-button key={1} />
```

Same key, разная shape. `else` branch updateItem: dispose + remove + create new. Полный teardown старого CE.

Это правильно — это разные логические компоненты, только id совпал.

## Сводка по поведению

```
                              ┌─ all items have keys, all old items have keys (or empty prev)
                              │
reconcile(parent, marker,     │   ┌────► reconcileKeyed
          prev, results) ────►├───┤
                              │   └────► reconcileIndexed
                              │   ↑
                              └───┘ otherwise (with warning if multi-item)


reconcileKeyed (right-to-left, cursor walking):
  build oldByKey, seenNewKeys
  for i = N-1 .. 0:
    if key matches existing + sameShape:
      updateItem in place
      if not already at right position: moveNodes (uses moveBefore if available)
    else:
      dispose stale-key item if existed
      createItem → insertNodes (DocumentFragment if multi-node)
  dispose all oldByKey leftovers

reconcileIndexed (positional):
  for i = 0 .. N-1:
    if i < prev.length AND sameShape:
      updateItem in place
    else:
      dispose prev[i] if existed
      createItem → insertNodes (in fragment, before marker)
  dispose prev[N..]


updateItem dispatch:
  Template→Template     → commitFromValues on same parts (cheapest, full DOM identity)
  JSX SE root→JSX SE    → dispose parts, [clear if not CE], patchJSX (rootEl preserved)
  JSX Fragment/shape    → dispose + remount in place (position preserved, inner identity lost)
```

## В двух словах

> **Reconciler берёт два списка `Renderable[]` — prev и next — и трансформирует DOM минимальными мутациями: in-place update для совпадающих shape'ов, `moveBefore` для перестановок Custom Element'ов без teardown, DocumentFragment batching для новых вставок, и точечный disposal только для исчезнувших ключей.**
