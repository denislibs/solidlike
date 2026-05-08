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

### `imports`

Другие классы Flint-компонентов, используемые в шаблоне. Перечисление их здесь:

1. **Принуждает к реальному ESM-импорту** — никаких `import './foo.js'` исключительно ради side-effect
2. **Гарантирует синхронную регистрацию** до рендера компонента, чтобы вложенные custom-элементы апгрейдились мгновенно
3. **Документирует граф зависимостей** — dev-warning ловит неизвестные тэги, сверяясь с этим списком

```ts
import { Component, FlintElement, html } from '@flint/core';
import { ProductCard } from './product-card.js';
import { Pagination } from './pagination.js';

@Component({
  selector: 'product-list',
  shadow: 'none',
  imports: [ProductCard, Pagination],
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

Рекурсивно: imports импортированного компонента тоже force-регистрируются. Достаточно перечислить компоненты верхнего уровня — транзитивные зависимости подхватятся автоматически.

В dev-режиме (по умолчанию) если в шаблоне встречается тэг-custom-элемент, который не зарегистрирован — Flint один раз пишет в консоль: `<some-tag> is not registered. <product-list> uses it but didn't list it in imports`. Отключить в production: `setDevMode(false)` из `@flint/core`.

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

Имя события строится из имени поля в kebab-case (`addedToCart` → `added-to-cart`).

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
