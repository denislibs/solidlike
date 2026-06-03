import { signal, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { SellerService } from '~/features/seller/seller.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import { CategoryService } from '~/features/categories/category.service.js';
import { RouterService, RouterLink } from '@flint/router';
import { formatMoney } from '~/shared/domain/money.js';
import { SellerStoreForm } from '../components/seller-store-form.js';
import { SellerProductForm } from '../components/seller-product-form.js';
import { SellerOrders } from '../components/seller-orders.js';
@Component({ selector: 'seller-page', shadow: 'none', imports: [SellerStoreForm, SellerProductForm, SellerOrders, RouterLink] })
export class SellerPage extends FlintElement implements OnMount {
  #seller = inject(SellerService);
  #auth = inject(AuthService);
  #categories = inject(CategoryService);
  #router = inject(RouterService);

  #showStoreForm = signal<boolean>(false);
  #showProductForm = signal<boolean>(false);

  onMount() {
    window.scrollTo(0, 0);
  }

  #toggleStoreForm = () => { this.#showStoreForm.value = !this.#showStoreForm.peek(); };
  #toggleProductForm = () => { this.#showProductForm.value = !this.#showProductForm.peek(); };

  #onStoreCreated = () => { this.#showStoreForm.value = false; };
  #onProductCreated = () => { this.#showProductForm.value = false; };

  #onDeleteProduct = (id: string) => async () => {
    if (!confirm('Удалить этот товар?')) return;
    await this.#seller.deleteProduct(id);
  };

  render() {
    return (
      <>{() => {
        const user = this.#auth.user.value;
        if (!user) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">🔐</div>
              <h2 class="text-xl font-semibold text-slate-900 mb-2">Войдите как продавец</h2>
              <router-link to="/login" class="inline-block mt-4 px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">Войти</router-link>
            </div>
          );
        }
        const isSeller = user.role === 'seller' || user.role === 'both';
        if (!isSeller) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">🏪</div>
              <h2 class="text-xl font-semibold text-slate-900 mb-2">Станьте продавцом</h2>
              <p class="text-slate-600 mb-6">Чтобы создавать магазины и товары, активируйте роль продавца</p>
              <button onClick={async () => { await this.#auth.becomeSeller(); }}
                class="inline-block px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">
                Стать продавцом
              </button>
            </div>
          );
        }

        const stores = this.#seller.stores.value;
        const products = this.#seller.products.value;
        const cats = this.#categories.list.value;

        return (
          <div class="max-w-7xl mx-auto px-4 py-6 space-y-6">
            <div>
              <h1 class="text-2xl font-bold text-slate-900">Кабинет продавца</h1>
              <p class="text-slate-600 mt-1 text-sm">Управляйте своими магазинами и товарами</p>
            </div>

            {/* Stores section */}
            <section class="bg-white rounded-2xl shadow-sm p-6">
              <div class="flex items-center justify-between mb-4">
                <h2 class="text-lg font-bold text-slate-900">Мои магазины ({stores.length})</h2>
                <button onClick={this.#toggleStoreForm}
                  class={() => this.#showStoreForm.value
                    ? 'px-4 py-2 bg-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-300 transition'
                    : 'px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition'}>
                  {() => this.#showStoreForm.value ? 'Отменить' : '+ Создать магазин'}
                </button>
              </div>

              {() => this.#showStoreForm.value ? (
                <div class="mb-6">
                  <seller-store-form onCreated={this.#onStoreCreated}></seller-store-form>
                </div>
              ) : null}

              {stores.length === 0 ? (
                <div class="text-center py-8 text-slate-500">
                  <div class="text-4xl mb-2">📦</div>
                  <p>У вас пока нет магазинов. Создайте первый!</p>
                </div>
              ) : (
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {stores.map(s => (
                    <router-link key={s.id} to={`/store/${s.slug}`}
                      class="group flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-brand-300 hover:bg-slate-50 transition">
                      <img src={s.logo} alt={s.name} class="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                      <div class="flex-1 min-w-0">
                        <div class="font-medium text-slate-900 truncate group-hover:text-brand-600">{s.name}</div>
                        <div class="text-xs text-slate-500">{s.city} · ★ {s.rating.toFixed(1)}</div>
                      </div>
                    </router-link>
                  ))}
                </div>
              )}
            </section>

            {/* Products section */}
            <section class="bg-white rounded-2xl shadow-sm p-6">
              <div class="flex items-center justify-between mb-4">
                <h2 class="text-lg font-bold text-slate-900">Мои товары ({products.length})</h2>
                <button onClick={this.#toggleProductForm}
                  disabled={stores.length === 0}
                  class={() => stores.length === 0
                    ? 'px-4 py-2 bg-slate-200 text-slate-400 rounded-lg text-sm font-medium cursor-not-allowed'
                    : this.#showProductForm.value
                      ? 'px-4 py-2 bg-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-300 transition'
                      : 'px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition'}>
                  {() => this.#showProductForm.value ? 'Отменить' : '+ Добавить товар'}
                </button>
              </div>

              {() => this.#showProductForm.value && stores.length > 0 ? (
                <div class="mb-6">
                  <seller-product-form stores={stores} categories={cats} onCreated={this.#onProductCreated}></seller-product-form>
                </div>
              ) : null}

              {stores.length === 0 ? (
                <div class="text-center py-6 text-slate-500 text-sm">
                  Сначала создайте магазин — товары добавляются в него.
                </div>
              ) : products.length === 0 ? (
                <div class="text-center py-8 text-slate-500">
                  <div class="text-4xl mb-2">📋</div>
                  <p>У вас пока нет товаров</p>
                </div>
              ) : (
                <div class="overflow-x-auto -mx-2">
                  <table class="min-w-full text-sm">
                    <thead class="text-left text-xs text-slate-500 uppercase">
                      <tr>
                        <th class="px-2 py-2">Товар</th>
                        <th class="px-2 py-2">Магазин</th>
                        <th class="px-2 py-2">Цена</th>
                        <th class="px-2 py-2">Наличие</th>
                        <th class="px-2 py-2"></th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      {products.map(p => {
                        const store = stores.find(s => s.id === p.storeId);
                        return (
                          <tr key={p.id}>
                            <td class="px-2 py-3">
                              <router-link to={`/product/${p.id}`} class="flex items-center gap-3 hover:text-brand-600">
                                <img src={p.images[0]} alt="" class="w-10 h-10 rounded-lg bg-slate-50 object-contain p-1 flex-shrink-0" />
                                <div class="min-w-0">
                                  <div class="font-medium text-slate-900 truncate max-w-xs">{p.name}</div>
                                  <div class="text-xs text-slate-500">{p.brand} · {p.sku}</div>
                                </div>
                              </router-link>
                            </td>
                            <td class="px-2 py-3 text-slate-600">{store?.name ?? '—'}</td>
                            <td class="px-2 py-3 font-medium text-slate-900">{formatMoney(p.price)}</td>
                            <td class="px-2 py-3">
                              {p.inStock
                                ? <span class="text-emerald-700 text-xs font-medium">✓ В наличии</span>
                                : <span class="text-rose-600 text-xs font-medium">Нет</span>}
                            </td>
                            <td class="px-2 py-3 text-right">
                              <button onClick={this.#onDeleteProduct(p.id)}
                                class="text-xs text-rose-600 hover:text-rose-700 hover:underline">
                                Удалить
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Orders section */}
            <section class="bg-white rounded-2xl shadow-sm p-6">
              <div class="flex items-center justify-between mb-4">
                <div>
                  <h2 class="text-lg font-bold text-slate-900">Заказы покупателей ({this.#seller.orders.value.length})</h2>
                  <p class="text-xs text-slate-500 mt-0.5">Заказы, в которые входят ваши товары. Здесь же управляется статус.</p>
                </div>
              </div>
              <seller-orders></seller-orders>
            </section>
          </div>
        );
      }}</>
    );
  }
}
export default SellerPage;
