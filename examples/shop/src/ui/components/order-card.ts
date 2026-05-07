import { Component, FlintElement, html, input, inject } from '@flint/core';
import type { Order } from '../../domain/order.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import { formatMoney } from '../../domain/money.js';
import './order-status-badge.js';

@Component({ selector: 'order-card', shadow: 'none' })
export class OrderCard extends FlintElement {
  order = input<Order | null>(null);

  #repo = inject(ProductRepository);

  protected render() {
    return html`${() => {
      const o = this.order.value;
      if (!o) return null;
      const date = new Date(o.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
      const itemsPreview = o.items.slice(0, 4)
        .map(it => this.#repo.byId(it.productId))
        .filter(p => p !== undefined);
      const moreCount = Math.max(0, o.items.length - itemsPreview.length);

      return html`
        <router-link to=${`/order/${o.id}`} class="block bg-white rounded-xl shadow-sm hover:shadow-md transition p-4 space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <div class="text-xs text-slate-500">${date}</div>
              <div class="font-semibold text-slate-900">${o.id}</div>
            </div>
            <order-status-badge status=${o.status}></order-status-badge>
          </div>

          <div class="flex gap-2">
            ${itemsPreview.map(p => html`
              <div class="w-14 h-14 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0">
                <img src=${p!.image} alt=${p!.name} class="w-full h-full object-cover">
              </div>
            `)}
            ${moreCount > 0 ? html`
              <div class="w-14 h-14 rounded-lg bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-600 flex-shrink-0">+${moreCount}</div>
            ` : null}
          </div>

          <div class="flex items-center justify-between text-sm pt-3 border-t border-slate-100">
            <span class="text-slate-600">${o.items.length} ${o.items.length === 1 ? 'товар' : 'товаров'}</span>
            <span class="font-semibold text-slate-900">${formatMoney(o.total)}</span>
          </div>
        </router-link>
      `;
    }}`;
  }
}
