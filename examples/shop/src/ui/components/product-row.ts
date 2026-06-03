import { html } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import type { Product } from '../../domain/product.js';
import { ProductCard } from './product-card.js';
@Component({ selector: 'product-row', shadow: 'none', imports: [ProductCard] })
export class ProductRow extends FlintElement {
  products = input<Product[]>([], { type: Array });

  render() {
    return html`${() => {
      const list = this.products.value;
      if (list.length === 0) return null;
      return html`
        <div class="overflow-x-auto -mx-4 px-4 scroll-smooth snap-x snap-mandatory">
          <div class="flex gap-3 pb-2">
            ${list.map(p => html`
              <div key=${p.id} class="snap-start flex-shrink-0 w-[200px] sm:w-[220px]">
                <product-card .product=${p}></product-card>
              </div>
            `)}
          </div>
        </div>
      `;
    }}`;
  }
}
