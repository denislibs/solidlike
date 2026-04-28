---
title: Stage 2 — расширение Core (ref / untrack / context)
date: 2026-04-27
status: design (awaiting review)
parent: 2026-04-26-framework-roadmap-design.md
---

# Stage 2: расширение Core — детальный спек

Stage 2 фреймворка **Flint**. Три примитива поверх готового ядра Stage 1: `ref`, `untrack`, `context` / `provide` / `useContext`. Всё в `@flint/core`; отдельный пакет `@flint/stdlib` не создаётся (после scope-урезки в нём не оказалось содержания, оправдывающего workspace).

## Цель и не-цель

**Цель.** Дать пользователю три примитива, которые невозможно или неудобно реализовать поверх Stage 1:
- `ref` — императивный доступ к DOM-элементу.
- `untrack` — escape hatch для реактивного трекера.
- `context` — DI без prop-drilling, реактивный, через любые Shadow DOM-границы.

**Не входит:**
- `<For>`, `<Show>`, `store()`, `batch()` — отложены. Обоснование:
  - `<Show>` дублирует JS-тернарник; не даёт уникальной семантики на нашем размере приложений.
  - `<For>` ценен на больших списках через per-item реактивный scope, но конфликтует с принципом «мало концепций» и переносит сложность на пользователя; вернёмся, если возникнет реальный кейс (ожидаемо в Stage 5 для async-данных).
  - `store()` — глубокая Proxy-реактивность; сложно, нарушает «прозрачность сигналов»; immutable-обновления через spread покрыли TodoMVC без проблем.
  - `batch()` — наш авто-батчинг через microtask + `Set` уже даёт N→1 коалесценцию для эффектов; явный `batch()` нужен только для редких pull-кейсов (`derived.peek` сразу после записи), которых пока нет.
- Async / `resource()` — Stage 5.
- Роутинг — Stage 3.
- SSR / гидрация — Stage 4.

## Архитектурные решения (зафиксировано в brainstorm)

