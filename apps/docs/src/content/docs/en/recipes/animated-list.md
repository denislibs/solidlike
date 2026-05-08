---
title: 'Recipe: Animated list'
description: Smooth FLIP-based reorder animations on sort and filter.
---

A list of items that animates smoothly when sorted or filtered, using `flipList` from `@flint/animations`.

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

  // Derived: re-sorted whenever sortKey or products change
  sorted = derived(() => {
    const k = this.sortKey.value;
    return [...this.products.value].sort((a, b) => {
      if (k === 'name') return a.name.localeCompare(b.name);
      return a.price - b.price;
    });
  });

  // Callback ref: attaches flipList when the grid mounts
  #flipDispose: (() => void) | null = null;
  #gridRef = (el: Element | null): void => {
    if (this.#flipDispose) { this.#flipDispose(); this.#flipDispose = null; }
    if (el) this.#flipDispose = flipList(el, this.sorted, (p) => p.id, { duration: 300 });
  };

  render() {
    return html`
      <div>
        <button @click=${() => { this.sortKey.value = 'name'; }}>Sort by name</button>
        <button @click=${() => { this.sortKey.value = 'price'; }}>Sort by price</button>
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

## How `flipList` works

1. Subscribes to your signal **synchronously**, before the DOM updates
2. Captures `getBoundingClientRect()` of every keyed item
3. Lets the DOM update normally (Flint reorders nodes)
4. After paint, plays a `transform` animation from old → new position
5. Removes transforms when done

The container must stay **mounted** across reorders. Putting the grid inside a conditional thunk (`${() => loading ? <a/> : <grid/>}`) breaks `flipList` because the container is destroyed and recreated.

## Keep the container stable

```ts
render() {
  return html`
    ${() => this.loading.value ? html`<spinner></spinner>` : null}

    <!-- Grid stays mounted; thunk returns [] during loading -->
    <div ref=${this.#gridRef} class="grid">
      ${() => this.loading.value ? [] : this.sorted.value.map(/* … */)}
    </div>
  `;
}
```
