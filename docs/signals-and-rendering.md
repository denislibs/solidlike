# Flint: реактивность и рендеринг изнутри

Подробный разбор как устроены сигналы и как они в итоге меняют DOM. Два раздела:

1. [Как работают сигналы и трекинг изменений](#1-сигналы-и-трекинг)
2. [Как изменения в сигналах превращаются в DOM-мутации (на примере JSX)](#2-jsx--dom-полный-путь)

---

## 1. Сигналы и трекинг

Файл — `packages/core/src/signal.ts`, ~260 строк.

### Три actor'а

| | `signal()` | `derived()` | `effect()` |
|---|---|---|---|
| Запись | `.value = x` | ❌ (TypeError) | ❌ |
| Чтение | `.value`, `.peek()` | `.value`, `.peek()` | n/a |
| Запуск | по запросу | **лениво** (на читателей) | **eager**, сразу + батчинг через microtask |
| Реакция | не реагирует | реагирует на источники | реагирует на источники |
| Lifecycle | вечный | вечный (пока есть refs) | dispose() → отписки |

### Один общий интерфейс — `Tracker`

```ts
interface Tracker {
  deps: Set<SignalImpl<unknown>>;  // на какие сигналы я подписан
  rerun(): void;                    // что делать при изменении
}
```

Этот интерфейс реализуют **DerivedImpl** и **EffectImpl**. Так что для signal'а они эквивалентны — оба "слушатели" одного типа.

### Глобальное состояние сборки depз — `activeTracker`

```ts
let activeTracker: Tracker | null = null;

function runInTracker(tracker, fn) {
  for (const dep of tracker.deps) dep.trackers.delete(tracker);  // отписаться от старых
  tracker.deps.clear();
  const prev = activeTracker;
  activeTracker = tracker;
  try { return fn(); } finally { activeTracker = prev; }
}
```

Это **классический pattern "context per call stack"**: пока выполняется `fn`, любое `.value` getter'а узнаёт "кто сейчас читает" через эту глобальную переменную. `finally` восстанавливает предыдущий tracker (для вложенных derived/effect).

Перед сборкой — **сначала отписываемся от всех старых deps**. Поэтому каждый rerun даёт **свежий список зависимостей** — если effect перестал читать какой-то сигнал, он от него автоматически отпишется.

### READ: как signal попадает в deps

```ts
get value(): T {
  if (activeTracker) {
    this.trackers.add(activeTracker);              // signal → запоминает читателя
    activeTracker.deps.add(this);                  // читатель → запоминает источник
  }
  return this.current;
}
```

**Симметричная регистрация в обе стороны.** Это важно: при `dispose()` эффекта нужно знать какие signals от него надо отписать (через `deps`), а при write — кого уведомить (через `trackers`).

`peek()` пропускает эту регистрацию — читает без подписки.

### WRITE: как уведомляются слушатели

```ts
set value(next: T) {
  if (this.equals(this.current, next)) return;     // равенство — no-op
  this.current = next;
  for (const cb of [...this.subs]) cb(next);       // subscribe() callbacks
  for (const tracker of [...this.trackers]) tracker.rerun();  // derived/effect
}
```

Два канала уведомления:
- **`subs`** — это явные `.subscribe(cb)` подписчики. Вызываются **синхронно**. Чисто для интеграций (FLIP анимации, persisting, и т.п.).
- **`trackers`** — это `derived`/`effect`. Их `rerun()` ведёт себя по-разному (см. ниже).

`[...this.subs]` создаёт snapshot — если callback во время итерации модифицирует Set (unsubscribe), не поломает iteration.

`equals` по умолчанию `Object.is`. Это значит **identity equality**: новый массив той же формы триггерит уведомление. Для дешёвой "structural" семантики передавай custom equals.

### Derived — ленивая мемоизация

```ts
class DerivedImpl implements Signal<T>, Tracker {
  deps = new Set();        // на что я подписан
  trackers = new Set();    // кто слушает МЕНЯ (другие derived/effect через мой value)
  cached: T;
  dirty = true;
}
```

**Главное:** derived одновременно и Signal (его читают), и Tracker (он сам читает). Это даёт **цепочки**: `derived → derived → effect`.

#### Lazy чтение

```ts
get value() {
  if (activeTracker) {
    this.trackers.add(activeTracker);     // меня кто-то читает — запоминаю
    activeTracker.deps.add(this);
  }
  if (this.dirty) this.recompute();
  return this.cached;
}

private recompute() {
  runInTracker(this, () => { this.cached = this.fn(); });
  this.dirty = false;
}
```

`recompute` — это `runInTracker(this, fn)`. Когда `fn` читает другие сигналы, **я** становлюсь их активным трекером. Я регистрируюсь в их `trackers`, они попадают в мой `deps`.

#### Reaction

```ts
rerun(): void {
  if (this.dirty) return;            // уже грязный — не дёргать дважды
  this.dirty = true;
  for (const cb of [...this.subs]) cb(this.peek());     // peek триггерит recompute
  for (const tracker of [...this.trackers]) tracker.rerun();
}
```

Когда исходник меняется → derived помечается dirty → **синхронно** дёргает свои `trackers` (down-stream derived/effect). Те в свою очередь dirty'ятся. Происходит каскад **синхронных rerun()-вызовов**.

Но! Для effect'ов `rerun()` это просто `schedule(this)` (в microtask) — не выполнение прямо сейчас. То есть синхронная фаза только **отмечает dirty + ставит effect'ы в очередь**, а сами effect'ы fire'ятся через microtask.

### Effect — eager + batched

```ts
class EffectImpl implements Tracker {
  rerun(): void {
    if (this.running) throw new Error('cycle');
    schedule(this);                                       // не runNow — а в очередь
  }
}

const pending = new Set<EffectImpl>();
let scheduled = false;

function schedule(eff) {
  pending.add(eff);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flushEffects);
  }
}

function flushEffects() {
  scheduled = false;
  const batch = [...pending];
  pending.clear();
  for (const eff of batch) eff.runNow();   // (в try/catch)
}
```

Это **батчинг**:
- 100 синхронных `signal.value = ...` подряд → `rerun()` → `schedule()` → `pending.add()` (Set дедупит) → один microtask
- На microtask boundary всё уже сошлось → эффект запускается ОДИН раз, видит финальное состояние всех своих зависимостей

`Set` гарантирует что один и тот же effect не зашедулится дважды в один батч.

### Поток данных целиком — пример

```ts
const a = signal(0);
const b = signal(10);
const sum = derived(() => a.value + b.value);
const dbl = derived(() => sum.value * 2);

effect(() => console.log('dbl:', dbl.value));
// → "dbl: 20"

a.value = 5;
// Sync phase:
//   a.subs ничего, a.trackers = {sum}
//   sum.rerun(): dirty=true, sum.trackers={dbl}, dbl.rerun()
//   dbl.rerun(): dirty=true, dbl.trackers={effect}, effect.rerun()
//   effect.rerun(): schedule(effect) — добавили в pending, ставим microtask
//
// Microtask phase (flushEffects):
//   effect.runNow():
//     runInTracker(effect, fn) — снимаем старые deps, ставим activeTracker = effect
//     fn(): читает dbl.value → dbl был dirty → recompute → читает sum → sum dirty → recompute → читает a, b
//     deps собрались заново: a, b, sum, dbl
//   → "dbl: 30"
```

### Cycle detection — два уровня

#### Sync re-entry (running flag)

```ts
runNow(): void {
  if (this.running) throw new Error('cycle (synchronous re-entry)');
  this.running = true;
  try { runInTracker(this, this.fn); }
  finally { this.running = false; }
}
```

Если `fn` написал в сигнал, который сам читает (`a.value = a.value + 1`), `a.notify` → `effect.rerun` → `schedule()` — но wait, schedule async. Однако `rerun()` сам проверяет `if (this.running) throw` — синхронно ловит self-write.

Поэтому **прямой self-write** падает мгновенно.

#### Mutual cycle (MAX_RERUNS)

A пишет → B'ит rerun → B пишет → A'ит rerun. Каждый по очереди в своём microtask wave. Self-running check не срабатывает — между ними microtask boundary. Нужен другой механизм.

```ts
const liveCounters = new Set<EffectImpl>();

runNow() {
  this.rerunCount++;
  liveCounters.add(this);
  if (this.rerunCount > MAX_RERUNS) throw new Error('re-run limit exceeded');
  ...
}

flushEffects() {
  ...
  if (pending.size === 0) {
    // Каскад полностью утих — все счётчики обнуляем
    for (const eff of liveCounters) eff.rerunCount = 0;
    liveCounters.clear();
  }
}
```

**Каскад утих** = после wave'а `pending` пуст → reset. Если в wave N effectA запустился, его fn записал → effectB запланирован → pending не пуст → счётчики **не** сбрасываются. На wave N+1 effectB → pending пуст? Нет, он запланировал effectA. И т.д.

Через ~100 wave'ов A.rerunCount > MAX_RERUNS → throw. Throw ловится в flushEffects → `console.error`. Цикл порван.

### untrack — escape hatch

```ts
function untrack<T>(fn: () => T): T {
  const prev = activeTracker;
  activeTracker = null;          // ← никакой dep collection
  try { return fn(); } finally { activeTracker = prev; }
}
```

Внутри effect'а хочешь прочитать сигнал **без подписки** на его изменения:

```ts
effect(() => {
  const mode = this.mode.value;          // tracked
  const debug = untrack(() => debugSig.value);  // НЕ tracked
  if (mode === 'live') sendTelemetry(debug);
});
```

Effect перезапустится только при изменении `mode`, не `debug`.

### Тонкости / неочевидное

1. **Lazy derived без читателей не пересчитывается.** Если ты сделал `const d = derived(...)` но никто его не читал — `d.dirty` остаётся `true`. Recompute случится при первом `d.value`. Это значит и `deps` пустые — derived не знает что слушать.

2. **`subscribe()` форсит recompute.** Иначе подписчики не получат уведомлений на изменение источников — derived не зарегистрировался как tracker.

3. **`rerun()` derived'а возвращается рано если `dirty`.** Иначе при множественных одновременных изменениях источников происходила бы повторная работа.

4. **`signal.value` setter с `equals(...)` true → ничего не делает.** Это батчинг "вырожденных" обновлений — экономит трекеры от лишних rerun.

5. **`subs` и `trackers` это `Set` — дедупликация бесплатная.** Один и тот же tracker не зарегистрируется дважды.

6. **`effect()` capture'ит injector** через `setCurrentInjector(owner)` в каждом rerun — асинхронные `inject()` в effect'е резолвятся через "правильный" контекст компонента.

7. **`owned: false`** — effect'ы внутри `parts.ts` не регистрируются в injector cleanup — у них своя цепочка disposal через part. Защита от двойного dispose.

8. **`Set` snapshot через `[...]`** — `for (const cb of [...this.subs]) cb(next)` копирует чтобы итерация не сломалась если callback unsubscribe'ит сам себя.

9. **Throw в effect'е не крашит браузер.** flushEffects ловит, логирует через `console.error`. Cascade прерывается естественно (failing effect не успел записать в signals).

10. **Effect dispose** чистит `deps` (отписывает от signals), `pending` (если был запланирован), `liveCounters` (если есть rerunCount).

---

## 2. JSX → DOM: полный путь

Сигнал сам по себе ничего не пишет в DOM. Между сигналом и реальным `setAttribute` сидит **Part** — маленький объект, владеющий одной точкой DOM и одним effect'ом. Effect — это и есть мост: читает сигнал → пишет в node.

### Пример

```tsx
const count = signal(0);

@Component({ selector: 'my-counter', shadow: 'none' })
class Counter extends FlintElement {
  render() {
    return (
      <div class="card">
        <button onClick={() => count.value++}>+</button>
        <span class={() => count.value > 10 ? 'high' : 'low'}>
          {count}
        </span>
      </div>
    );
  }
}
```

### Шаг 0. TypeScript компилирует JSX в `jsx()` вызовы

В `tsconfig.json`:
```json
"jsx": "react-jsx",
"jsxImportSource": "@flint/core"
```

TS видит `<div class="card">...</div>` и компилирует в:

```ts
import { jsx, jsxs } from '@flint/core/jsx-runtime';

render() {
  return jsxs('div', {
    class: 'card',
    children: [
      jsx('button', {
        onClick: () => count.value++,
        children: '+',
      }),
      jsxs('span', {
        class: () => count.value > 10 ? 'high' : 'low',
        children: count,
      }),
    ],
  });
}
```

`jsx` / `jsxs` — простые фабрики, возвращают объект-описание:

```ts
function jsx(type, props, key) {
  const { children, ...rest } = props;
  return {
    [JSX_NODE]: true,        // brand-символ
    type,                     // 'div', 'button', 'span'
    props: rest,              // class, onClick, и т.д.
    children: children ?? null,
    key,
  };
}
```

**Это plain-объект**, никакого DOM на этом этапе. JSX дерево — это просто описание того, что нужно отрендерить.

### Шаг 1. Component.connectedCallback → render()

Когда браузер встречает `<my-counter>` в DOM, Custom Element апгрейдится, вызывается `connectedCallback`:

```ts
connectedCallback() {
  // ... setup injector, providers
  const rendered = this.render();          // ← возвращает JSXNode (наш plain object)
  this.mounted = jsxRenderer(rendered, this);  // ← передаём в JSX runtime
}
```

`jsxRenderer` — это хук, который JSX runtime регистрирует через `_setJSXRenderer`. То есть `Component` сам не знает что такое JSX — он знает что есть "что-то", умеющее замаунтить возвращённое значение в host-элемент.

### Шаг 2. `mountJSXNode` — рекурсивный обход JSX-дерева

```ts
function mountJSXNode(node, container, namespace = null) {
  // Создаём реальный DOM-элемент
  const el = elementNs
    ? document.createElementNS(elementNs, node.type)
    : document.createElement(node.type);

  const parts = [];

  // Для каждого prop — создать Part
  for (const [propName, value] of Object.entries(node.props)) {
    const part = applyProp(el, propName, value, node.type);
    if (part) parts.push(part);
  }

  // Рекурсивно замаунтить детей внутрь el
  const childResult = mountChildren(node.children, el, childNs);
  parts.push(...childResult.parts);

  container.appendChild(el);
  return { nodes: [el], parts };
}
```

Для нашего примера это создаёт три элемента: `<div>`, `<button>`, `<span>`. И для каждого prop запускает `applyProp`.

### Шаг 3. `applyProp` — куда катить каждый prop

`classifyProp(name, tag)` решает route. Это сердце smart-routing:

```ts
function classifyProp(name, tag): PropRoute {
  if (name === 'ref') return { kind: 'ref', name };
  if (name === 'key' || name === 'children') return { kind: 'ignored', name };

  // onXxx — event listener
  if (name.startsWith('on') && name.length > 2) {
    const rest = name.slice(2);              // 'Click', 'KeyDown', 'ItemAdded'
    const lowered = rest.toLowerCase();
    if (NATIVE_DOM_EVENTS.has(lowered)) {
      return { kind: 'event', name: lowered };  // native: 'click', 'keydown'
    }
    const first = rest[0].toLowerCase() + rest.slice(1);
    return { kind: 'event', name: first };      // custom: 'itemAdded'
  }

  if (name.startsWith('attr:')) return { kind: 'attribute', name: name.slice(5) };
  if (name.startsWith('prop:')) return { kind: 'property',  name: name.slice(5) };

  // Custom Element (tag has dash) → property
  if (tag.includes('-')) return { kind: 'property', name };

  // Standard HTML
  if (PROPERTY_ONLY.has(name)) return { kind: 'property', name };  // 'value', 'checked'
  if (BOOLEAN_ATTRS.has(name)) return { kind: 'boolean',  name };  // 'disabled', 'hidden'
  return { kind: 'attribute', name };                              // 'class', 'id'
}
```

Для нашего примера:
- `class: 'card'` на `<div>` → **attribute**
- `onClick: fn` на `<button>` → **event** name='click'
- `class: () => ...` на `<span>` → **attribute** (thunk будет обёрнут в effect)

`applyProp` для каждого создаёт part:

```ts
function applyProp(el, propName, value, tag): Part | null {
  const route = classifyProp(propName, tag);
  switch (route.kind) {
    case 'event': {
      const part: EventPart = { kind: 'event', node: el, name: route.name, ... };
      commitPart(part, value);    // вызовет commitEvent внутри
      return part;
    }
    case 'attribute': {
      const part: AttributePart = { kind: 'attribute', node: el, name: route.name, ... };
      commitPart(part, value);    // вызовет commitAttribute → reactive
      return part;
    }
    case 'boolean':  { /* ... commitBoolean */ }
    case 'property': { /* ... commitProperty */ }
    case 'ref':      { /* ... commitRef */ }
    case 'ignored':  return null;
  }
}
```

**Это те же Part-объекты что и в template-пути.** Дальше всё реактивное поведение идёт через общий `parts.ts`.

### Шаг 4. `commitAttribute` для thunk class

```ts
function commitAttribute(part, value) {
  if (part.name === 'ref') { commitRef(part, value); return; }
  reactive(part, value, (raw) => {
    const str = raw == null || raw === false ? null : String(raw);
    if (str === null) part.node.removeAttribute(part.name);
    else part.node.setAttribute(part.name, str);
    part.current = raw;
  });
}

function reactive(part, value, write) {
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }

  if (isSignal(value)) {
    part.cleanup = effect(() => write(value.value));     // signal — оборачиваем
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => write(value()));          // thunk — тоже
    return;
  }
  write(value);                                           // статика — пишем сразу
}
```

Для нашего `<span class={() => count.value > 10 ? 'high' : 'low'}>`:

1. `value` — функция → попадаем в thunk-ветку
2. Создаётся `effect(() => write(value()))`
3. **Effect.constructor вызывает runNow** → `runInTracker(effect, fn)`:
   - `activeTracker = effect`
   - вызывает `value()` → `count.value > 10 ? ...`
   - `count.value` getter: `activeTracker !== null` → **`count.trackers.add(effect)`** + **`effect.deps.add(count)`** → возвращает 0
   - `value()` возвращает `'low'`
   - `write('low')` → `span.setAttribute('class', 'low')`. **DOM написан.**
   - `activeTracker = null`
4. `part.cleanup = () => effect.dispose()`

`effect` теперь "подписан" на `count` — когда `count.value` изменится, effect.rerun() → schedule → microtask → write('high'|'low').

### Шаг 5. `commitChild` для `{count}` — signal как children

`<span>{count}</span>` — count это Signal. children Array: `[count]`. Внутри `mountChildren`:

```ts
function mountChild(value, container) {
  if (isJSXNode(value))           { /* рекурсивный mountJSXNode */ }
  if (isTemplateResult(value))    { /* делегирование template mount */ }
  if (isSignal(value) || typeof value === 'function') {
    const marker = document.createComment('jsx');
    container.appendChild(marker);
    const part: ChildPart = {
      kind: 'child', node: marker, mounted: [], holeIndex: 0, current: undefined,
    };
    commitPart(part, value);           // ← запускает commitChild → reactive → effect
    return { nodes: [marker, ...part.mounted], parts: [part] };
  }
  // primitive → text node
}
```

Comment-маркер `<!--jsx-->` ставится в `<span>`. Затем `commitPart(part, count)`:

```ts
function commitChild(part, value) {
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  if (isSignal(value)) {
    part.cleanup = effect(() => writeChild(part, value.value));
    return;
  }
  // ...
}

function writeChild(part, raw) {
  for (const n of part.mounted) n.remove();          // снести старый контент
  part.mounted = [];

  if (raw == null || raw === false || raw === true) return;
  if (raw instanceof Node)          { /* insert raw */ }
  else if (isTemplateResult(raw))   { /* вложенный template */ }
  else if (jsxMaterializer && ...)  { /* JSX внутри slot */ }
  else {
    const text = document.createTextNode(String(raw));
    part.node.parentNode.insertBefore(text, part.node);     // insert ПЕРЕД маркером
    part.mounted = [text];
  }
}
```

Initial effect.runNow:
- `runInTracker(effect, fn)`
- `value.value` getter — **`count.trackers.add(effect)`** + **`effect.deps.add(count)`** — возвращает 0
- `writeChild(part, 0)` → создаёт `text="0"` и вставляет перед маркером

DOM после mount:

```html
<my-counter>
  <div class="card">
    <button>+</button>
    <span class="low"><!--jsx-->0</span>
  </div>
</my-counter>
```

Parts (живут на инстансе компонента):
```
[
  AttributePart{div, name:'class'}              # 'class="card"' — статика, нет effect
  EventPart    {button, name:'click'}           # listener attached
  ChildPart    {textNode '+' marker}            # статичный текст внутри button — без effect
  AttributePart{span, name:'class', cleanup:eA} # thunk → effect A
  ChildPart    {marker '<!--jsx-->', cleanup:eB}# signal → effect B, mounted:[text "0"]
]

count.trackers = { effectA, effectB }
effectA.deps = { count }
effectB.deps = { count }
```

### Шаг 6. Клик: `count.value++`

Пользователь нажал кнопку. Listener `() => count.value++` стрельнул.

```ts
count.value++  // эквивалентно count.value = count.value + 1 = 1
```

`SignalImpl.value` setter:
```ts
set value(next) {
  if (this.equals(this.current, next)) return;     // 0 vs 1 — не равны
  this.current = 1;
  for (const cb of [...this.subs]) cb(1);          // subs пусто
  for (const tracker of [...this.trackers]) tracker.rerun();   // {A, B}
}
```

Каждый tracker:
- `effectA.rerun()` → `if (running) throw` (нет) → **`schedule(this)`** → pending = {A}, queueMicrotask(flushEffects)
- `effectB.rerun()` → `schedule(this)` → pending = {A, B}

setter возвращается. Listener возвращается. **DOM ещё не изменился** — мы в синхронной фазе.

### Шаг 7. Microtask: `flushEffects`

```ts
function flushEffects() {
  scheduled = false;
  const batch = [...pending];          // [A, B]
  pending.clear();
  for (const eff of batch) {
    try { eff.runNow(); }
    catch (err) { console.error(...); }
  }
  if (pending.size === 0) {
    for (const eff of liveCounters) eff.rerunCount = 0;
    liveCounters.clear();
  }
}
```

**A.runNow:**
- rerunCount = 1, liveCounters = {A}
- `runInTracker(A, fn)`:
  - снимает A из старых deps (`count.trackers.delete(A)`), очищает A.deps
  - activeTracker = A
  - `fn() = write(value())` → `value()` = `() => count.value > 10 ? 'high' : 'low'`
  - читает `count.value` → A снова в trackers, count снова в deps
  - возвращает `'low'` (1 ≤ 10)
  - `write('low')` → **`span.setAttribute('class', 'low')`** — ничего не изменилось визуально, но DOM-операция всё равно произошла
- activeTracker = null

**B.runNow:**
- rerunCount = 1
- `runInTracker(B, fn)`:
  - activeTracker = B
  - `fn = () => writeChild(part, value.value)` где value = count
  - читает `count.value` = 1
  - `writeChild(part, 1)`:
    - удаляет старый text "0"
    - создаёт text "1"
    - `parentNode.insertBefore(text, marker)` — вставляет перед маркером
    - **DOM: `<span class="low"><!--jsx-->1</span>`**

После batch: pending = {} → reset rerunCounters → cycle settled.

**Браузер на следующей frame перерендерит экран → видим "1".**

### Полный flow одной строкой

```
JSX-литерал → TS compile → jsx() factory → JSXNode плэйн-объект →
  mountJSXNode → applyProp → classifyProp → commit<Kind> → reactive() →
    effect() → runNow → runInTracker → fn() читает signal.value →
      signal.trackers.add(effect) + write(value) → setAttribute/textContent/...

signal.value = X →
  trackers.forEach(tracker.rerun) →
    effect.schedule → pending.add → queueMicrotask →
      flushEffects → effect.runNow → fn() → write() →
        setAttribute / insertBefore / toggleAttribute → DOM меняется
```

### Что особенного в JSX vs template

| | Template `html\`\`` | JSX `<div/>` |
|---|---|---|
| Описание | TemplateResult{strings, values} | JSXNode{type, props, children} |
| Парсинг | `<template>.innerHTML` + walker, маркеры | Не нужен — структура уже типизирована |
| Кэш | Yes (по strings identity) | Нет (каждый render — новые JSXNode'ы) |
| Создание DOM | `importNode` фрагмента | `createElement` рекурсивно |
| Привязка values | По holeIndex из values[] | По property name из props{} |
| Smart-routing | По префиксу (`.`, `?`, `@`) | Через `classifyProp` (heuristic) |
| Parts | Те же 5 видов | Те же 5 видов |
| `commit<Kind>` | Те же функции | Те же функции |
| Reactive `effect()` | Тот же | Тот же |
| Cleanup | Тот же `disposePart` | Тот же `disposePart` |

**JSX и template сходятся в `parts.ts`.** Это один реактивный движок с двумя front-end'ами.

### Особый case: вложенный JSX внутри template и наоборот

`` html`<div>${jsx('span', ...)}</div>` `` — template parser ставит маркер `<!--m0-->`. При commit ChildPart видит value=JSXNode → проверяет `jsxMaterializer` (хук зарегистрированный JSX runtime'ом при импорте) → materializer возвращает `{ fragment, nodes, parts }` → вставляем фрагмент перед маркером, складываем sub-parts в `part.subParts` для cleanup.

`` <div>{html`<span>...`}</div> `` (JSX с template-child) — `mountChild` видит `isTemplateResult` → делегирует в `template.mount(container, value)` → результирующие parts добавляются в общий список.

**Можно смешивать как угодно. Один компонент может в render() возвращать template, другой JSX, дети могут быть смешаны — всё едет через одни и те же Part-объекты.**

---

## Сводка по слоям

| Слой | Что делает | Когда |
|------|-----------|-------|
| TS compile | JSX-литерал → `jsx()` factory calls | build-time |
| `jsx()`, `jsxs()`, `jsxDEV()` | возвращают JSXNode plain object | каждый render |
| `Component.render()` | возвращает JSXNode (или TemplateResult) | каждый mount |
| `_setJSXRenderer` хук | вызывается из `Component.connectedCallback` | при первом подключении |
| `mountJSXNode` | рекурсивный обход, `createElement` каждого узла | каждый mount |
| `applyProp` → `classifyProp` | роутинг prop'а на event/attribute/property/boolean/ref | для каждого prop |
| `commit<Kind>` → `reactive()` | оборачивает значение в `effect()` если signal/thunk | при создании Part |
| `effect(fn)` body | читает `signal.value` → подписка через `activeTracker` | при каждом run |
| `signal.value = X` setter | sync уведомляет `trackers` | при записи |
| `effect.rerun` → `schedule` | ставит в `pending` Set | sync, дедуп |
| microtask `flushEffects` | гоняет batch effect'ов через try/catch | следующий microtask |
| effect body снова: write callback | финальный DOM-write | в batch'e |
| `disposePart` | отписка effect'а от signals, removeEventListener, etc | unmount |

В одну строку:

> **сигнал → `trackers` Set → effect.schedule → microtask → effect.runNow → commit-write-callback → `setAttribute` / `textContent` / `.value` / `toggleAttribute`**.
