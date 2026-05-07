import { Component, FlintElement, html, derived, inject } from '@flint/core';
import type { OnMount } from '@flint/core';
import { CatalogService } from '../../application/catalog.service.js';
import { CartService } from '../../application/cart.service.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import { RouterService } from '@flint/router';
import { CATEGORIES } from '../../domain/product.js';
import { formatMoney } from '../../domain/money.js';
import '../components/price-tag.js';
import '../components/favorite-button.js';
import '../components/qty-input.js';

@Component({ selector: 'product-page', shadow: 'none' })
export class ProductPage extends FlintElement implements OnMount {
  #catalog = inject(CatalogService);
  #cart = inject(CartService);
  #repo = inject(ProductRepository);
  #router = inject(RouterService);

  product = derived(() => {
    const id = this.#router.route.value?.params['id'];
    if (!id) return null;
    return this.#catalog.byId(id) ?? null;
  });

  qty = derived(() => {
    const p = this.product.value;
    if (!p) return 1;
    const item = this.#cart.items.value.find(it => it.productId === p.id);
    return item?.quantity ?? 1;
  });

  onMount() {
    window.scrollTo(0, 0);
  }

  #onAddToCart = () => {
    const p = this.product.value;
    if (!p || !p.inStock) return;
    if (!this.#cart.has(p.id)) this.#cart.add(p.id);
  };

  #onQtyChange = (e: Event) => {
    const next = (e as CustomEvent<number>).detail;
    const p = this.product.value;
    if (!p) return;
    if (this.#cart.has(p.id)) this.#cart.setQuantity(p.id, next);
    else this.#cart.add(p.id, next);
  };

  #onCheckout = () => {
    void this.#router.push('/cart');
  };

  protected render() {
    return html`${() => {
      // Skeleton while products are still loading from the network.
      if (this.#repo.isLoading.value) {
        return html`
          <div class="max-w-6xl mx-auto px-4 py-6">
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-8 bg-white rounded-2xl shadow-sm p-6">
              <div class="aspect-[4/3] rounded-xl bg-slate-200 animate-pulse"></div>
              <div class="flex flex-col gap-4">
                <div class="h-3 w-20 bg-slate-200 rounded animate-pulse"></div>
                <div class="h-7 bg-slate-200 rounded animate-pulse"></div>
                <div class="h-4 bg-slate-200 rounded w-5/6 animate-pulse"></div>
                <div class="h-4 bg-slate-200 rounded w-3/4 animate-pulse"></div>
                <div class="h-4 bg-slate-200 rounded w-2/3 animate-pulse"></div>
                <div class="border-t border-slate-100 pt-4">
                  <div class="h-8 w-32 bg-slate-200 rounded animate-pulse"></div>
                </div>
                <div class="flex gap-3 mt-2">
                  <div class="h-10 w-28 bg-slate-200 rounded animate-pulse"></div>
                  <div class="h-10 flex-1 bg-slate-200 rounded animate-pulse"></div>
                </div>
              </div>
            </div>
          </div>
        `;
      }

      const p = this.product.value;
      if (!p) {
        return html`
          <div class="max-w-3xl mx-auto px-4 py-16 text-center">
            <div class="text-4xl mb-3">🤷</div>
            <h2 class="text-xl font-semibold text-slate-900">Товар не найден</h2>
            <router-link to="/" class="inline-block mt-4 text-brand-600 hover:underline">← К каталогу</router-link>
          </div>
        `;
      }
      const cat = CATEGORIES.find(c => c.id === p.category);
      const inCart = this.#cart.has(p.id);

      return html`
        <div class="max-w-6xl mx-auto px-4 py-6">
          <div class="text-sm text-slate-500 mb-4">
            <router-link to="/" class="hover:text-brand-600">Каталог</router-link>
            <span class="mx-2">/</span>
            <span>${cat?.label ?? p.category}</span>
          </div>

          <div class="grid grid-cols-1 lg:grid-cols-2 gap-8 bg-white rounded-2xl shadow-sm p-6">
            <div class="relative aspect-[4/3] rounded-xl overflow-hidden bg-slate-100">
              <img src=${p.image} alt=${p.name} class="w-full h-full object-cover">
              <div class="absolute top-3 right-3">
                <favorite-button product-id=${p.id}></favorite-button>
              </div>
              ${!p.inStock ? html`
                <div class="absolute bottom-3 left-3 px-3 py-1 bg-rose-500 text-white text-sm font-medium rounded-full">Нет в наличии</div>
              ` : null}
            </div>

            <div class="flex flex-col gap-4">
              <div>
                <div class="text-xs text-brand-600 font-semibold uppercase tracking-wide">${cat?.label ?? p.category}</div>
                <h1 class="text-2xl font-bold text-slate-900 mt-1">${p.name}</h1>
              </div>

              <p class="text-slate-700 leading-relaxed">${p.description}</p>

              <div class="flex items-center gap-1 text-sm text-slate-600">
                <span class="text-amber-500">★</span>
                <span class="font-medium">${(p.popularity / 20).toFixed(1)}</span>
                <span class="text-slate-400">·</span>
                <span>${p.popularity > 80 ? 'Хит продаж' : p.popularity > 60 ? 'Популярный' : 'В наличии'}</span>
              </div>

              <div class="border-t border-slate-100 pt-4">
                <price-tag .amount=${p.price} size="lg"></price-tag>
              </div>

              ${p.inStock ? html`
                <div class="flex items-center gap-3 mt-2">
                  <qty-input .value=${this.qty.value} min="1" max="99" @changed=${this.#onQtyChange}></qty-input>
                  ${inCart ? html`
                    <button @click=${this.#onCheckout} class="flex-1 px-6 py-3 bg-emerald-600 text-white font-medium rounded-lg hover:bg-emerald-700 transition">
                      ✓ В корзине · Перейти в корзину
                    </button>
                  ` : html`
                    <button @click=${this.#onAddToCart} class="flex-1 px-6 py-3 bg-brand-600 text-white font-medium rounded-lg hover:bg-brand-700 transition">
                      Добавить в корзину
                    </button>
                  `}
                </div>
              ` : html`
                <div class="mt-2 px-4 py-3 bg-slate-100 text-slate-600 rounded-lg text-sm">
                  Этот товар сейчас недоступен. Загляните позже.
                </div>
              `}

              <div class="mt-2 text-xs text-slate-500">
                Доставка от ${formatMoney(50000)} · Бесплатно при заказе от ${formatMoney(5_000_000)}
              </div>
            </div>
          </div>
        </div>
      `;
    }}`;
  }
}
