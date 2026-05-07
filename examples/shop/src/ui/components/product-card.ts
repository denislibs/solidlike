import { Component, FlintElement, html, input } from '@flint/core';
import type { Product } from '../../domain/product.js';
import './price-tag.js';
import './favorite-button.js';
import './add-to-cart-button.js';

@Component({ selector: 'product-card', shadow: 'none' })
export class ProductCard extends FlintElement {
  product = input<Product | null>(null);

  protected render() {
    return html`${() => {
      const p = this.product.value;
      if (!p) return null;
      const href = `/product/${p.id}`;
      return html`
        <article class="group relative bg-white rounded-xl shadow-sm hover:shadow-md transition overflow-hidden flex flex-col">
          <router-link to=${href} class="block relative aspect-[4/3] overflow-hidden bg-slate-100">
            <img src=${p.image} alt=${p.name} loading="lazy" class="w-full h-full object-cover group-hover:scale-105 transition duration-300">
            ${!p.inStock ? html`<div class="absolute inset-0 bg-slate-900/40 flex items-center justify-center"><span class="px-3 py-1 bg-white text-slate-900 text-sm font-medium rounded">Нет в наличии</span></div>` : null}
          </router-link>
          <div class="absolute top-2 right-2 z-10">
            <favorite-button product-id=${p.id}></favorite-button>
          </div>
          <div class="p-4 flex-1 flex flex-col gap-3">
            <router-link to=${href} class="block">
              <h3 class="font-medium text-slate-900 line-clamp-2 hover:text-brand-600 transition">${p.name}</h3>
            </router-link>
            <div class="flex items-center justify-between mt-auto gap-2">
              <price-tag .amount=${p.price} size="md"></price-tag>
              <add-to-cart-button product-id=${p.id} ?in-stock=${p.inStock} size="sm"></add-to-cart-button>
            </div>
          </div>
        </article>
      `;
    }}`;
  }
}
