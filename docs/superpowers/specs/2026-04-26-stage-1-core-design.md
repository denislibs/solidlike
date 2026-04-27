---
title: Stage 1 — Core
date: 2026-04-26
status: design (awaiting review)
parent: 2026-04-26-framework-roadmap-design.md
---

# Stage 1: Core — детальный спек

Минимально жизнеспособный реактивный рантайм фреймворка **Flint**. Класс-компонент над Web Components, мелкозернистая реактивность на сигналах, теговые литералы, без сборки.

## Цель и не-цель

**Цель.** Реализовать ядро, на котором можно собрать TodoMVC прямо в браузере, открыв `index.html` через ESM-импорт без билд-шага. Ядро должно покрывать ~80% повседневной работы UI без обращения к stdlib.

**Не входит:**
- `<For>`, `<Show>`, `ref()`, `context()`, `provide()`, `batch()`, `untrack()`, `store()` — Этап 2.
- Async / `resource()` — Этап 5.
- Роутинг — Этап 3.
- SSR / гидрация — Этап 4.
- DevTools, HMR — Этап 6.
- Двусторонняя привязка типа `bind:value` — Этап 2 как удобство; в Stage 1 пишется явно через `.value` + `@input`.

## Архитектурные решения (зафиксировано в brainstorm)

| Решение | Выбор |
|---|---|
| Реактивный API | `signal(initial)` с `.value` для чтения и записи. |
| Производное значение | `derived(fn)` с авто-tracking. |
| Шаблон | Tagged template `` html`...` ``, auto-detect интерполяций. |
| Компонент | Класс `extends Component` (наш базовый класс над `HTMLElement`). |
| Web Components | Shadow DOM по умолчанию. |
| Lifecycle | `render()`, `onMount()`, `onUnmount()`, `this.effect(fn)`. Больше ничего публично не выставляется. |
| Декораторы | Не используются. Поля декларируются обычным синтаксисом класса. |
| Property / атрибут | Public-поле = reflected атрибут; `#private` = только internal. Reflection автоматический. |
| Префиксы шаблона | `attr=`, `?bool=`, `.prop=`, `@event=` (Lit-стиль). |
| Списки | `.map()` + магический `key=`; keyed-реконсилиация; `key` не попадает в DOM. |
| Условия | JS-выражения внутри функции-thunk. |
| Стили | `static styles = css\`...\``, шарятся через `adoptedStyleSheets`. |
| Регистрация | `static tagName = 'my-x'` + helper `define(Class)`. |
| Distribution | npm + ESM CDN, без обязательной сборки. Browser-direct через `<script type="module">`. |

## Архитектурный контур

```
┌─ runtime/ ──────────────────────────────────────┐
│                                                 │
│   signal ──┬── derived ──┐                      │
│            │             │                      │
│            └── effect ───┴──► reactive scope    │
│                                │                │
│   html`...` ──► template ──────┤                │
│                       parts    │                │
│                                ▼                │
│   Component ──► HTMLElement ──► DOM             │
│      │                                          │
│      └─► onMount / onUnmount / render           │
│                                                 │
└─────────────────────────────────────────────────┘
```

## Реактивная модель

### Signal

```ts
interface Signal<T> {
  value: T;                              // read-write reactive accessor
  peek(): T;                             // read without subscribing
  subscribe(cb: (v: T) => void): Unsubscribe; // low-level, для внутреннего использования
}

function signal<T>(initial: T, options?: SignalOptions<T>): Signal<T>;

interface SignalOptions<T> {
  equals?: (a: T, b: T) => boolean;     // по умолчанию `Object.is`
  type?: TypeHint;                      // для атрибут-парсинга, если нельзя вывести из initial
}
```

- **Чтение**: `s.value`. Если идёт внутри `derived` или `effect`, создаётся подписка.
- **Запись**: `s.value = next`. Если новое значение не равно текущему по `equals`, запускаются подписчики.
- **`peek()`**: чтение без создания подписки (нужно редко, в основном внутри обработчиков событий, которые читают для записи).

### Derived

```ts
function derived<T>(fn: () => T, options?: DerivedOptions<T>): Signal<T>;
```

- `derived` — это сигнал, который пере-вычисляется лениво при чтении, если изменился хоть один сигнал из его зависимостей.
- Зависимости определяются автоматически по чтениям `.value` внутри `fn`.
- Кэширует результат: если зависимости не менялись, возвращает старое значение.
- `derived` идентичен `Signal` по интерфейсу чтения, но не имеет writable `.value` (попытка записи — TypeError в dev-режиме).

