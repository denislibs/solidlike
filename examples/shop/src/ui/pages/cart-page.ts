import { html, derived, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { CartService } from '../../application/cart.service.js';
import { AuthService } from '../../application/auth.service.js';
import { RouterService, RouterLink } from '@flint/router';
import { formatMoney, addMoney, multiplyMoney } from '../../domain/money.js';
import { QtyInput } from '../components/qty-input.js';
import { PriceTag } from '../components/price-tag.js';
@Component({ selector: 'cart-page', shadow: 'none', imports: [QtyInput, PriceTag, RouterLink] })
export class CartPage extends FlintElement {
  #cart = inject(CartService);
  #auth = inject(AuthService);
  #router = inject(RouterService);

  shippingEstimate = derived(() => {
    const sub = this.#cart.subtotal.value;
    return sub >= 5_000_000 ? 0 : 50_000;
  });

  totalEstimate = derived(() => addMoney(this.#cart.subtotal.value, this.shippingEstimate.value));

  #onCheckout = () => {
    if (!this.#cart.isEmpty.value) void this.#router.push('/checkout');
  };

  render() {
    return html`
      <div class="max-w-5xl mx-auto px-4 py-6">
        <h1 class="text-2xl font-bold text-slate-900 mb-6">Корзина</h1>

        ${() => {
          if (!this.#auth.isAuthenticated.value) {
            return html`
              <div class="bg-white rounded-xl shadow-sm p-12 text-center">
                <div class="text-5xl mb-4">🔐</div>
                <h2 class="text-lg font-semibold text-slate-900 mb-2">Войдите, чтобы видеть корзину</h2>
                <p class="text-slate-600 mb-6">Корзина хранится на сервере и привязана к аккаунту</p>
                <router-link to="/login" class="inline-block px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">
                  Войти
                </router-link>
              </div>
            `;
          }
          if (this.#cart.isEmpty.value) {
            return html`
              <div class="bg-white rounded-xl shadow-sm p-12 text-center">
                <div class="text-5xl mb-4">🛒</div>
                <h2 class="text-lg font-semibold text-slate-900 mb-2">Корзина пуста</h2>
                <p class="text-slate-600 mb-6">Добавьте товары из каталога чтобы оформить заказ</p>
                <router-link to="/" class="inline-block px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">
                  Перейти к покупкам
                </router-link>
              </div>
            `;
          }
          return html`
            <div class="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
              <div class="bg-white rounded-xl shadow-sm divide-y divide-slate-100">
                ${this.#cart.items.value.map(item => html`
                  <div key=${item.productId} class="p-4 flex items-center gap-4">
                    <router-link to=${`/product/${item.productId}`} class="w-24 h-24 rounded-lg bg-slate-50 overflow-hidden flex-shrink-0">
                      <img src=${item.image} alt=${item.name} class="w-full h-full object-contain p-2">
                    </router-link>
                    <div class="flex-1 min-w-0">
                      <router-link to=${`/product/${item.productId}`} class="block">
                        <h3 class="font-medium text-slate-900 truncate hover:text-brand-600 transition">${item.name}</h3>
                      </router-link>
                      <div class="text-sm text-slate-500 mt-1">${formatMoney(item.price)} за шт.</div>
                    </div>
                    <qty-input
                      .value=${item.quantity}
                      min="1"
                      max="99"
                      @changed=${(e: CustomEvent<number>) => void this.#cart.setQuantity(item.productId, e.detail)}>
                    </qty-input>
                    <div class="w-28 text-right font-semibold text-slate-900">${formatMoney(multiplyMoney(item.price, item.quantity))}</div>
                    <button
                      @click=${() => void this.#cart.remove(item.productId)}
                      class="w-8 h-8 flex items-center justify-center rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      aria-label="Удалить">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                  </div>
                `)}
              </div>

              <aside class="bg-white rounded-xl shadow-sm p-5 h-fit space-y-4 sticky top-20">
                <h3 class="font-semibold text-slate-900">Итого</h3>

                <div class="space-y-2 text-sm">
                  <div class="flex justify-between">
                    <span class="text-slate-600">Товары (${this.#cart.count})</span>
                    <span class="text-slate-900">${() => formatMoney(this.#cart.subtotal.value)}</span>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-slate-600">Доставка</span>
                    <span class="text-slate-900">${() => this.shippingEstimate.value === 0 ? 'Бесплатно' : formatMoney(this.shippingEstimate.value)}</span>
                  </div>
                </div>

                <div class="pt-3 border-t border-slate-100 flex justify-between text-base">
                  <span class="font-semibold text-slate-900">К оплате</span>
                  <price-tag .amount=${this.totalEstimate.value} size="md"></price-tag>
                </div>

                <button
                  @click=${this.#onCheckout}
                  class="w-full px-4 py-3 bg-brand-600 text-white font-medium rounded-lg hover:bg-brand-700 transition">
                  Оформить заказ
                </button>

                <button
                  @click=${() => void this.#cart.clear()}
                  class="w-full px-4 py-2 text-sm text-slate-500 hover:text-slate-700 transition">
                  Очистить корзину
                </button>
              </aside>
            </div>
          `;
        }}
      </div>
    `;
  }
}
