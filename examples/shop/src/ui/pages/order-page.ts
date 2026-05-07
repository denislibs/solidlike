import { Component, FlintElement, html, derived, inject } from '@flint/core';
import { OrderService } from '../../application/order.service.js';
import { CatalogService } from '../../application/catalog.service.js';
import { RouterService } from '@flint/router';
import { formatMoney, multiplyMoney } from '../../domain/money.js';
import { canCancel, isFinalStatus } from '../../domain/order.js';
import '../components/order-status-badge.js';
import '../components/order-timeline.js';
import '../components/delivery-info.js';

@Component({ selector: 'order-page', shadow: 'none' })
export class OrderPage extends FlintElement {
  #orders = inject(OrderService);
  #catalog = inject(CatalogService);
  #router = inject(RouterService);

  order = derived(() => {
    const id = this.#router.route.value?.params['id'];
    if (!id) return null;
    return this.#orders.byId(id) ?? null;
  });

  #onCancel = () => {
    const o = this.order.value;
    if (!o) return;
    if (!confirm('Отменить заказ?')) return;
    this.#orders.cancel(o.id);
  };

  #onAdvance = () => {
    const o = this.order.value;
    if (!o) return;
    this.#orders.advanceStatus(o.id);
  };

  protected render() {
    return html`${() => {
      const o = this.order.value;
      if (!o) {
        return html`
          <div class="max-w-3xl mx-auto px-4 py-16 text-center">
            <div class="text-4xl mb-3">🤷</div>
            <h2 class="text-xl font-semibold text-slate-900">Заказ не найден</h2>
            <router-link to="/orders" class="inline-block mt-4 text-brand-600 hover:underline">← К списку заказов</router-link>
          </div>
        `;
      }

      return html`
        <div class="max-w-5xl mx-auto px-4 py-6">
          <div class="text-sm text-slate-500 mb-4">
            <router-link to="/orders" class="hover:text-brand-600">← Все заказы</router-link>
          </div>

          <div class="flex items-center justify-between mb-6 flex-wrap gap-3">
            <div>
              <h1 class="text-2xl font-bold text-slate-900">Заказ ${o.id}</h1>
              <div class="text-sm text-slate-500 mt-1">от ${new Date(o.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
            </div>
            <order-status-badge status=${o.status}></order-status-badge>
          </div>

          ${o.status === 'pending' ? html`
            <div class="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 flex items-start gap-3">
              <div class="text-amber-600 text-xl">⏳</div>
              <div class="flex-1">
                <div class="font-medium text-amber-900">Ожидаем оплату</div>
                <div class="text-sm text-amber-700 mt-1">В демо-режиме оплата произойдёт автоматически через несколько секунд. Дождитесь смены статуса.</div>
              </div>
            </div>
          ` : null}

          ${o.status === 'delivered' ? html`
            <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-4 mb-6 flex items-start gap-3">
              <div class="text-emerald-600 text-xl">✓</div>
              <div class="flex-1">
                <div class="font-medium text-emerald-900">Заказ доставлен</div>
                <div class="text-sm text-emerald-700 mt-1">Спасибо за покупку! Будем рады видеть вас снова.</div>
              </div>
            </div>
          ` : null}

          ${o.status === 'cancelled' ? html`
            <div class="bg-rose-50 border border-rose-200 rounded-xl p-4 mb-6 flex items-start gap-3">
              <div class="text-rose-600 text-xl">✕</div>
              <div class="flex-1">
                <div class="font-medium text-rose-900">Заказ отменён</div>
                <div class="text-sm text-rose-700 mt-1">Если возникли вопросы — свяжитесь с поддержкой.</div>
              </div>
            </div>
          ` : null}

          <div class="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
            <div class="space-y-6">
              <section class="bg-white rounded-xl shadow-sm p-6">
                <h3 class="font-semibold text-slate-900 mb-4">Статус заказа</h3>
                <order-timeline .order=${o}></order-timeline>
              </section>

              <section class="bg-white rounded-xl shadow-sm">
                <h3 class="font-semibold text-slate-900 px-6 py-4 border-b border-slate-100">Состав заказа</h3>
                <div class="divide-y divide-slate-100">
                  ${o.items.map(it => {
                    const p = this.#catalog.byId(it.productId);
                    if (!p) return null;
                    return html`
                      <div key=${it.productId} class="px-6 py-4 flex items-center gap-4">
                        <router-link to=${`/product/${p.id}`} class="w-16 h-16 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0">
                          <img src=${p.image} alt=${p.name} class="w-full h-full object-cover">
                        </router-link>
                        <div class="flex-1 min-w-0">
                          <router-link to=${`/product/${p.id}`} class="block">
                            <div class="font-medium text-slate-900 truncate hover:text-brand-600 transition">${p.name}</div>
                          </router-link>
                          <div class="text-sm text-slate-500 mt-0.5">${formatMoney(p.price)} × ${it.quantity}</div>
                        </div>
                        <div class="font-semibold text-slate-900 text-sm">${formatMoney(multiplyMoney(p.price, it.quantity))}</div>
                      </div>
                    `;
                  })}
                </div>
                <div class="px-6 py-4 border-t border-slate-100 space-y-2 text-sm">
                  <div class="flex justify-between">
                    <span class="text-slate-600">Подытог</span>
                    <span class="text-slate-900">${formatMoney(o.subtotal)}</span>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-slate-600">Доставка</span>
                    <span class="text-slate-900">${o.shipping === 0 ? 'Бесплатно' : formatMoney(o.shipping)}</span>
                  </div>
                  <div class="flex justify-between text-base pt-2 border-t border-slate-100">
                    <span class="font-semibold text-slate-900">Итого</span>
                    <span class="font-semibold text-slate-900">${formatMoney(o.total)}</span>
                  </div>
                </div>
              </section>
            </div>

            <aside class="space-y-4 h-fit">
              <delivery-info .order=${o}></delivery-info>

              ${canCancel(o.status) ? html`
                <button @click=${this.#onCancel} class="w-full px-4 py-2.5 border border-rose-200 text-rose-700 rounded-lg font-medium text-sm hover:bg-rose-50 transition">
                  Отменить заказ
                </button>
              ` : null}

              ${!isFinalStatus(o.status) ? html`
                <div class="bg-slate-100 rounded-xl p-4">
                  <div class="text-xs text-slate-500 mb-2 font-medium">DEMO CONTROL</div>
                  <button @click=${this.#onAdvance} class="w-full px-3 py-2 bg-slate-900 text-white text-sm rounded-lg hover:bg-slate-700 transition">
                    ⏩ Перейти к следующему статусу
                  </button>
                  <p class="text-xs text-slate-500 mt-2">Только для демо: пропустить ожидание автоматического перехода.</p>
                </div>
              ` : null}
            </aside>
          </div>
        </div>
      `;
    }}`;
  }
}
export default OrderPage;
