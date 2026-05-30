---
title: JSX
description: Дефолтный синтаксис Flint — type-safe пропсы, compile-time проверки, IDE autocomplete. Side-by-side с tagged templates для каждого паттерна.
---

Flint поддерживает два взаимозаменяемых синтаксиса — JSX рекомендуется как дефолт для типизированных проектов, tagged templates остаются для zero-build:

```ts
// JSX — дефолт, полная type-safety на каждый prop
render() { return <button onClick={this.inc}>{this.count}</button>; }

// Tagged template — альтернатива, не нужна сборка
render() { return html`<button @click=${this.inc}>${this.count}</button>`; }
```

Оба идут через **один и тот же** реактивный рантайм: сигналы в выражениях, parts связанные с DOM-узлами, те же `imports: [...]`, тот же lifecycle. JSX — стилистический выбор, не отдельный фреймворк.

Эта страница покрывает каждый паттерн с **side-by-side примерами** в обоих синтаксисах.

## Когда выбирать JSX

| | Tagged template | JSX |
|---|---|---|
| Нужна сборка | Нет — работает в чистом `.ts` | Да — TS compiler (без extra plugin) |
| Type-check пропсов элементов | Нет (template literal непрозрачен для TS) | Полный — на compile time |
| `input.required<T>()` enforcement | Только runtime | **Compile error** если prop отсутствует |
| Mental load для нового разработчика | "Это template literal, читается легко" | "Это JSX, как React/Solid" |
| Одинаковый синтаксис для HTML и компонентов | Да | Да |
| IDE autocomplete для имён props | Нет | Да (после codegen) |
| Tooling для полного DX | Нет | TS compiler + (опц.) `@flint/vite`, `@flint/jsx-codegen` |

Если команда из React / Solid / Preact и ценит type-safety на каждом prop — JSX даст максимальный signal-to-noise. Если ценится zero-tooling и маленькая mental model — templates выигрывают.

Фреймворк рассматривает оба как first-class — production-примеры (`examples/shop`) используют templates; `examples/jsx-counter` использует JSX. Никаких фич не теряете.

## Настройка

Три шага.

