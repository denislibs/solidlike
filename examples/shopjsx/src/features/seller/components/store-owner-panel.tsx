import { signal, derived, inject } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import { SellerService } from '~/features/seller/seller.service.js';
import { CategoryService } from '~/features/categories/category.service.js';
import type { Store } from '~/features/stores/domain.js';
import type { Product } from '~/features/products/domain.js';
import { formatMoney } from '~/shared/domain/money.js';
import { ORDER_STATUS_LABELS } from '~/features/orders/domain.js';
import { SellerProductForm } from './seller-product-form.js';
import { SellerStoreForm } from './seller-store-form.js';
import { RouterLink } from '@flint/router';
type Mode = 'idle' | 'add-product' | 'edit-store';

@Component({ selector: 'store-owner-panel', shadow: 'none', imports: [SellerProductForm, SellerStoreForm, RouterLink] })
export class StoreOwnerPanel extends FlintElement {
  #seller = inject(SellerService);
  #categories = inject(CategoryService);

  store = input<Store | null>(null, { type: Object });
  productCount = input<number>(0);
  productCreated = output<void>();
  storeUpdated = output<void>();

  #mode = signal<Mode>('idle');

  /** Orders for this store, taken from SellerService.orders. */
  #ordersForStore = derived(() => {
    const s = this.store.value;
    if (!s) return [];
    return this.#seller.orders.value.filter(o =>
      o.items.some(it => it.isMine && this.#seller.products.value.find(p => p.id === it.productId)?.storeId === s.id),
    );
  });

  #revenueForStore = derived(() => {
    const s = this.store.value;
    if (!s) return 0;
    let total = 0;
    for (const o of this.#seller.orders.value) {
      for (const it of o.items) {
        if (!it.isMine) continue;
        const p = this.#seller.products.value.find(p => p.id === it.productId);
        if (p?.storeId === s.id && o.status !== 'cancelled') {
          total += it.price * it.quantity;
        }
      }
    }
    return total;
  });

  #activeOrdersCount = derived(() => {
    return this.#ordersForStore.value.filter(o => o.status !== 'delivered' && o.status !== 'cancelled').length;
  });

  #setMode = (m: Mode) => () => { this.#mode.value = m; };
  #onProductCreated = () => {
    this.#mode.value = 'idle';
    this.productCreated.emit();
  };
  #onStoreSaved = () => {
    this.#mode.value = 'idle';
    this.storeUpdated.emit();
  };

  render() {
    return (
      <>{() => {
        const s = this.store.value;
        if (!s) return null;
        const orders = this.#ordersForStore.value;
        const revenue = this.#revenueForStore.value;
        const active = this.#activeOrdersCount.value;
        const mode = this.#mode.value;

        return (
          <section class="bg-gradient-to-br from-brand-50 to-violet-50 rounded-2xl border border-brand-100 p-5 space-y-4">
            <div class="flex items-center justify-between gap-3 flex-wrap">
              <div class="flex items-center gap-2">
                <span class="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-brand-700 bg-white rounded">
                  ⭐ Кабинет владельца
                </span>
                <span class="text-sm text-slate-600">Только вам видна эта панель</span>
              </div>
              <div class="flex flex-wrap gap-2">
                <button onClick={this.#setMode('add-product')}
                  class={mode === 'add-product'
                    ? 'px-3 py-2 bg-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-300 transition'
                    : 'px-3 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition'}>
                  {mode === 'add-product' ? 'Закрыть форму' : '+ Добавить товар'}
                </button>
                <button onClick={this.#setMode('edit-store')}
                  class={mode === 'edit-store'
                    ? 'px-3 py-2 bg-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-300 transition'
                    : 'px-3 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition'}>
                  {mode === 'edit-store' ? 'Закрыть' : '✎ Редактировать магазин'}
                </button>
                <router-link to="/seller"
                  class="px-3 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition">
                  Все мои магазины →
                </router-link>
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div class="bg-white rounded-xl p-3">
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium">Товаров</div>
                <div class="text-2xl font-bold text-slate-900 mt-1">{this.productCount.value}</div>
              </div>
              <div class="bg-white rounded-xl p-3">
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium">Заказов</div>
                <div class="text-2xl font-bold text-slate-900 mt-1">{orders.length}</div>
                {active > 0 ? <div class="text-xs text-amber-600 mt-0.5">{active} активных</div> : null}
              </div>
              <div class="bg-white rounded-xl p-3">
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium">Выручка</div>
                <div class="text-xl font-bold text-slate-900 mt-1 truncate">{formatMoney(revenue)}</div>
              </div>
              <div class="bg-white rounded-xl p-3">
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium">В избранном</div>
                <div class="text-2xl font-bold text-slate-900 mt-1">{s.favoriteCount}</div>
              </div>
            </div>

            {mode === 'add-product' ? (
              <div>
                <h3 class="text-sm font-semibold text-slate-900 mb-2">Новый товар в магазине</h3>
                <seller-product-form
                  stores={[s]}
                  categories={this.#categories.list.value}
                  locked-store-id={s.id}
                  onCreated={this.#onProductCreated}>
                </seller-product-form>
              </div>
            ) : null}

            {mode === 'edit-store' ? (
              <div>
                <h3 class="text-sm font-semibold text-slate-900 mb-2">Настройки магазина</h3>
                <seller-store-form store={s} onSaved={this.#onStoreSaved}></seller-store-form>
              </div>
            ) : null}

            {orders.length > 0 && mode === 'idle' ? (
              <div>
                <div class="flex items-center justify-between mb-2">
                  <h3 class="text-sm font-semibold text-slate-900">Последние заказы</h3>
                  <router-link to="/seller" class="text-xs text-brand-600 hover:underline">Все заказы →</router-link>
                </div>
                <div class="space-y-1.5">
                  {orders.slice(0, 4).map(o => {
                    const date = new Date(o.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
                    // Compute total for items from this store only.
                    let storeTotal = 0;
                    for (const it of o.items) {
                      if (!it.isMine) continue;
                      const p = this.#seller.products.value.find(p => p.id === it.productId);
                      if (p?.storeId === s.id) storeTotal += it.price * it.quantity;
                    }
                    return (
                      <router-link key={o.id} to={`/seller/order/${o.id}`}
                        class="bg-white rounded-lg px-3 py-2 flex items-center gap-3 text-sm hover:bg-slate-50 transition">
                        <div class="font-medium text-slate-900 truncate flex-shrink-0">{o.id}</div>
                        <span class="text-xs text-slate-500">{date}</span>
                        <span class="flex-1"></span>
                        <span class="text-xs text-slate-600">{ORDER_STATUS_LABELS[o.status]}</span>
                        <span class="font-medium text-slate-900 tabular-nums">{formatMoney(storeTotal)}</span>
                      </router-link>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>
        );
      }}</>
    );
  }
}

void ({} as Product);