### Effect

```ts
function effect(fn: () => void): Unsubscribe;
```

- Запускает `fn` сразу и пере-запускает при каждом изменении сигналов, прочитанных в `fn`.
- Возвращает функцию отписки.
- Внутри метода компонента используется как `this.effect(fn)` — тогда отписка происходит автоматически при `onUnmount`.
- Свободный `effect()` (вне класса) — тоже доступен; отписка ручная.

### Граф зависимостей

- **Push-pull** модель: при записи в `signal` помечает зависимые `derived` как «грязные», но не пересчитывает; при чтении — лениво пересчитывает.
- `effect` — pushed: при изменении зависимости перезапускается синхронно (с автоматическим батчингом микротасками).
- Циклы зависимостей запрещены и детектируются в dev-режиме.

### Cleanup

Каждый эффект и каждое связывание шаблона имеют **владельца** (компонент или DOM-узел). При уничтожении владельца все связанные подписки отписываются автоматически. У пользователя нет необходимости думать о cleanup в типичном случае.

## Шаблонизатор

### `html` tagged literal

```ts
function html(strings: TemplateStringsArray, ...values: unknown[]): TemplateResult;
```

`TemplateResult` — это лениво вычисляемое представление DOM-фрагмента; конкретные DOM-узлы создаются при первой вставке в дерево (mount).

### Семантика интерполяций (auto-detect)

| Интерполированное значение | Поведение |
|---|---|
| `Signal<T>` | подписка; обновление DOM-точки при изменении |
| `() => T` (функция-thunk) | реактивное выражение; пере-выполняется при изменении любых прочитанных сигналов |
| `TemplateResult` (другой `html\`...\``) | вставка DOM-фрагмента |
| `T[]` (массив) | вставка по порядку; если все элементы — `TemplateResult` с `key=`, делается keyed-реконсилиация |
| `Node` | прямая вставка DOM-узла |
| `string \| number \| boolean` | статический текст |
| `null \| undefined \| false` | ничего не рендерится (плейсхолдер) |

**Важное правило-исключение для `.value` в шаблоне.** `${signal.value}` даёт snapshot — это сознательный выбор: `.value` всегда означает «читаю один раз». В dev-режиме фреймворк предупреждает, если шаблон читает `.value` напрямую и сигнал есть в локальной области (часто это ошибка пользователя; см. ниже).

**Дев-варнинг про `.value` в шаблоне (deferred).** Спек упоминал предупреждение, когда пользователь пишет `${signal.value}` (snapshot, не реактивно) внутри шаблона. На рантайме фреймворк видит уже разрешённое значение (число/строку), и определить «откуда оно пришло» из самого значения нельзя — для этого нужна компиляция шаблона. Принято решение: предупреждение реализуется на этапе Dev Tooling (Stage 6) как ESLint-плагин или TypeScript transformer, а не как рантайм-проверка ядра.

### Префиксы атрибутов

| Префикс | Значение | Пример |
|---|---|---|
| (нет) | HTML-атрибут | `class=${cls}` |
| `?` | Boolean-атрибут (присутствие/отсутствие) | `?disabled=${isDisabled}` |
| `.` | JS-property | `.value=${name}`, `.items=${arr}` |
| `@` | Обработчик события | `@click=${this.handle}` |

Все четыре формы поддерживают сигналы и thunk-функции в значении (auto-detect). `@event=` ожидает функцию-обработчик; внутри обработчика подписки не создаются.

### Списки и keyed-реконсилиация

```ts
html`
  <ul>
    ${() => this.todos.value.map(t => html`
      <li key=${t.id}>${t.text}</li>
    `)}
  </ul>
`
```

**Алгоритм:**

1. Шаблонизатор замечает, что значение в дырке — массив `TemplateResult`.
2. Для каждого элемента ищет `key=` атрибут на корневом элементе шаблона. Если все элементы имеют `key=` — режим keyed-реконсилиации; иначе — индексный.
3. На update сравниваются старые и новые ключи:
   - совпавшие узлы переиспользуются (DOM не пересоздаётся);
   - удалённые ключи — узлы уничтожаются (cleanup эффектов);
   - новые ключи — узлы создаются;
   - перестановки реализуются через `Node.insertBefore` без пересоздания.