| Решение | Выбор |
|---|---|
| Местоположение кода | Расширение `@flint/core`. Новый пакет не создаём. |
| `ref` API | `ref<T>()` возвращает `{ current: T \| null }`. Также принимает callback-форму. |
| `ref=` синтаксис | Магический атрибут без префикса (как `key=`). Парсер ядра распознаёт, новый part-kind `'ref'`. В DOM не попадает. |
| `untrack` API | Свободная функция `untrack<T>(fn: () => T): T`. Темпорально сбрасывает `activeTracker`. |
| `context` API | `context<T>(name, defaultValue?)` создаёт токен. `provide` и `useContext` — методы базового `Component`. |
| Default-значение | Опционально. С default → `Signal<T>`. Без default → `Signal<T \| undefined>`. |
| Timing-стратегия | **Bidirectional events.** `provide` можно вызвать в любой момент (constructor, onMount, позже). Consumer всегда работает: изначально получает default, реактивно обновляется при появлении/изменении provider'а. |
| `provide` принимает | `Signal<T>` или обычное `T` (нормализуется в Signal внутри). |
| Несколько провайдеров | Ближайший в цепочке выигрывает (`stopPropagation` на event-handler'е). |

## API-поверхность

### `ref<T>(): RefObject<T>`

```ts
export interface RefObject<T> { current: T | null; }
export type Ref<T> = RefObject<T> | ((el: T | null) => void);

export function ref<T = Element>(): RefObject<T>;
```

**Использование:**

```ts
class SearchBox extends Component {
  static override tagName = 'search-box';
  inputRef = ref<HTMLInputElement>();

  override onMount() { this.inputRef.current?.focus(); }

  protected override render() {
    return html`<input ref=${this.inputRef} type="search">`;
  }
}
```

Callback-форма:

```ts
html`<input ref=${(el) => this.inputEl = el}>`
```

Атрибут `ref` — магический. Парсер ядра распознаёт, удаляет из DOM, создаёт `RefPart`. На mount пишет `current = el` (или `cb(el)`); на unmount — `null` (или `cb(null)`).

### `untrack<T>(fn: () => T): T`

```ts
export function untrack<T>(fn: () => T): T;
```

**Использование:**

```ts
effect(() => {
  if (mode.value === 'live') {
    const dbg = untrack(() => debugValue.value); // прочитали без подписки
    sendTelemetry(dbg);
  }
});

mode.value = 'live';     // эффект перезапустится
debugValue.value = ...;  // эффект НЕ перезапустится
```

Реализация: на время вызова `fn` подменяет модульный `activeTracker = null`; восстанавливает в `finally`. Корректно работает при вложенных `untrack` и при `throw` внутри `fn`.

### `context()` / `provide()` / `useContext()`

```ts
export interface ContextToken<T> {
  readonly _name: string;
  readonly _hasDefault: boolean;
  readonly _default: T | undefined;
}

// Перегруженные сигнатуры для точных типов default'a:
export function context<T>(name: string, defaultValue: T): ContextToken<T>;
export function context<T>(name: string): ContextToken<T | undefined>;

// Методы Component:
declare class Component {
  protected provide<T>(token: ContextToken<T>, value: T | Signal<T>): void;
  protected useContext<T>(token: ContextToken<T>): Signal<T>;
}
```

**Использование:**

```ts
// shared/contexts.ts
export const ThemeContext = context<{ theme: 'light' | 'dark' }>('theme', { theme: 'light' });

// app.ts (provider)
class App extends Component {
  static override tagName = 'app-root';
  theme = signal({ theme: 'dark' as const });

  override onMount() {
    this.provide(ThemeContext, this.theme);
  }

  protected override render() {
    return html`<deep-child></deep-child>`;
  }
}

// deep-child.ts (consumer на любой глубине)
class DeepChild extends Component {
  static override tagName = 'deep-child';
  theme = this.useContext(ThemeContext); // Signal<{theme: 'light' | 'dark'}>

  protected override render() {
    return html`<div class=${() => this.theme.value.theme}>...</div>`;
  }
}
```

**Семантические свойства:**
- Изначально `useContext` возвращает Signal с `defaultValue` (если задано).
- Когда provider регистрируется, consumer переподписывается на provider-signal — обновление распространяется реактивно.
- Если provider обновляет значение signal'a, consumer видит новое значение мгновенно (в рамках микротаска).
- Provider можно переопределить ниже в дереве: ближайший в DOM-цепочке выигрывает.
- Token identity: два `context()` вызова создают разные токены, даже с одинаковым именем. Имя — только для отладки.

## Внутренняя архитектура

### Парсер для `ref=`

В `template.ts`, `walk()`:

```ts
// после определения kind по префиксу:
if (rawName === 'ref') {
  parts.push({ kind: 'ref', path: [...path] });
  toRemove.push(attr.name); // как key=, удаляется из DOM
  continue;
}
```

В `parts.ts`:

```ts
export interface RefPart { kind: 'ref'; node: Element; current: unknown; }

function commitRef(part: RefPart, value: unknown): void {
  // снять предыдущий ref (object → null, callback → cb(null))
  if (part.current && typeof part.current === 'object' && 'current' in (part.current as object)) {
    (part.current as RefObject<unknown>).current = null;
  } else if (typeof part.current === 'function') {
    (part.current as (el: unknown) => void)(null);
  }
  // применить новый
  if (value && typeof value === 'object' && 'current' in (value as object)) {
    (value as RefObject<Element>).current = part.node;
  } else if (typeof value === 'function') {
    (value as (el: Element) => void)(part.node);
  }
  part.current = value;
}
```

`createPartFromMeta` расширяется на `'ref'`. `disposePart` для `RefPart` обнуляет ref, как `commitRef(part, null)`.

### `untrack` в signal.ts

```ts
export function untrack<T>(fn: () => T): T {
  const prev = activeTracker;
  activeTracker = null;
  try { return fn(); } finally { activeTracker = prev; }
}
```

### Bidirectional context

**Файл:** `packages/core/src/context.ts`.

**События:**
- `flint-context-request` — диспатчится consumer'ом на самого себя; `bubbles: true, composed: true`. Provider'ы выше в дереве отлавливают.
- `flint-context-provider-added` — диспатчится provider'ом на `document`. Consumer'ы listen'ят на document; на совпадение токена — re-resolve.

**Component-расширение** (поля и методы):

```ts
private _ctxProviders?: Map<ContextToken<unknown>, Signal<unknown>>;
private _ctxRequestHandler?: EventListener;
private _ctxConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; }>;
private _ctxPendingConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; }>;
private _ctxConsumerDisposers?: Array<() => void>;
private _ctxProviderAddedListener?: EventListener;

protected provide<T>(token: ContextToken<T>, value: T | Signal<T>): void {
  const sig: Signal<T> = isSignal(value) ? (value as Signal<T>) : signal(value as T);
  if (!this._ctxProviders) {
    this._ctxProviders = new Map();
    this._ctxRequestHandler = (e) => this._handleContextRequest(e);
    this.addEventListener('flint-context-request', this._ctxRequestHandler);
  }
  this._ctxProviders.set(token, sig as Signal<unknown>);
  // оповестить уже подключённых consumers (они слушают document):
  document.dispatchEvent(new CustomEvent('flint-context-provider-added', { detail: { token } }));
}

protected useContext<T>(token: ContextToken<T>): Signal<T> {
  const initial = token._hasDefault ? (token._default as T) : (undefined as unknown as T);
  const sig = signal<T>(initial);
  (this._ctxPendingConsumers ??= []).push({ token: token as ContextToken<unknown>, signal: sig as Signal<unknown> });
  return sig;
}

// в connectedCallback (после mount):
private _ctxOnConnect(): void {
  if (this._ctxPendingConsumers) {
    for (const c of this._ctxPendingConsumers) this._tryResolveContext(c.token, c.signal);
    (this._ctxConsumers ??= []).push(...this._ctxPendingConsumers);
    this._ctxPendingConsumers = undefined;
  }
  if (this._ctxConsumers && this._ctxConsumers.length) {
    this._ctxProviderAddedListener = (e) => {
      const ev = e as CustomEvent<{ token: ContextToken<unknown> }>;
      const tok = ev.detail.token;
      for (const c of this._ctxConsumers!) if (c.token === tok) this._tryResolveContext(c.token, c.signal);
    };
    document.addEventListener('flint-context-provider-added', this._ctxProviderAddedListener);
  }
}

// в disconnectedCallback (до прочих cleanup):
private _ctxOnDisconnect(): void {
  if (this._ctxProviderAddedListener) {
    document.removeEventListener('flint-context-provider-added', this._ctxProviderAddedListener);
    this._ctxProviderAddedListener = undefined;
  }
  if (this._ctxConsumerDisposers) for (const d of this._ctxConsumerDisposers.splice(0)) d();
  this._ctxConsumers = undefined;
  this._ctxPendingConsumers = undefined;
  // _ctxProviders сохраняется — если элемент re-attach, провайдер живёт
  // _ctxRequestHandler также можно оставить — он установлен на самом элементе
}

private _handleContextRequest(e: Event): void {
  const ev = e as CustomEvent<{ token: ContextToken<unknown>; respond: (s: Signal<unknown>) => void }>;
  const sig = this._ctxProviders?.get(ev.detail.token);
  if (sig) {
    e.stopPropagation();
    ev.detail.respond(sig);
  }
}

private _tryResolveContext<T>(token: ContextToken<T>, sig: Signal<unknown>): void {
  // снимаем предыдущую подписку, если была
  // (упрощение: пишем по последней; для строгости можно индексировать по token)
  let resolved = false;
  this.dispatchEvent(new CustomEvent('flint-context-request', {
    detail: {
      token,
      respond: (providerSig: Signal<unknown>) => {
        resolved = true;
        sig.value = providerSig.peek();
        const dispose = providerSig.subscribe(v => { sig.value = v; });
        (this._ctxConsumerDisposers ??= []).push(dispose);
      }
    },
    bubbles: true, composed: true
  }));
  if (!resolved && token._hasDefault) sig.value = token._default;
}
```

`Component.connectedCallback` и `disconnectedCallback` вызывают `_ctxOnConnect()`/`_ctxOnDisconnect()` соответственно.

### Корректность по таймингу

| Сценарий | Поведение |
|---|---|
| Provider в `onMount` родителя; consumer в `connectedCallback` ребёнка | Consumer dispatch'ит request → не находит → остаётся на default. Затем родитель в onMount вызывает `provide` → broadcast 'flint-context-provider-added' через document → consumer ловит → re-resolve → подписывается. |
| Provider в constructor родителя | К моменту consumer'a request уже находит provider'а сразу. Default ни разу не используется. |
| Provider обновляет значение (новый signal) | `provide` повторно — broadcast → consumer переподписывается на новый signal. Старая подписка уходит на следующем cleanup. |
| Несколько provider'ов в цепочке | `e.stopPropagation()` на request останавливает всплытие — ближайший выигрывает. Это нативная DOM-семантика. |
| Disconnect consumer | `_ctxOnDisconnect` отписывает от provider-signal'a, удаляет document-listener, очищает массив. |
| Disconnect provider | `_ctxProviders` сохраняется на элементе — если его reconnect'ят, всё работает. Однако consumer'ы, которые остались жить, продолжают видеть последнее значение signal'a (мы НЕ возвращаем их к default). Если хотим возврат к default — это опциональная функциональность; решаем в плане. |

## Структура файлов

```
packages/core/src/
  ref.ts          [новый] export ref()
  context.ts      [новый] export context() + (внутренние event constants)
  signal.ts       [править] добавить export untrack()
  template.ts     [править] парсер распознаёт ref= атрибут
  parts.ts        [править] добавить RefPart, commitRef, расширить commitPart, disposePart
  component.ts    [править] добавить provide/useContext + ctx-lifecycle hooks
  index.ts        [править] добавить exports
  types.ts        — без изменений
  utils.ts        — без изменений
```

## Бюджет размера

**Цель:** core ≤ 7 КБ min+gzip.

Текущий размер: **3.81 КБ**. Прогноз после Stage 2:

| Часть | Размер |
|---|---|
| `ref` (parser-патч + RefPart + ref()) | ~0.20 КБ |
| `untrack` | ~0.05 КБ |
| `context` (token + provide + useContext + Component-расширение) | ~0.70 КБ |
| **Дельта** | **~0.95 КБ** |
| **Итого core** | **~4.76 КБ** (запас 32%) |

## Тестовая стратегия

**Unit-тесты (target +20–25, итого ~120):**

- `test/ref.test.ts` *(новый)*:
  - `ref<T>()` возвращает объект с `{ current: null }`.
  - На mount элемента `ref.current === el`.
  - На unmount `ref.current === null`.
  - Callback-форма: вызывается с элементом и с `null`.
  - `ref` атрибут не появляется в DOM.
  - Re-bind: подмена ref-объекта на другой ref-объект; объект → callback; callback → объект.
  - Disposed после `disposePart`.

- `test/tracking.test.ts` *(расширяем)*:
  - `untrack(() => sig.value)` внутри effect: эффект НЕ перезапускается при изменении sig.
  - Вложенный `untrack` корректно восстанавливает `activeTracker`.
  - `untrack` восстанавливает tracker даже при `throw` внутри fn.

- `test/context.test.ts` *(новый)*:
  - `useContext` без provider: возвращает Signal с default-значением.
  - `useContext` без default и без provider: `Signal<T | undefined>`, value = `undefined`.
  - Provider в `onMount` родителя → consumer в дочернем `onMount`/render: получает значение через bidirectional broadcast.
  - Provider в constructor → consumer находит синхронно при resolve.
  - Изменение provider-signal'a → consumer-signal'a обновляется (реактивно).
  - Несколько провайдеров: ближайший выигрывает.
  - Disconnect consumer: подписки очищены, document-listener удалён.
  - Token identity: разные `context()` создают независимые токены.

**E2E расширение `e2e/todomvc.spec.ts`:**

- При загрузке страницы `<input>` в `<todo-input>` имеет фокус (auto-focus через ref).
- Клик по `<theme-toggle>` меняет `data-theme` на корне или класс — DOM наблюдаемо отличается.

## Пример приложения — расширение TodoMVC

Stage 2 не создаёт новый example; расширяет `examples/todomvc/`:

1. **Auto-focus input через `ref`:**
   ```ts
   class TodoInput extends Component {
     inputRef = ref<HTMLInputElement>();
     override onMount() { this.inputRef.current?.focus(); }
     // в render: <input ref=${this.inputRef} ...>
   }
   ```

2. **`ThemeContext` + `<theme-toggle>`:**
   ```ts
   // contexts.ts
   export const ThemeContext = context<{ theme: 'light' | 'dark' }>('theme', { theme: 'light' });

   // app.ts
   class TodoApp extends Component {
     theme = signal({ theme: 'light' as const });
     override onMount() { this.provide(ThemeContext, this.theme); /* + existing */ }
     render() {
       return html`
         <div data-theme=${() => this.theme.value.theme}>
           <h1>todos</h1>
           <theme-toggle></theme-toggle>
           <todo-input>...</todo-input>
           ...
         </div>`;
     }
   }

   // theme-toggle.ts
   class ThemeToggle extends Component {
     static override tagName = 'theme-toggle';
     theme = this.useContext(ThemeContext);
     toggle() {
       const next = this.theme.value.theme === 'light' ? 'dark' : 'light';
       this.theme.value = { theme: next };
     }
     render() {
       return html`<button @click=${() => this.toggle()}>${() => this.theme.value.theme}</button>`;
     }
   }
   ```
   CSS использует `[data-theme="dark"] :host { ... }` или CSS-переменные на `:host`.

3. **`untrack` в реальном кейсе** — внутри одного из effect-ов в `<theme-toggle>` (например, лог количества переключений без подписки на тему):
   ```ts
   override onMount() {
     this.effect(() => {
       const t = this.theme.value.theme;
       const count = untrack(() => this._counter); // не подписываемся
       console.log(`theme changed ${count} times so far, now ${t}`);
       this._counter++;
     });
   }
   ```

## Открытые вопросы (решаем в плане реализации)

- **Provider unmount поведение.** Когда provider-компонент disconnect'ится: consumer'ы остаются на последнем значении signal'a (потому что мы их не сбрасываем). Стоит ли возвращать к default? Скорее всего да, но требует доп. broadcast-event `flint-context-provider-removed`. Может быть отложено на v0.2.
- **TS-перегрузки `useContext`** для разделения `Signal<T>` (с default) и `Signal<T | undefined>` (без default) — точная сигнатура; решаем в плане.
- **Re-bind ref'a во время жизни** — текущий `commitRef` снимает старый и применяет новый; покрыть тестом.
- **Поведение `provide` при дублирующем токене на одном компоненте** — перезапись или throw? Перезаписываем (broadcast делает re-resolve у consumer'ов).
- **Token equality в `Map`** — обычная объектная identity. Документировать, что токен надо создавать единожды и переиспользовать (в shared module).

## Критерии готовности этапа

1. Все три API реализованы и покрыты unit-тестами (`ref`, `untrack`, `context/provide/useContext`).
2. TodoMVC расширен: auto-focus input + theme-toggle с реактивно-обновляющейся темой.
3. Все Stage 1 тесты (96 unit + 3 e2e) остаются зелёными.
4. Stage 2 тесты добавлены: ~120 unit + расширенный e2e (auto-focus, theme-toggle).
5. Бюджет core ≤ 7 КБ; фактический ожидаемый ~4.7–4.9 КБ.
6. Cross-browser e2e (Chromium + Firefox + WebKit) проходит на расширенном TodoMVC.
7. Roadmap-документ (`2026-04-26-framework-roadmap-design.md`) обновлён: Stage 2 закрыт, отложенные `<For>`/`<Show>`/`store`/`batch` явно помечены.

## Статус выполнения

✅ `ref()`, `untrack()`, `context()/provide()/useContext()` реализованы и покрыты unit-тестами в `packages/core/test/{ref,context,tracking}.test.ts`.

✅ Дополнительно: bidirectional sync для context-signal'ов — consumer writes реактивно пробрасываются в provider-signal (выявлено e2e-тестом theme-toggle и пофикшено в `_tryResolveContext`).

✅ Дополнительно: `CTX_SIGNAL` brand отделяет context-signals от reflection-полей, чтобы probe-механизм reflection (Stage 1) не пытался регистрировать их как атрибуты.

✅ TodoMVC расширен: auto-focus через `ref`, theme-toggle с реактивно-обновляющейся темой через `ThemeContext`.

✅ Все Stage 1 тесты остаются зелёными. Stage 2 добавил +21 unit + 2 e2e; общий счёт: **119 unit + 9 e2e** (3 теста × 3 браузера: Chromium + Firefox + WebKit).

✅ Бюджет core: **4.86 КБ min+gzip** (бюджет 7 КБ).

✅ Cross-browser e2e (Chromium + Firefox + WebKit) проходит на расширенном TodoMVC.