**1. `tsconfig.json`:**

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@flint/core"
  }
}
```

TypeScript переписывает `<div onClick={fn}>x</div>` в `jsx('div', { onClick: fn, children: 'x' })` и импортирует рантайм из `@flint/core/jsx-runtime`.

**2. Bundler** — esbuild / Vite читают tsconfig автоматически. Для raw esbuild:

```bash
esbuild src/main.tsx --bundle --jsx=automatic --jsx-import-source=@flint/core --outfile=dist/main.js
```

esbuild **НЕ** поддерживает TC39 Stage-3 декораторы. Если используете `@Component` декораторы (вы должны) — нужно либо:
- Плагин **[`@flint/vite`](/ru/packages/vite/)** (рекомендуется — он сам делает SWC transform)
- Либо запустить SWC / Babel до бандлинга самостоятельно.

**3. (Рекомендуется) Codegen для типизированных Custom Elements:**

```bash
pnpm add -D @flint/jsx-codegen
pnpm flint-jsx-codegen --src ./src --out ./src/flint-jsx.d.ts --watch
```

Без codegen, `<my-card price={5} />` не типизирован против `input`/`output` полей `MyCard`. После запуска — каждый `@Component({ selector: '...' })` зарегистрирован, JSX использует это для type inference (включая enforcement `input.required<T>()`).

Vite plugin запускает codegen автоматически — не нужно вызывать CLI вручную если используете плагин.

## Минимальный пример — один компонент в обоих формах

### Tagged template

```ts
import { Component, FlintElement, html, signal, input, output } from '@flint/core';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start   = input<number>(0);
  changed = output<number>();
  #count  = signal(0);

  onMount() { this.#count.value = this.start.value; }

  #inc = () => {
    this.#count.value++;
    this.changed.emit(this.#count.peek());
  };

  render() {
    return html`
      <div class="row">
        <button @click=${this.#inc}>+</button>
        <span class="count">${this.#count}</span>
        ${() => this.#count.value > 10 ? html`<em>(high)</em>` : null}
      </div>
    `;
  }
}
```

### JSX

```tsx
import { Component, FlintElement, signal, input, output } from '@flint/core';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start   = input<number>(0);
  changed = output<number>();
  #count  = signal(0);

  onMount() { this.#count.value = this.start.value; }

  #inc = () => {
    this.#count.value++;
    this.changed.emit(this.#count.peek());
  };

  render() {
    return (
      <div class="row">
        <button onClick={this.#inc}>+</button>
        <span class="count">{this.#count}</span>
        {() => this.#count.value > 10 && <em>(high)</em>}
      </div>
    );
  }
}
```

Всё снаружи `render()` идентично. `@Component`, декораторы, поля, lifecycle, сервисы — все framework-концепции работают одинаково.

---

## Паттерны side-by-side

### Статический текст и элементы

```ts
// Template
html`<h1>Hello</h1>`
```

```tsx
// JSX
<h1>Hello</h1>
```

### Реактивный текст из сигнала

Сигнал сам подписывается; апдейты переписывают только текстовый узел, без re-render родителя.

```ts
// Template
html`<span>${this.count}</span>`
```

```tsx
// JSX
<span>{this.count}</span>
```

### Реактивный текст из вычисляемого выражения (thunk)

Функция подписывается на сигналы прочитанные внутри.

```ts
// Template
html`<span>${() => this.count.value * 2}</span>`
```

```tsx
// JSX
<span>{() => this.count.value * 2}</span>
```

### Условный рендер

Thunk возвращающий `null` убирает поддерево.

```ts
// Template
html`
  <div>
    ${() => this.open.value ? html`<dialog>Hello</dialog>` : null}
  </div>
`
```

```tsx
// JSX
<div>
  {() => this.open.value && <dialog>Hello</dialog>}
</div>
```

И `false`, и `null` рендерят ничего.

### Control-flow компоненты: `<Show>`, `<For>`, `<Switch>`

Для более идиоматичного conditional / list рендера Flint поставляет **control-flow JSX компоненты**: `Show`, `For`, `Switch` / `Match` / `Otherwise`. Они выглядят как обычные компоненты, но JSX runtime распознаёт branding-symbol и идёт через fast path — никакой Custom Element не создаётся, лишнего DOM-бокса нет.

```tsx
import { Show, For, Switch, Match, Otherwise } from '@flint/core';

render() {
  return (
    <>
      <Show when={this.visible} fallback={() => <Empty />}>
        {() => <Modal />}
      </Show>

      <For each={this.items} empty={() => <p>Нет items.</p>}>
        {(item, i) => <Item key={item.id} index={i} text={item.text} />}
      </For>

      <Switch>
        <Match when={() => mode.value === 'a'}>{() => <A />}</Match>
        <Match when={() => mode.value === 'b'}>{() => <B />}</Match>
        <Otherwise>{() => <C />}</Otherwise>
      </Switch>
    </>
  );
}
```

**Конвенции:**

- **Children всегда thunks** (`() => <Item />`) — так мы откладываем evaluation и перезапускаем реактивно. Plain-thunk паттерн (`{() => visible.value && <Modal />}`) работает идентично под капотом; компоненты — сахар над ним.
- **`when` / `each`** принимают Signal, plain-значение или thunk. Используйте Signal для самого частого реактивного случая; thunk удобен для derived-предикатов без отдельного `derived(...)`.
- **`<For each={items}>`** идёт через тот же keyed reconciler что и ручной `.map()` — давайте стабильный `key={item.id}` для identity preservation при reorder.
- **`<Switch>`** выбирает первый `<Match>` чьё `when` truthy. `<Otherwise>` — опциональная final-ветка.

Эти компоненты не появляются в DOM-дереве — они transparent. `<Show>` оборачивая `<Modal />` рендерит просто modal на своей позиции, не `<show><modal/></show>`.

Используйте когда чтение из Signal/store внутри JSX-выражений становится шумным:

```tsx
{/* было — thunk pattern */}
{() => store.todos.length === 0
  ? <Empty />
  : store.todos.map(t => <Item key={t.id} text={t.text} />)}

{/* стало — control-flow компоненты */}
<For each={() => store.todos} empty={() => <Empty />}>
  {(t) => <Item key={t.id} text={t.text} />}
</For>
```

У tagged templates нет аналога — идиома `${cond && html\`\`}` уже стандартная там.

### Списки

Оба синтаксиса принимают массивы и **оба поддерживают `key` для keyed reconciliation** — сохранение DOM identity при reorder, вставке, удалении. На это полагаются `flipList`, сохранение focus, состояние сторонних виджетов.

```ts
// Template
html`
  <ul>
    ${this.items.value.map(it => html`
      <li key=${it.id}>${it.name}</li>
    `)}
  </ul>
`
```

```tsx
// JSX
<ul>
  {this.items.value.map(it => <li key={it.id}>{it.name}</li>)}
</ul>
```

В JSX `key` потребляется рантаймом — не попадает в DOM как атрибут `key`. Оба пути идут через тот же reconciler; mixed массивы template + JSX в одном списке тоже корректно реордерятся.

**Один caveat для JSX:** при update same-key item в-месте, in-place patch сохраняет identity **root-элемента**, но пересобирает его children. Если нужна стабильная identity для вложенного DOM (например внутренний `<canvas>` чьё render-состояние должно пережить parent-обновления) — оберните его как свой keyed item или используйте template для этого подкласса.

### Статические атрибуты

```ts
// Template
html`<div class="card" id="x">…</div>`
```

```tsx
// JSX
<div class="card" id="x">…</div>
```

### Реактивные атрибуты (signal как значение)

Атрибут перезаписывается при изменении сигнала.

```ts
// Template
html`<div class=${this.cls}>…</div>`
```

```tsx
// JSX
<div class={this.cls}>…</div>
```

### Boolean атрибуты

Toggle через `el.toggleAttribute(name, true/false)` по truthiness значения.

```ts
// Template — явный `?` префикс
html`<button ?disabled=${this.busy}>…</button>`
```

```tsx
// JSX — boolean значение автоматически триггерит boolean-attribute routing
<button disabled={this.busy}>…</button>
```

JSX использует static lookup таблицу стандартных HTML boolean attributes (`disabled`, `hidden`, `readonly`, `required`, `multiple`, `autofocus`, `loop`, `muted`, `open` etc). Для нестандартных boolean атрибутов используйте `attr:foo={value}` и передавайте `'' / null` для управления presence.

### JS свойства (не атрибуты)

Некоторые свойства не имеют attribute-эквивалента или не source-of-truth (`value` на `<input>` после ввода юзера, `checked`, `selected`, `indeterminate`, `innerHTML`). Templates требуют `.prop=` префикс; JSX роутит автоматически.

```ts
// Template — явный `.` префикс
html`<input .value=${this.text} />`
```

```tsx
// JSX — property-only имя → routed в property
<input value={this.text} />
```

### Force property или attribute когда эвристика не подходит

```tsx
// JSX-only escape hatches
<input attr:value={this.placeholder} />   {/* set HTML атрибут, не DOM свойство */}
<my-card prop:internalKey={this.id} />    {/* set JS свойство даже если name не имеет dash */}
```

В templates префиксы (`.prop=`, `attr=`) уже явные, escape hatch не нужен.

### Two-way binding для form input: `bind:`

`bind:value={signal}` связывает сигнал в обе стороны: signal → element на изменение, element → signal на каждое `input` событие. Эквивалент ручного `value={s}` + `onInput={...}` паттерна, только короче.

```tsx
const name = signal('');
const agreed = signal(false);

<input bind:value={name} placeholder="Name" />
<input type="checkbox" bind:checked={agreed} />
<textarea bind:value={comment} />
```

Работает для любого свойства элемента наблюдаемого через `input` event — это покрывает `<input>`, `<textarea>`, `<select>`, `<input type="checkbox">`, `<input type="radio">` и contenteditable.

**Ограничения:**
- Значение ОБЯЗАНО быть writable `Signal<T>`. Передача plain-значения или `derived` бросает — некуда писать обратно.
- Слушает `input` (синхронно на каждый keystroke / toggle). Для более ленивой семантики — fallback на ручной `value` + `onChange` паттерн.

### Реактивные CSS-variables и properties: `style:`

`style:--name={signal}` устанавливает CSS custom property; `style:color={signal}` — обычное свойство. Значение через `element.style.setProperty()` — строки, числа или что-то для чего `String(v)` имеет смысл. `null` / `false` удаляет свойство.

```tsx
const hue = signal(180);
const opacity = signal(1);

<div
  class="card"
  style:--hue={hue}
  style:--opacity={() => opacity.value.toFixed(2)}
  style:color={() => `hsl(${hue.value}, 50%, 50%)`}
>
  …
</div>
```

```css
.card {
  background: hsl(var(--hue), 50%, 50%);
  opacity: var(--opacity);
}
```

Сигнал обновляет CSS-переменную; браузер делает остальную работу (вся CSS cascade пересчитывается на новой переменной). Огромный выигрыш над ручным применением inline-стилей per-property.

Принимает `Signal<T>`, thunk или статическое значение. Статические применяются один раз; сигналы / thunks — через effect.

### Native DOM события

```ts
// Template
html`<button @click=${this.#onClick}>Save</button>`
```

```tsx
// JSX — on<Event> с lowercased первой буквой → имя DOM event
<button onClick={this.#onClick}>Save</button>
```

Правило: убираем `on`, lowercase первой буквы. `onMouseDown` → `'mouseDown'`. Нативные multi-word события (`'mousedown'`, `'contextmenu'`) уже lowercase — пишите `onmousedown` напрямую если нужны они.

### Custom события от `output()`

Имя поля = имя события **verbatim**, без kebab-конверсии. В JSX `output()` поле `itemAdded` становится prop `onItemAdded` (capitalize после `on`).

```ts
// Определение — одинаково в обоих
class ProductCard extends FlintElement {
  itemAdded = output<{ id: string }>();
  /* … */
}

// Слушаем — template
html`<product-card @itemAdded=${(e) => console.log(e.detail.id)}></product-card>`
```

```tsx
// Слушаем — JSX
<product-card onItemAdded={(e) => console.log(e.detail.id)} />
```

Handler получает `CustomEvent<T>` matching the `output<T>()` payload type. Codegen прописывает эту типизацию автоматически.

### Refs — callback форма

```ts
// Template
html`<canvas ${ref((el) => { this.#ctx = el.getContext('2d'); })}></canvas>`
// или
html`<canvas ref=${(el) => { this.#ctx = el.getContext('2d'); }}></canvas>`
```

```tsx
// JSX
<canvas ref={(el) => { this.#ctx = el.getContext('2d'); }} />
```

### Refs — RefObject форма

```ts
const myRef = ref<HTMLDivElement>();

// Template
html`<div ${myRef}></div>`
// или
html`<div ref=${myRef}></div>`

// позже: myRef.current
```

```tsx
const myRef = ref<HTMLDivElement>();

// JSX
<div ref={myRef} />

// позже: myRef.current
```

### Children через `<slot>`

Оба синтаксиса используют стандартный Web Components `<slot>`. Light-DOM children проектируются в matching `<slot>` автоматически. Для `shadow: 'none'` Flint полифилит projection.

Определение компонента — template:

```ts
@Component({ selector: 'my-card', shadow: 'none' })
class MyCard extends FlintElement {
  render() {
    return html`
      <article class="card">
        <header><slot name="header"></slot></header>
        <div><slot>Default content</slot></div>
      </article>
    `;
  }
}
```

Определение — JSX:

```tsx
@Component({ selector: 'my-card', shadow: 'none' })
class MyCard extends FlintElement {
  render() {
    return (
      <article class="card">
        <header><slot name="header"></slot></header>
        <div><slot>Default content</slot></div>
      </article>
    );
  }
}
```

Использование — template:

```ts
html`
  <my-card>
    <h2 slot="header">Title</h2>
    <p>Body content</p>
  </my-card>
`
```

Использование — JSX:

```tsx
<my-card>
  <h2 slot="header">Title</h2>
  <p>Body content</p>
</my-card>
```

### `input` и `input.required`

Одинаковая runtime семантика — разница в **compile-time enforcement** обязательных props.

```ts
@Component({ selector: 'my-button', shadow: 'none' })
class MyButton extends FlintElement {
  label   = input.required<string>();                  // обязательный — без default
  variant = input<'primary' | 'secondary'>('primary'); // опциональный с default
  pressed = output<void>();

  render() { /* … */ }
}
```

Template usage — нет compile-time check. Забыли `label` — упадёт только в runtime:

```ts
html`<my-button @pressed=${fn}></my-button>`  // ❌ runtime: "input 'label' is required"
html`<my-button label="Save" @pressed=${fn}></my-button>`  // ✅
```

JSX usage — TypeScript ловит на compile time:

```tsx
<my-button onPressed={fn} />              // ❌ TS error: Property 'label' is missing
<my-button label="Save" onPressed={fn} /> // ✅
```

Это одна из главных причин использовать JSX в типизированной кодовой базе.

### Fragments

```ts
// Template — массив TemplateResults
render() {
  return html`${[
    html`<a></a>`,
    html`<b></b>`,
  ]}`;
}
```

```tsx
// JSX — <>…</> fragment short-hand
render() {
  return (
    <>
      <a />
      <b />
    </>
  );
}
```

Fragments рендерят children прямо в родителя, без wrapping элемента.

### Spread props и pass-through

JSX поддерживает React-style `{...obj}` spread. Компилятор эмитит `jsx('tag', { ...obj, ... })` и наш рантайм итерирует объединённые props через ту же smart-routing таблицу — events, attributes, properties, refs работают одинаково независимо от того, литерал это или spread.

```tsx
const props = { class: 'primary', disabled: true, onClick: handler };

<button {...props}>Save</button>
```

Работает идентично на Custom Elements:

```tsx
const cardProps = { price: 99, onItemAdded: handler };
<my-card {...cardProps} />
```

#### Порядок имеет значение

Последнее побеждает. Spread первым, override после:

```tsx
<button {...defaults} class="override">…</button>
{/* class === 'override' даже если defaults.class был задан */}
```

#### Типизация spread-объекта

Импортируйте типы атрибутов из `@flint/core/jsx-runtime`:

```tsx
import type {
  HTMLAttributes,           // общая база для любого элемента
  HTMLButtonAttributes,     // <button>
  HTMLInputAttributes,      // <input>
  HTMLAnchorAttributes,     // <a>
  FlintProps,               // Flint Custom Elements
  Bindable,                 // T | Signal<T>
} from '@flint/core/jsx-runtime';

// Композируйте свой тип
type MyButtonProps = HTMLButtonAttributes & {
  variant?: 'primary' | 'secondary';
  loading?: Bindable<boolean>;
};

const props: MyButtonProps = {
  disabled: false,
  variant: 'primary',
  loading: someSignal,
};
<button {...props}>Save</button>

// FlintProps<C> выводит все props (input/output/HTMLAttributes) класса
import type { MyCard } from './my-card.js';
type CardProps = FlintProps<MyCard>;

const cardProps: CardProps = { price: 99, onItemAdded: handler };
<my-card {...cardProps} />
```

#### Wrapper-компонент с pass-through props

В Flint компоненты — классы, без function components. Идиоматичный «wrapper» использует `input`-поле для приёма bag'а пропсов и spread'ит его внутри `render()`:

```tsx
import { Component, FlintElement, input } from '@flint/core';
import type { HTMLButtonAttributes } from '@flint/core/jsx-runtime';

@Component({ selector: 'app-button', shadow: 'none' })
export class AppButton extends FlintElement {
  variant = input<'primary' | 'secondary'>('primary');
  // Любой native button prop, который caller хочет передать
  extra = input<HTMLButtonAttributes>({});

  render() {
    return (
      <button
        {...this.extra.value}
        class={() => `btn btn--${this.variant.value}`}
      >
        <slot></slot>
      </button>
    );
  }
}

// Использование:
<app-button variant="primary" extra={{ disabled: busy, autofocus: true, onClick: save }}>
  Save
</app-button>
```

#### `Omit` чтобы оставить один prop под контролем wrapper'а

Если wrapper владеет конкретным prop'ом (например `class`) — `Omit` его из типа pass-through, чтобы caller'ы не могли переопределить:

```tsx
@Component({ selector: 'app-button', shadow: 'none' })
class AppButton extends FlintElement {
  variant = input.required<'primary' | 'secondary'>();
  extra = input<Omit<HTMLButtonAttributes, 'class'>>({});

  render() {
    return (
      <button {...this.extra.value} class={`btn btn--${this.variant.value}`}>
        <slot></slot>
      </button>
    );
  }
}
```

#### В tagged templates нативного spread нет

У tagged templates нет spread-синтаксиса. Два пути:

1. Прописать каждый bind явно:
   ```ts
   html`<button
     class=${props.class}
     ?disabled=${props.disabled}
     @click=${props.onClick}
   >x</button>`
   ```
2. Сделать JSX-spread wrapper (как `<app-button>` выше) и использовать из template — `.extra=${...}` property-биндинг передаёт весь bag, wrapper spread'ит его внутри своего JSX-`render()`.

Если пишете в основном на template, но нужен spread для одного компонента — wrapper обычно меньше boilerplate'а чем переписывать каждый bind.

---

## Микширование JSX и tagged templates

Оба формы взаимозаменяемы в одном проекте, **одном файле**, даже в **одном render-методе**:

```tsx
import { html } from '@flint/core';

@Component({ selector: 'mixed-example', shadow: 'none' })
class Mixed extends FlintElement {
  render() {
    return (
      <section>
        {/* JSX-expression-slot встраивающий tagged template */}
        {html`<header>${this.title}</header>`}
        <my-card />
      </section>
    );
  }
}
```

И в обратную сторону — JSX-узел внутри template-слота:

```ts
import { jsx } from '@flint/core/jsx-runtime';

html`<div>${jsx('strong', { children: 'JSX inside template' })}</div>`
```

Оба вызывают тот же mount path; тот же disposal lifecycle применяется ко всем реактивным parts.

Это полезно при постепенной миграции проекта, или когда один синтаксис лучше подходит для конкретного случая — например keyed list в template форме, встроенный в JSX render method.

---

## Правило именования событий (детально)

JSX убирает префикс `on` и lowercase'ит первую букву чтобы получить имя DOM event. Остальное оставляет.

| JSX prop | DOM event | Native? |
|---|---|---|
| `onClick` | `'click'` | ✓ |
| `onChange` | `'change'` | ✓ |
| `onInput` | `'input'` | ✓ |
| `onSubmit` | `'submit'` | ✓ |
| `onKeyDown` | `'keyDown'` | ✗ (native — `'keydown'`) |
| `onMouseDown` | `'mouseDown'` | ✗ (native — `'mousedown'`) |
| `onItemAdded` | `'itemAdded'` | ✓ (матчится с `output()` field name) |
| `onmousedown` | `'mousedown'` | ✓ — пишите lowercase для multi-word native |
| `oncontextmenu` | `'contextmenu'` | ✓ — той же причине |

Фреймворк не несёт built-in таблицу "какие DOM events lowercase nativ'но" — единое правило (lowercase первой буквы) проще запомнить чем special-case таблицу. Для нативных multi-word events пишите prop в HTML-attribute стиле (`onmousedown`, `oncontextmenu`).

Для custom events от `output()` имя поля уже совпадает с именем event verbatim (Flint убрал kebab-конверсию в v0.x). Так что `output()` поле `itemAdded` точно равно JSX prop `onItemAdded`.

---

## Smart prop routing — полный reference

JSX не имеет prefix-синтаксиса как `.prop=` / `?bool=` / `@event=` в templates. Flint роутит каждый prop по таблице, по порядку:

| Правило | Match | Эффект |
|---|---|---|
| 1 | name это `ref` | Bind callback или RefObject |
| 2 | name это `key` или `children` | Игнорируется на уровне prop |
| 3 | name начинается с `on` + chars | Event listener через `addEventListener` |
| 4 | name начинается с `attr:` | Force HTML атрибут (`setAttribute`) |
| 5 | name начинается с `prop:` | Force JS свойство |
| 6 | имя тега содержит `-` (Custom Element) | Default — **property** |
| 7 | name в HTML boolean-attrs set | `toggleAttribute` |
| 8 | name в HTML property-only set | JS свойство |
| 9 | всё остальное на HTML элементе | HTML атрибут |

**HTML boolean attributes set:** `disabled, hidden, readonly, required, checked, selected, multiple, autofocus, autoplay, controls, defer, loop, muted, open, reversed, async, novalidate, formnovalidate, itemscope, nomodule, allowfullscreen, default`

**HTML property-only set:** `value, checked, selected, defaultValue, defaultChecked, indeterminate, innerHTML, textContent, innerText, srcObject, volume, muted, currentTime, playbackRate`

(Некоторые имена пересекаются — property-only выигрывает, потому что live state живёт на property после взаимодействия пользователя.)

Для Web Components / Flint-компонентов (любой тег с дефисом) каждый prop по умолчанию trated как **property** unless начинается с `attr:` / `on` / `ref`. Это потому что component inputs обычно принимают rich values (signals, объекты, callbacks) которые не переживают HTML-attribute сериализацию.

---

## TypeScript интеграция

### `IntrinsicElements` и `CustomElements`

JSX namespace выставляет две точки расширения:

```ts
namespace JSX {
  type IntrinsicElements =
    & HTMLElementAttributeMap                            // стандартный HTML
    & SVGElementAttributeMap                             // SVG (svg/g/path/...)
    & { [K in keyof CustomElements]: FlintProps<CustomElements[K]> };

  interface CustomElements {
    // User-extendable через declaration merging
  }
}
```

Codegen пишет этот `CustomElements` interface из ваших `@Component({ selector })`:

```ts
// flint-jsx.d.ts (auto-generated)
import type { MyCard } from './ui/my-card.js';

declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'my-card': MyCard;
  }
}
```

После этого `<my-card>` — known JSX tag с `FlintProps<MyCard>` типизацией.

### `FlintProps<C>` mapped type

Строит prop-тип из класса компонента:

- **`input.required<T>()` поля** → **non-optional** props типа `Bindable<T> = T | Signal<T>`
- `input<T>(default)` поля → optional props типа `Bindable<T>`
- Plain `Signal<T>` поля → optional bindable props
- `output<T>()` поля → optional `on<FieldName>` handlers получающие `CustomEvent<T>`
- Все стандартные HTML атрибуты (`class`, `id`, `style`, `aria-*`, `data-*`, DOM `on*` events, `ref`)

### Типы HTML атрибутов

Каждый HTML-тег в `IntrinsicElements` типизирован через `HTMLAttributes<E>` (общая база для любого элемента) **плюс** element-specific interface когда есть уникальные атрибуты которые стоит сузить. Все props — `Bindable<T> = T | Signal<T>`, сигналы принимаются везде.

Базовый interface, который расширяет каждый HTML элемент:

```ts
import type { HTMLAttributes, AriaAttributes, DOMEventHandlers, Bindable, RefHandler } from '@flint/core/jsx-runtime';

interface HTMLAttributes<E extends Element = Element>
  extends AriaAttributes, DOMEventHandlers<E>
{
  id?:        Bindable<string>;
  class?:     Bindable<string>;
  className?: Bindable<string>;
  style?:     Bindable<string>;
  title?:     Bindable<string>;
  lang?:      Bindable<string>;
  dir?:       Bindable<'ltr' | 'rtl' | 'auto'>;
  tabIndex?:  Bindable<number>;
  hidden?:    Bindable<boolean>;
  draggable?: Bindable<boolean | 'true' | 'false'>;
  // ...spellcheck, translate, contentEditable, inert

  ref?:      RefHandler<E>;
  key?:      string | number;
  children?: unknown;

  // Escape hatches
  [dataAttr:     `data-${string}`]: Bindable<string | number | boolean> | undefined;
  [attrOverride: `attr:${string}`]: unknown;
  [propOverride: `prop:${string}`]: unknown;
}
```

`HTMLAttributes` уже включает:
- **Все ARIA атрибуты** через `AriaAttributes` — `role`, `aria-label`, `aria-hidden`, `aria-expanded` и т.д.
- **Все DOM события** через `DOMEventHandlers<E>` — `onClick`, `onInput`, `onKeyDown`, `onSubmit`, pointer/drag/touch/clipboard/composition события.
- **`data-*` / `attr:*` / `prop:*`** index signatures — типизированные escape-hatches.

#### Element-specific interfaces

22 element-интерфейса добавляют типизированные атрибуты для тегов которым это нужно. Импортируются из `@flint/core/jsx-runtime`:

| Tag | Type |
|-----|------|
| `<a>` | `HTMLAnchorAttributes` |
| `<input>` | `HTMLInputAttributes` |
| `<textarea>` | `HTMLTextAreaAttributes` |
| `<select>` | `HTMLSelectAttributes` |
| `<option>` | `HTMLOptionAttributes` |
| `<button>` | `HTMLButtonAttributes` |
| `<form>` | `HTMLFormAttributes` |
| `<label>` | `HTMLLabelAttributes` |
| `<img>` | `HTMLImgAttributes` |
| `<iframe>` | `HTMLIframeAttributes` |
| `<video>` | `HTMLVideoAttributes` |
| `<audio>` | `HTMLAudioAttributes` |
| `<link>` | `HTMLLinkAttributes` |
| `<meta>` | `HTMLMetaAttributes` |
| `<script>` | `HTMLScriptAttributes` |
| `<dialog>` | `HTMLDialogAttributes` |
| `<details>` | `HTMLDetailsAttributes` |
| `<progress>` | `HTMLProgressAttributes` |
| `<meter>` | `HTMLMeterAttributes` |
| `<table>` | `HTMLTableAttributes` |
| `<ol>` | `HTMLOlAttributes` |
| `<li>` | `HTMLLiAttributes` |

Каждый из них расширяет `HTMLAttributes<HTMLElementType>` — вы получаете базовый набор плюс суженные атрибуты (например `<input type="checkbox">` принимает только известные типы input, `<button type=…>` только `'button' | 'submit' | 'reset'`).

Пример из `HTMLInputAttributes`:

```ts
interface HTMLInputAttributes extends HTMLAttributes<HTMLInputElement> {
  type?: Bindable<
    | 'text' | 'password' | 'email' | 'url' | 'tel' | 'search' | 'number'
    | 'checkbox' | 'radio' | 'date' | 'datetime-local' | 'month' | 'time' | 'week'
    | 'file' | 'hidden' | 'image' | 'range' | 'color' | 'submit' | 'reset' | 'button'
  >;
  value?:    Bindable<string | number>;
  checked?:  Bindable<boolean>;
  required?: Bindable<boolean>;
  pattern?:  Bindable<string>;
  // ...placeholder, name, disabled, readonly, min, max, step, maxLength, etc.
}
```

#### Теги использующие только базовый `HTMLAttributes`

Теги без уникальных атрибутов — `<div>`, `<span>`, `<section>`, `<h1>`–`<h6>`, `<p>`, `<header>`, `<footer>`, `<nav>`, `<aside>`, `<main>`, `<article>`, `<ul>`, `<dl>`, `<figure>`, `<code>` и т.д. — типизированы напрямую как `HTMLAttributes<HTMLElement>`. Общие props (`class`, `id`, `style`, `aria-*`, `data-*`, события, `ref`) работают без дополнительного импорта.

#### Какой тип брать когда строите wrapper

Всегда используйте element-specific interface если он есть — получаете более узкое автодополнение и более строгие проверки:

```tsx
// Плохо — принимает props любого HTML элемента
function badWrapper(extra: HTMLAttributes) { /* ... */ }

// Хорошо — принимает только <button> props
function goodWrapper(extra: HTMLButtonAttributes) { /* ... */ }
```

Если нужно обернуть несколько элементов с общей основой — intersect:

```tsx
import type { HTMLInputAttributes } from '@flint/core/jsx-runtime';
type FieldProps = HTMLInputAttributes & { label: string };
```

### SVG поддержка

SVG поддерживается из коробки — runtime открывает SVG namespace когда видит `<svg>` (или `<math>` для MathML), и дети автоматически монтируются через `createElementNS`. `<foreignObject>` возвращает HTML namespace для своих потомков.

```tsx
<svg width={200} height={200} viewBox="0 0 200 200">
  <circle cx={100} cy={100} r={50} fill="tomato" />
  <path d="M10 10 L190 190" stroke="black" stroke-width={2} />
</svg>
```

Имена атрибутов следуют SVG-спеке — **kebab-case** (`stroke-width`, `fill-opacity`, `stop-color`, `stroke-linecap`). camelCase имена которые использует сам SVG (`viewBox`, `preserveAspectRatio`, `gradientUnits`) — остаются camelCase.

Все SVG element interfaces экспортируются из `@flint/core/jsx-runtime`:

| Группа | Теги | Type |
|--------|------|------|
| **Контейнеры** | `<svg>` | `SVGSVGAttributes` |
| | `<g>` `<defs>` `<symbol>` | `SVGGAttributes` / `SVGDefsAttributes` / `SVGSymbolAttributes` |
| | `<use>` `<switch>` `<foreignObject>` `<view>` | `SVGUseAttributes` / `SVGSwitchAttributes` / `SVGForeignObjectAttributes` / `SVGViewAttributes` |
| **Формы** | `<circle>` | `SVGCircleAttributes` |
| | `<ellipse>` | `SVGEllipseAttributes` |
| | `<rect>` | `SVGRectAttributes` |
| | `<line>` `<polyline>` `<polygon>` | `SVGLineAttributes` / `SVGPolylineAttributes` / `SVGPolygonAttributes` |
| | `<path>` | `SVGPathAttributes` |
| **Текст** | `<text>` `<tspan>` `<textPath>` | `SVGTextAttributes` / `SVGTSpanAttributes` / `SVGTextPathAttributes` |
| **Paint servers** | `<linearGradient>` `<radialGradient>` `<stop>` `<pattern>` | `SVGLinearGradientAttributes` / `SVGRadialGradientAttributes` / `SVGStopAttributes` / `SVGPatternAttributes` |
| **Clip / mask / marker** | `<clipPath>` `<mask>` `<marker>` | `SVGClipPathAttributes` / `SVGMaskAttributes` / `SVGMarkerAttributes` |
| **Изображение** | `<image>` | `SVGImageAttributes` |
| **Фильтр** | `<filter>` | `SVGFilterAttributes` |
| **Фильтр primitives** | `<feGaussianBlur>` `<feOffset>` `<feFlood>` `<feBlend>` `<feColorMatrix>` `<feComposite>` `<feMorphology>` `<feMerge>` `<feMergeNode>` `<feDropShadow>` `<feTurbulence>` `<feDisplacementMap>` `<feConvolveMatrix>` `<feComponentTransfer>` `<feFuncR/G/B/A>` `<feDiffuseLighting>` `<feSpecularLighting>` `<feDistantLight>` `<fePointLight>` `<feSpotLight>` `<feImage>` `<feTile>` | `SVGFE*Attributes` |
| **SMIL анимация** | `<animate>` `<animateTransform>` `<animateMotion>` `<set>` `<mpath>` | `SVGAnimate*Attributes` / `SVGSetAttributes` / `SVGMPathAttributes` |

Каждый SVG element interface расширяет `SVGAttributes<E>`, который комбинирует:
- **`SVGCoreAttributes`** — `id`, `class`, `style`, `lang`, `tabIndex`, `xml:lang`, `xml:space`, ARIA атрибуты, все DOM события, `ref`, `key`, escape hatches.
- **`SVGPresentationAttributes`** — kebab-case painting атрибуты (`fill`, `stroke`, `stroke-width`, `opacity`, `fill-rule`, `stroke-linecap` и др.), text атрибуты (`font-family`, `text-anchor`, `dominant-baseline`), marker/clip/filter references.
- **`transform`** и **`transform-origin`** — применимы почти везде.

Реактивные сигналы работают так же как на HTML атрибутах:

```tsx
const radius = signal(20);

<svg width={200} height={200}>
  <circle cx={100} cy={100} r={radius} fill="blue" />
</svg>
```

Keyed reconciliation тоже пробрасывает SVG namespace, так что это безопасно:

```tsx
<svg viewBox="0 0 100 100">
  {() => points.value.map(p =>
    <circle key={p.id} cx={p.x} cy={p.y} r={3} fill="red" />
  )}
</svg>
```

### Manual регистрация (без codegen)

Если не запускаете codegen — регистрируйте компоненты руками:

```ts
import type { MyCard } from './my-card.js';

declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'my-card': MyCard;
    'untyped-tag': unknown;   // bypass типизации для ad-hoc тегов
  }
}
```

### Ограничения текущей type-системы

- **Excess-property проверки ослаблены** index signatures (`data-*` / `attr:*` / `prop:*`) на `HTMLAttributes`. Неправильные имена props на intrinsic HTML элементах (`<div clss="x" />`) могут проскользнуть. Позже ужесточим.
- **Прямые вызовы `jsx()`** в обход JSX-синтаксиса bypass'ят `IntrinsicElements` type-check через overload resolution. Type-check работает только когда TypeScript компилирует `<my-card />` → `jsx('my-card', {...})`. Прямые вызовы с computed tag-строкой fall back на generic signature.

---

## Статическая валидация тегов (build-time)

Когда Vite plugin запускает codegen, он также делает **статическую проверку**: каждый Custom Element тег (имя содержит дефис), использованный в JSX, должен происходить от класса, перечисленного в `imports: [...]` того же компонента.

```tsx
// button.tsx
@Component({ selector: 'my-button' })
export class MyButton {}

// app.tsx
@Component({ selector: 'my-app', imports: [] })   // ← MyButton отсутствует
export class MyApp {
  render() {
    return <my-button label="x" />;
  }
}
```

В логе dev-сервера:

```
flint:codegen — 1 JSX tag(s) used without imports declaration:
  <my-button> in <my-app> (app.tsx) — add MyButton to imports: [...]
```

Фикс — добавить класс:

```tsx
import { MyButton } from './button.js';

@Component({ selector: 'my-app', imports: [MyButton] })
export class MyApp { /* ... */ }
```

### Как работает

TypeScript AST walker в `@flint/jsx-codegen` собирает для каждого `@Component` класса:

- **`imports: [Class1, Class2]`** — идентификаторы из конфига декоратора.
- **Использование JSX-тегов** — все литеральные `<dashed-tag />` в теле класса (включая методы, arrow-functions, conditional expressions, вложенный JSX).

Обычные HTML / SVG теги (`<div>`, `<span>`, `<circle>`) игнорируются — они не подлежат import-валидации. Затем validator резолвит каждый imported class identifier к его декларированному `@Component({ selector })` и сравнивает.

### Что репортится, что молчит

| Ситуация | Поведение |
|----------|-----------|
| Тег в `imports`, есть совпадающий selector | ✓ молча |
| Класс тега объявлен в проекте, но НЕ в этом `imports` | **warning** с именем класса для добавления |
| Тег не объявлен ни одним `@Component` в проекте | **молча по умолчанию** — обычно это cross-package элемент типа `<router-link>` из `@flint/router`. Strict-режим (вызывая `validateJsxTags` напрямую) поверхностно показывает и эти |

### Ограничения

- **Только статические имена тегов.** Динамический JSX вида `const Tag = condition ? A : B; <Tag />` не трекается — нет резолвимого идентификатора.
- **Массив `imports` должен быть литералом.** Спред (`imports: [...sharedList]`) и computed-expressions нельзя резолвить статически.
- **ESM-алиасы.** Если вы импортируете `MyButton` под алиасом (`import { MyButton as Btn }`) и передаёте `Btn` в `imports: [Btn]`, validator ищет класс **с именем `Btn`** где-то в проекте и не найдёт. Используйте оригинальное имя в `imports`.
- **Tagged templates** валидируются **в runtime** через существующий template walker (это уже работало до фичи). Static JSX-валидация — build-time only и дополняет runtime-check для `html\`\``, не заменяет его.

### Программный доступ

```ts
import { scanDirectory, validateJsxTags, formatIssue } from '@flint/jsx-codegen';

const decls = scanDirectory('./src');
const issues = validateJsxTags(decls);

for (const issue of issues) {
  console.warn(formatIssue(issue));
}
```

Полезно для CI-гейтов которые должны падать на незарегистрированные теги, или для кастомных IDE-диагностик.

---

## Ограничения текущей MVP

- **Нет HMR для `@Component` модулей.** Vite plugin делает full-page reload при изменении файлов с `@Component` (Custom Elements registry — singleton, см. [HMR раздел `@flint/vite`](/ru/packages/vite/#почему-full-reload)). Non-component код (сервисы, signals, utils) получает стандартный Vite HMR.
- **In-place patch для keyed JSX пересобирает inner children** сохраняя root element. Если нужна DOM identity для вложенных элементов (`<canvas>` внутри keyed `<li>`) — оборачивайте их как свой keyed item.

---

## Пример приложения

`examples/jsx-counter/` в репозитории — рабочая стартовая точка:

```
examples/jsx-counter/
├── package.json       # vite + @flint/vite + @flint/core
├── vite.config.ts     # один вызов flint()
├── tsconfig.json      # jsxImportSource: "@flint/core"
├── index.html         # <script type="module" src="/src/main.tsx">
└── src/
    ├── button.tsx     # переиспользуемая <my-button label="..." onPressed={...}>
    ├── counter.tsx    # <my-counter start={N} onChanged={...}>
    ├── app.tsx        # композирует оба
    ├── main.tsx       # bootstrap(JsxCounterApp)
    └── flint-jsx.d.ts # сгенерирован codegen — не редактировать
```

`pnpm dev` открывает http://localhost:5180 с полным HMR, TypeScript-ошибками в browser overlay, автоматическим codegen. Правьте любой `.tsx` — отклик <500ms.
