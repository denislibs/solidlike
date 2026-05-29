---
title: Компоненты
description: Классовые компоненты поверх Web Components.
---

Компонент Flint — это подкласс `HTMLElement`, помеченный декоратором `@Component`. Он владеет своим шаблоном, состоянием и dependency injector'ом.

```ts
import { Component, FlintElement, html, signal } from '@flint/core';

@Component({ selector: 'hello-card', shadow: 'none' })
export class HelloCard extends FlintElement {
  name = signal('world');
  render() {
    return html`<h1>Hello, ${this.name}!</h1>`;
  }
}
```

После выполнения модуля `<hello-card>` зарегистрирован как custom-элемент и может использоваться где угодно в HTML.

## `@Component(config)`

```ts
interface ComponentConfig {
  selector: string;                       // обязателен, должен содержать дефис
  shadow?: 'open' | 'closed' | 'none';    // по умолчанию 'open'
  styles?: CSSStyleSheet | CSSStyleSheet[];
  providers?: Provider[];                 // провайдеры injector'а (см. DI)
  imports?: Array<typeof FlintElement>;   // дочерние компоненты в шаблоне
}
```

### `imports` — обязательно для каждого дочернего компонента

Каждый custom-element-тэг в шаблоне (с `-` в имени) **должен** соответствовать классу из `imports`. Никакой неявной авто-регистрации в фреймворке нет — перечисление в `imports` это **способ** регистрации тэга в браузере.

```ts
import { Component, FlintElement, html } from '@flint/core';
import { ProductCard } from './product-card.js';
import { Pagination } from './pagination.js';

@Component({
  selector: 'product-list',
  shadow: 'none',
  imports: [ProductCard, Pagination],   // ← каждый <tag> ниже должен быть здесь
})
export class ProductList extends FlintElement {
  render() {
    return html`
      <product-card></product-card>
      <pagination></pagination>
    `;
  }
}
```

Что делает `imports`:

1. **Регистрирует тэг в браузере.** При mount'е этого компонента каждый класс из `imports` force-регистрируется через `customElements.define()` — рекурсивно для их `imports` тоже. К моменту рендера все дочерние custom-элементы валидны.
2. **Документирует граф зависимостей.** Чтение массива `imports` показывает, какие дочерние компоненты использует этот. Никаких глобалов проверять.
3. **Ловит опечатки в dev-режиме.** Если написали `<product-cardd>` но в `imports` только `ProductCard`, dev напишет:
   ```
   [Flint] <product-cardd> is used in <product-list>'s template but not declared
   in its imports: [...]. Add the class to imports.
   ```

Отключить warning в production — `setDevMode(false)` из `@flint/core`.

### Тэги из пакетов — то же правило

Компоненты из `@flint/router`, `@flint/forms`, `@flint/animations` и т.д. — никаких особенностей. Используете `<router-link>` в шаблоне? Перечислите `RouterLink` в `imports`:

```ts
import { Component, FlintElement, html } from '@flint/core';
import { RouterLink } from '@flint/router';

@Component({
  selector: 'site-header',
  shadow: 'none',
  imports: [RouterLink],
})
export class SiteHeader extends FlintElement {
  render() {
    return html`
      <header>
        <router-link to="/">Home</router-link>
        <router-link to="/products">Products</router-link>
      </header>
    `;
  }
}
```

Импорт пакета **не** регистрирует его компоненты глобально. Класс должен быть в каком-то `imports`-объявлении в вашем коде (или зарегистрирован через `bootstrap()` / `ensureRegistered()`).

### Транзитивная регистрация

Если `<product-list>` имеет `imports: [ProductCard]`, а сам `ProductCard` — `imports: [FavoriteButton, PriceTag]`, то достаточно перечислить `ProductCard` в `imports` `<product-list>`. Фреймворк рекурсивно зарегистрирует весь граф.

Достаточно списка того, что **ваш** шаблон использует. Не перечисляйте «внуков» — это утечка деталей реализации `ProductCard` в `ProductList`.

### Правила селектора

- Lowercase kebab-case (`my-thing`)
- Минимум один дефис (требование Custom Elements)
- Глобально уникален — повторная регистрация другого класса с тем же селектором кидает ошибку

### Shadow DOM

| Значение | Поведение |
|---|---|
| `'open'` (по умолчанию) | Создаётся shadow root, стили инкапсулированы |
| `'closed'` | То же, но shadowRoot не доступен снаружи |
| `'none'` | Без shadow DOM — нужно когда хотите чтобы глобальные стили (Tailwind) работали |

### Constructable styles

```ts
const sheet = new CSSStyleSheet();
sheet.replaceSync(`button { background: orange; }`);

@Component({ selector: 'styled-btn', styles: sheet })
class StyledBtn extends FlintElement { … }
```

Или хелпер `css`:

```ts
import { css } from '@flint/core';

@Component({
  selector: 'styled-btn',
  styles: css`button { background: orange; }`,
})
```

## Запуск приложения — `bootstrap()`

У Flint-приложения ровно один корневой якорь: один вызов `bootstrap(RootClass)` при старте. Регистрирует root и его транзитивные `imports`, создаёт элемент, добавляет в host.

