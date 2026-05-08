---
title: 'Рецепт: Анимированный список'
description: Плавные FLIP-перестановки при сортировке и фильтрации.
---

Список с плавной анимацией при сортировке/фильтрации через `flipList` из `@flint/animations`.

```ts
import { Component, FlintElement, html, signal, derived } from '@flint/core';
import { flipList } from '@flint/animations';

interface Product { id: number; name: string; price: number; }

@Component({ selector: 'product-list', shadow: 'none' })
export class ProductList extends FlintElement {
  products = signal<Product[]>([
    { id: 1, name: 'Widget', price: 99 },
    { id: 2, name: 'Gadget', price: 49 },
    { id: 3, name: 'Doohickey', price: 199 },
  ]);

  sortKey = signal<'name' | 'price'>('name');

  // Derived: пересортирован при изменении sortKey или products
  sorted = derived(() => {
    const k = this.sortKey.value;
    return [...this.products.value].sort((a, b) => {
      if (k === 'name') return a.name.localeCompare(b.name);
      return a.price - b.price;
    });
  });

  // Callback-ref: подключает flipList при mount'е сетки
  #flipDispose: (() => void) | null = null;
  #gridRef = (el: Element | null): void => {
    if (this.#flipDispose) { this.#flipDispose(); this.#flipDispose = null; }
    if (el) this.#flipDispose = flipList(el, this.sorted, (p) => p.id, { duration: 300 });
  };

  render() {
    return html`
      <div>
        <button @click=${() => { this.sortKey.value = 'name'; }}>По имени</button>
        <button @click=${() => { this.sortKey.value = 'price'; }}>По цене</button>
      </div>

      <div ref=${this.#gridRef} class="grid">
        ${() => this.sorted.value.map(p => html`
          <div key=${p.id} class="card">
            <strong>${p.name}</strong>
            <span>$${p.price}</span>
          </div>
        `)}
      </div>
    `;
  }
}
```

## Как работает `flipList`

1. **Синхронно** подписывается на ваш сигнал, до обновления DOM
2. Захватывает `getBoundingClientRect()` каждого keyed-элемента
3. Даёт DOM обновиться нормально (Flint переставляет узлы)
4. После paint'а проигрывает `transform`-анимацию из старой → новой позиции
5. Убирает transforms по завершению

Контейнер должен **оставаться смонтированным** между перестановками. Если поместить grid внутрь условного thunk'а (`${() => loading ? <a/> : <grid/>}`) — `flipList` сломается, потому что контейнер разрушится и пересоздастся.

## Стабильный контейнер

```ts
render() {
  return html`
    ${() => this.loading.value ? html`<spinner></spinner>` : null}

    <!-- Grid остаётся смонтированным; thunk возвращает [] на время загрузки -->
    <div ref=${this.#gridRef} class="grid">
      ${() => this.loading.value ? [] : this.sorted.value.map(/* … */)}
    </div>
  `;
}
```