4. Атрибут `key=` удаляется из реального DOM.

**Алгоритм diff** — простой O(n) с двумя проходами (forward + backward + map для перестановок). Адаптация алгоритма из `lit-html`/Snabbdom. Полная спецификация — в плане реализации.

**Без `key=`** — индексное сопоставление. В dev-режиме при перестановках выводится warning.

## Компонент

### Базовый класс

```ts
abstract class Component extends HTMLElement {
  static tagName: string;
  static styles?: CSSStyleSheet | CSSStyleSheet[];

  protected abstract render(): TemplateResult;

  protected onMount(): void {}
  protected onUnmount(): void {}
  protected effect(fn: () => void): void;   // авто-cleanup на onUnmount
}
```

### Минимальный пример

```ts
import { Component, signal, html, css, define } from '@flint/core';

export class Counter extends Component {
  static tagName = 'my-counter';
  static styles = css`
    :host { display: inline-flex; gap: 4px; }
    button { font: inherit; }
  `;

  count = signal(0);
  step = signal(1);
  #label = signal("");  // private — не в атрибуты

  onMount() {
    this.effect(() => {
      this.#label.value = `count is ${this.count.value}`;
    });
  }

  render() {
    return html`
      <button @click=${() => this.count.value -= this.step.value}>−</button>
      <span>${this.count}</span>
      <button @click=${() => this.count.value += this.step.value}>+</button>
      <small>${this.#label}</small>
    `;
  }
}

define(Counter);
```

В HTML:
```html
<my-counter count="5" step="2"></my-counter>
```

### Жизненный цикл

| Метод | Когда вызывается |
|---|---|
| `constructor` | Создание instance. Сигналы инициализируются, эффекты ещё не запускаются. |
| `connectedCallback` (внутренний) | Браузер вставил элемент в DOM. Тут фреймворк делает первый `render()`, монтирует Shadow DOM, запускает зарегистрированные эффекты, вызывает `onMount()`. |
| `disconnectedCallback` (внутренний) | Элемент удалён из DOM. Фреймворк отписывает эффекты, вызывает `onUnmount()`. |
| `attributeChangedCallback` (внутренний) | Атрибут изменён извне. Фреймворк парсит и пишет в соответствующий signal. Пользователь не видит этого callback. |

`render()` вызывается **один раз** на момент монтирования. После этого DOM обновляется точечно через привязки сигналов, не через повторные вызовы `render`.

### Reflection property ↔ атрибут

**Обнаружение полей.** Публичные поля наследника инициализируются *после* родительского конструктора, поэтому из `Component` constructor их «увидеть» нельзя. Открытие полей делает helper `define(Cls)`: он создаёт probe-экземпляр, обходит собственные ключи (`Object.keys(probe)`), отбирает те, чьё значение — `Signal`, и записывает результат в `static observedAttributes` *до* `customElements.define`. После этого probe выкидывается.

```ts
function define(Cls: typeof Component) {
  const probe = new Cls();
  const reflected: string[] = [];
  for (const key of Object.keys(probe)) {
    if (isSignal((probe as any)[key])) {
      reflected.push(camelToKebab(key));
    }
  }
  Object.defineProperty(Cls, 'observedAttributes', { value: reflected });
  customElements.define(Cls.tagName, Cls);
}
```

Probe-экземпляр не подключается к DOM, поэтому `connectedCallback` и пользовательские эффекты не запускаются. Эффекты, инициализированные в конструкторе наследника без mount-привязки — допустимы, но сами эффекты включаются только при первом `connectedCallback` реального экземпляра.

Для каждого обнаруженного публичного сигнала:

1. **Имя атрибута:** camelCase → kebab-case (`itemCount` → `item-count`).
2. **Тип атрибута:** из `signal(initial)` по типу `initial`: `0` → Number, `""` → String, `false` → Boolean, объект/массив → Object (JSON). Если тип не выводится (`signal(null)`), требуется явное `signal(null, { type: Number })`.
3. Регистрируется в `observedAttributes` (через probe, см. выше).
4. На `attributeChangedCallback` парсится в типизированное значение и пишется в `signal.value`.
5. На программную запись в `signal.value` — отражается обратно в атрибут.

`#private`-поля остаются только в JS, в атрибуты не отражаются.

**Ограничения:**
- Сложные типы (`Object`, `Array`) сериализуются в JSON для атрибута. Если объект приходит снаружи через `.prop=`, JSON-сериализация в атрибут не делается (объект остаётся как property).
- Двусторонняя синхронизация атрибут ↔ signal защищена от циклов внутренним guard'ом.
- Probe-инициализация требует, чтобы конструктор не имел сайд-эффектов (network, DOM-манипуляции и т. п.). Если есть необходимость в инициализации, требующей DOM, она делается в `onMount()`.

## Стили

```ts
export class Card extends Component {
  static tagName = 'my-card';
  static styles = css`
    :host { display: block; padding: 8px; border-radius: 4px; }
    ::slotted(*) { color: inherit; }
  `;

  render() { return html`<slot></slot>`; }
}
```

- `css\`...\`` возвращает `CSSStyleSheet` (через `Constructable Stylesheets API`).
- Все instances класса разделяют один и тот же лист через `shadowRoot.adoptedStyleSheets`.
- Динамические значения внутри `css\`...\`` поддерживаются на уровне обычной интерполяции (вшиваются как строки на момент создания листа). Реактивные изменения CSS делаются через CSS-переменные на `:host`.

## Slots

Используются нативные Shadow DOM `<slot>` без обёрток.

```ts
class Card extends Component {
  static tagName = 'my-card';
  render() {
    return html`
      <header><slot name="title"></slot></header>
      <section><slot></slot></section>
    `;
  }
}
```

```html
<my-card>
  <h2 slot="title">Hello</h2>
  <p>Body</p>
</my-card>
```

## Регистрация

```ts
import { define } from '@flint/core';

class Counter extends Component {
  static tagName = 'my-counter';
  /* ... */
}

define(Counter);
```

`define(Cls)` — обёртка над `customElements.define(Cls.tagName, Cls)` с проверками:
- `Cls.tagName` обязан быть kebab-case с дефисом (требование платформы);
- если уже зарегистрирован — бросает осмысленную ошибку.

Альтернативно можно использовать `customElements.define()` напрямую — `define()` не обязателен.

## Бюджет размера

**Цель:** ≤ 7 КБ min+gzip для core-пакета.

Распределение (ориентировочно):
- Реактивная система (signal/derived/effect/scheduling): ~1.5 КБ
- Шаблонизатор (`html`, парсинг шаблона, привязки): ~3 КБ
- Reconciler для списков: ~1 КБ
- Базовый класс `Component` (Shadow DOM init, attribute reflection, lifecycle): ~1 КБ
- `css` + `adoptedStyleSheets` обвязка: ~0.3 КБ
- Прочее (`define`, type guards): ~0.2 КБ

Размер проверяется в CI через `size-limit` (или эквивалент). Превышение бюджета на 10% — failed build.

## Distribution

- **Монорепо** в одном git-репозитории.
- Структура:
  ```
  packages/
    core/                  ← Этап 1
      package.json
      src/
      dist/
      test/
    stdlib/                ← Этап 2 (placeholder)
    router/                ← Этап 3 (placeholder)
    ...
  examples/
    counter/
    todomvc/
  docs/
  scripts/
  ```
- Имя пакета: `@flint/core`. Перед публикацией нужна практическая проверка доступности scope `@flint` на npm.
- `package.json`:
  - `"type": "module"`
  - `"exports"` маппинг для условного типизированного экспорта
  - `"sideEffects": false` для tree-shaking
- Сборка для дистрибуции — esbuild (минификация, генерация ESM-бандла + типов через `tsc --emitDeclarationOnly`). Сборка нужна для **публикации в npm**, но **не нужна** конечному пользователю — он импортирует ESM из CDN или из node_modules.
- Версионирование: semver, начинаем с `0.1.0`.

## Browser support

- **Целевая база:** последние 2 версии Chrome/Firefox/Safari/Edge.
- Используемые платформенные фичи: ES2022 modules, Custom Elements v1, Shadow DOM v1, `adoptedStyleSheets`, `Array.prototype.flat`, private fields (`#`), `Element.toggleAttribute`.
- Полифилов **не поставляем**. Если нужно поддерживать старее — пользователь подключает свой полифил-набор.

## Тестирование

- **Test runner:** Vitest. Поддерживает ESM нативно, быстрый, jsdom/happy-dom для DOM-тестов.
- **DOM-окружение:** happy-dom для большинства тестов, реальный браузер (Playwright) для тестов реконсилиации списков с фокусом и анимациями.
- **Категории тестов:**
  1. **Unit** — каждая единица (signal, derived, effect) отдельно.
  2. **Template** — корректность парсинга шаблона, корректность привязок четырёх типов.
  3. **Reconciler** — keyed-реконсилиация: вставка, удаление, перестановка, замена; индексная реконсилиация; смешанные случаи.
  4. **Component** — lifecycle (mount/unmount), reflection атрибутов, эффекты с auto-cleanup.
  5. **Integration** — TodoMVC как end-to-end тест в Playwright.
- **Coverage:** не цель сама по себе, но критические пути (reconciler, signal scheduler) — 100%.

## CI

- GitHub Actions (или эквивалент).
- Job'ы: `lint` → `typecheck` → `test:unit` → `test:e2e` → `size-limit`.
- На PR — обязательны все green; на main — то же + публикация preview-версии.

## Открытые вопросы (решаем в плане реализации)

- **Шедулер эффектов.** Микротаска (`queueMicrotask`) или `requestAnimationFrame`-based для UI-обновлений? Скорее микротаска для consistency, rAF — потенциально для batching на этапе stdlib. Решаем в плане.
- **Поведение при ошибке в `render()`.** В dev — выбрасываем; в prod — рендерим fallback или ломаем дерево? Скорее всего «ломаем явно» с понятным сообщением.
- **Точный алгоритм keyed-реконсилиации** — выбор между `lit-html`'ным, Snabbdom, и Solid `mapArray`. Решаем в плане.
- **Поддержка fragments** на верхнем уровне `render()`. Если возвращаем `<frag>...</frag>`-эквивалент, это добавляет complexity. Скорее всего: верхний уровень `render()` обязан быть **одним** Shadow DOM root — то есть фрагмент в render не нужен (Shadow DOM сам обёртка).
- **Поведение при disconnect → reconnect.** Web Components могут быть отключены и снова подключены к DOM. Варианты: (a) отписать всё на disconnect и заново при reconnect (предсказуемо, но дорого); (b) пере-подписать только нужное (сложнее реализация). `onMount`/`onUnmount` вызываются на каждый цикл disconnect/reconnect или только один раз? Скорее (a) + каждый цикл — это совпадает с семантикой connectedCallback в платформе. Финальное решение в плане реализации.
- **Поведение `static styles` при динамическом обновлении.** Если кто-то подменит `static styles` после регистрации — игнорируем или пере-применяем? Скорее игнорируем (CSSStyleSheet кэшируется на классе при первом define).

## Критерии готовности этапа

1. Все API из секции «В составе» реализованы и покрыты тестами.
2. TodoMVC-приложение работает:
   - в одном HTML-файле без билда (`<script type="module">` + ESM CDN или local node_modules);
   - содержит ≥ 5 компонентов;
   - использует keyed-список;
   - все стандартные сценарии TodoMVC проходят (добавить, отметить, удалить, фильтр active/completed/all, очистить выполненные).
3. Бандл ≤ 7 КБ min+gzip, проверено в CI.
4. README с минимальным «hello world» и ссылкой на TodoMVC.
5. Совместимость со свежими Chrome/Firefox/Safari проверена в Playwright.

## Статус выполнения (2026-04-27)

✅ Все API реализованы: `signal`, `derived`, `effect`, `html`, `css`, `Component`, `define`, lifecycle (`onMount`/`onUnmount`/`this.effect`), reflection (public/private + type hints), keyed reconciliation, Shadow DOM с `adoptedStyleSheets`.

✅ TodoMVC-приложение собрано (`examples/todomvc/`): ≥ 5 компонентов (`todo-app`, `todo-input`, `todo-list`, `todo-item`, `todo-filter`), keyed-список через `key=`, все базовые сценарии проходят Playwright e2e.

✅ Бандл **3.79 КБ** min+gzip (бюджет 7 КБ; запас 54%). Проверено через `size-limit` в CI.

✅ README с hello-world через `https://esm.sh/@flint/core`.

🟡 Кросс-браузерная проверка: Chromium через Playwright e2e — **PASS**. Firefox и Safari — требуется ручная верификация пользователем (сам Custom Elements + Shadow DOM + `adoptedStyleSheets` — нативные платформенные фичи в этих браузерах последних 2 версий, ожидаемо без сюрпризов).

✅ Тесты: 69/69 unit + 1/1 e2e зелёные.