```ts
import { bootstrap } from '@flint/core';
import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { AppRoot } from './app-root.js';

createRouter(routes);
bootstrap(AppRoot);                    // → в document.body
// bootstrap(AppRoot, '#app');         // → CSS-селектор
// bootstrap(AppRoot, someElement);    // → конкретный Element
```

`bootstrap` — **единственная** явная точка входа. После вызова остальное дерево оживает через декларации `imports` — никаких больше глобалов, никаких больше side-effect'ов.

### Library / lazy-route ситуации

Два редких случая когда `imports` не покрывает:

1. **Lazy-route компоненты** — загружаются через `() => import('./page.js')`, их класс не в чьих-то `imports` при старте. Регистрируйте явно когда роутер их резолвит, или вызовите `ensureRegistered(PageClass)` в `main.ts` для известных маршрутов.
2. **Library-код, создающий элементы императивно** — например `document.createElement('my-toast')` из сервиса. Вызовите `ensureRegistered(MyToast)` один раз при setup'е сервиса.

```ts
import { ensureRegistered } from '@flint/core';
import { ToastList } from './toast-list.js';

ensureRegistered(ToastList);   // явно; тот же эффект что и в imports[] кого-то
```

Это всё API: `bootstrap` для root'а, `imports` для задекларированных детей, `ensureRegistered` для всего остального.

## Lifecycle

Два опциональных хука:

```ts
class Foo extends FlintElement implements OnMount, OnUnmount {
  onMount()   { /* после первого рендера, элемент в DOM */ }
  onUnmount() { /* при удалении из DOM */ }
}
```

| Фаза | Что происходит |
|---|---|
| `constructor()` | Создаётся injector. Не трогайте DOM здесь. |
| `connectedCallback` (браузер) | Рендер. Запускаются эффекты. Срабатывает `onMount()`. |
| `disconnectedCallback` (браузер) | Срабатывают disposer'ы. Mounted-парты диспозятся. Срабатывает `onUnmount()`. Injector диспозится. |

Можно реализовать любой, оба или ни одного. Это обычные методы, не сигналы.

## Inputs (пропсы)

Используйте `input()` для декларации реактивного пропа. Поле работает и как **DOM-атрибут**, и как **JS-свойство** хост-элемента.

```ts
import { Component, FlintElement, html, input } from '@flint/core';

@Component({ selector: 'price-tag', shadow: 'none' })
export class PriceTag extends FlintElement {
  amount = input(0);              // <price-tag amount="42">
  currency = input('USD');         // <price-tag currency="EUR">
  render() {
    return html`<span>${() => `${this.amount.value} ${this.currency.value}`}</span>`;
  }
}
```

`input()` возвращает `InputSignal<T>` — read-only сигнал, значение которому ставит родитель (через атрибут или свойство).

### Обязательные input'ы

```ts
product = input.required<Product>();
```

Если потребитель не передал input до mount'а — кидается ошибка.

### Преобразование типов из атрибутов

Атрибуты — строки. Flint выводит парсер из типа начального значения:
- `0` → coercion в число
- `false` → boolean (по присутствию атрибута)
- `''` → строка как есть

Для сложных объектов ставьте свойство напрямую:

```ts
const card = document.querySelector('product-card');
card.product = { id: 1, name: 'Widget' };
```

В шаблонах — синтаксис `.prop`:

```ts
html`<product-card .product=${someProduct}></product-card>`
```

## Outputs (события)

Компоненты испускают custom-события через `output()`:

```ts
import { Component, FlintElement, html, output } from '@flint/core';

@Component({ selector: 'add-to-cart', shadow: 'none' })
export class AddToCart extends FlintElement {
  added = output<{ id: number }>();      // испускает CustomEvent 'added'
  render() {
    return html`<button @click=${() => this.added.emit({ id: 42 })}>Add</button>`;
  }
}
```

Слушать через стандартные DOM-события:

```ts
html`<add-to-cart @added=${(e) => console.log(e.detail.id)}></add-to-cart>`
```

Имя события **совпадает с именем поля как есть** — никакой конвертации. `addedToCart = output()` диспатчит событие `'addedToCart'`, слушается как `@addedToCart=${...}` в шаблонах и `onAddedToCart={...}` в JSX. Одно правило, без особых случаев для multi-word native событий.

## `effect()`

Запустить побочный эффект, привязанный к lifecycle компонента:

```ts
class Clock extends FlintElement {
  now = signal(new Date());
  onMount() {
    effect(() => {
      const id = setInterval(() => { this.now.value = new Date(); }, 1000);
      return () => clearInterval(id);
    });
  }
  render() {
    return html`<time>${() => this.now.value.toLocaleTimeString()}</time>`;
  }
}
```

Disposer срабатывает автоматически при unmount.

## Error boundaries

Если `render()` бросает — Flint показывает дефолтный UI ошибки. Кастомизация через `onRenderError`:

```ts
class Card extends FlintElement implements OnRenderError {
  onRenderError(err: unknown) {
    return html`<div class="error">Ошибка: ${(err as Error).message}</div>`;
  }
  render() { /* … */ }
}
```

Полностью — в разделе [Error boundaries](/ru/core/error-boundaries/).
