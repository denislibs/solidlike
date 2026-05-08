---
title: Шаблоны
description: Tagged template literal html — биндинги, свойства, refs, события.
---

`html` — это [tagged template literal](https://developer.mozilla.org/ru/docs/Web/JavaScript/Reference/Template_literals#tagged_templates). Возвращает `TemplateResult` с описанием того, что отрендерить. Flint один раз монтирует шаблон, затем держит каждый `${expression}` («парт») подписанным на его источники.

```ts
import { html, signal } from '@flint/core';

const name = signal('Ada');

html`<h1>Hello, ${name}!</h1>`
//          └─── парт: автоматически подписывается на `name`
```

## Что можно интерполировать

| Синтаксис | Эффект |
|---|---|
| `${signal}` | Подписка на сигнал — текст/атрибут автоматически обновляется |
| `${value}` | Статическое значение — рендерится один раз |
| `${() => …}` | Реактивный thunk — перезапускается при изменении сигналов внутри |
| `${[...]}` | Массив значений/шаблонов — рендерится по порядку |
| `${null}` / `${undefined}` / `${false}` | Не рендерит ничего |
| `${promise}` | **Не** поддерживается — используйте `resource()` |

## Биндинги атрибутов

```ts
html`<div class=${cls}></div>`           // атрибут = строка
html`<div class=${() => cls.value}></div>` // реактивно
html`<div class="static ${cls} more"></div>` // мульти-hole, склеивается через пробел
```

## Биндинги свойств (`.prop`)

Чтобы установить JS-свойство (а не строковый атрибут) — префикс `.`:

```ts
html`<input .value=${name} />`
html`<my-card .product=${product}></my-card>`
```

Критично для:
- Передачи объектов/массивов (атрибуты несут только строки)
- `value`, `checked`, `selected` у форм
- Передачи сложных пропов в дочерние custom-элементы

## Boolean-атрибуты (`?attr`)

Переключают *наличие* атрибута:

```ts
html`<button ?disabled=${isLoading}>Save</button>`
```

При `isLoading=true` элемент получает `disabled`, при `false` — атрибут полностью удаляется.

## Обработчики событий (`@event`)

```ts
html`<button @click=${onSave}>Save</button>`
html`<input @input=${(e) => name.value = e.target.value} />`
```

Хендлер может быть:
- Стрелочной функцией или методом
- Объектом с `handleEvent(event)` (как у `addEventListener`)
- Массивом `[handler, options]` для `{ once, passive, capture }`

```ts
html`<div @click=${[onClick, { once: true }]}>once</div>`
```

## Refs (`ref=…`)

Ref даёт DOM-узел при mount'е и `null` при unmount'е.

```ts
import { ref } from '@flint/core';

const inputRef = ref<HTMLInputElement>();

html`<input ref=${inputRef} />`

// Потом:
inputRef.current?.focus();
```

Можно передать колбэк:

```ts
html`<div ref=${(el) => el && console.log('mounted', el)}></div>`
```

Колбэк сработает один раз с элементом при mount'е и один раз с `null` при unmount'е.

## Списки

```ts
const items = signal(['a', 'b', 'c']);

html`
  <ul>
    ${() => items.value.map(item => html`<li key=${item}>${item}</li>`)}
  </ul>
`
```

Используйте `key=…` когда элементы могут двигаться (sort, filter) — Flint переиспользует тот же DOM-узел для того же ключа, сохраняя focus и состояние анимации. Без ключей — сопоставление по позиции.

## Условия

Нет компонента `<If>` — используйте обычный JS:

```ts
html`
  <div>
    ${() => isLoggedIn.value
      ? html`<user-menu></user-menu>`
      : html`<a href="/login">Войти</a>`}
  </div>
`
```

Или short-circuit:

```ts
html`${() => error.value && html`<error-banner .err=${error}></error-banner>`}`
```

## Вложенные шаблоны

`html` возвращает `TemplateResult`. Их можно компоновать:

```ts
const header = html`<header><h1>${title}</h1></header>`;
const page = html`
  <main>
    ${header}
    <p>Body…</p>
  </main>
`;
```

Каждый `TemplateResult` несёт собственные парты — Flint правильно их связывает.

## Заметки про производительность

- **Строка шаблона** парсится один раз на исходную позицию, не на каждый вызов. Литерал `html\`<div>${x}</div>\`` парсится один раз, даже если выполнится миллион раз.
- Парты `${}` **стабильны** — Flint может обновить только те парты, чьи источники изменились, не трогая окружающий DOM.
- Реактивный thunk `${() => …}` перезапускается только при изменении его источников. Остальной шаблон — нет.
- Списки **keyed** — сортировка списка из 1000 элементов двигает DOM-узлы, а не пересоздаёт.

## Частые ошибки

- **Забыть `() =>` для реактивности.** `${count.value}` читает один раз при создании шаблона и больше не меняется. `${count}` (сигнал напрямую) трекается. `${() => count.value}` работает как реактивный thunk.
- **Использовать атрибутный синтаксис для свойств.** `<input value=${signal}>` ставит *атрибут* (плохо для input'ов); `<input .value=${signal}>` ставит свойство.
- **Возвращать несколько корней.** `html\`<div></div><div></div>\`` нормально — Flint обрабатывает фрагменты. Но потребитель должен это понимать.
- **Inline-создание сигналов в render.** `render() { const x = signal(0); … }` создаёт новый сигнал на каждый рендер. Создавайте сигналы как поля.
