import { html, derived, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { OrderService } from '../../application/order.service.js';
import { OrderCard } from '../components/order-card.js';
import { RouterLink } from '@flint/router';
@Component({ selector: 'orders-page', shadow: 'none', imports: [OrderCard, RouterLink] })
export class OrdersPage extends FlintElement {
  #orders = inject(OrderService);

  sorted = derived(() => {
    return this.#orders.orders.value
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  });

  render() {
    return html`
      <div class="max-w-5xl mx-auto px-4 py-6">
        <h1 class="text-2xl font-bold text-slate-900 mb-6">Мои заказы</h1>

        ${() => {
          const list = this.sorted.value;
          if (list.length === 0) {
            return html`
              <div class="bg-white rounded-xl shadow-sm p-12 text-center">
                <div class="text-5xl mb-4">📦</div>
                <h2 class="text-lg font-semibold text-slate-900 mb-2">Пока нет заказов</h2>
                <p class="text-slate-600 mb-6">Здесь появятся ваши заказы и история доставок</p>
                <router-link to="/" class="inline-block px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">
                  Перейти к покупкам
                </router-link>
              </div>
            `;
          }
          return html`
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              ${list.map(o => html`<order-card key=${o.id} .order=${o}></order-card>`)}
            </div>
          `;
        }}
      </div>
    `;
  }
}
export default OrdersPage;
