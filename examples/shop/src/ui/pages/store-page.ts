import { Component, FlintElement, html, derived, inject, signal } from '@flint/core';
import type { OnMount } from '@flint/core';
import { StoreService } from '../../application/store.service.js';
import { CategoryService } from '../../application/category.service.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import { StoreRepository } from '../../infrastructure/store-repository.js';
import { RouterService } from '@flint/router';
import type { Product } from '../../domain/product.js';
import '../components/product-card.js';
import '../components/product-card-skeleton.js';

@Component({ selector: 'store-page', shadow: 'none' })
export class StorePage extends FlintElement implements OnMount {
  #stores = inject(StoreService);
  #categories = inject(CategoryService);
  #productRepo = inject(ProductRepository);
  #storeRepo = inject(StoreRepository);
  #router = inject(RouterService);

  #products = signal<Product[]>([]);
  #loading = signal<boolean>(false);

  store = derived(() => {
    const slug = this.#router.route.value?.params['slug'];
    if (!slug) return null;
    return this.#stores.bySlug(slug) ?? null;
  });

  categoryGroups = derived(() => {
    const list = this.#products.value;
    const groups = new Map<string, typeof list>();
    for (const p of list) {
      const arr = groups.get(p.categoryId) ?? [];
      arr.push(p);
      groups.set(p.categoryId, arr);
    }
    return groups;
  });

  onMount() {
    window.scrollTo(0, 0);
    this.effect(() => {
      const s = this.store.value;
      if (!s) return;
      void this.#loadProducts(s.id);
    });
  }

  async #loadProducts(storeId: string): Promise<void> {
    this.#loading.value = true;
    try {
      const result = await this.#productRepo.query({ storeId, limit: 200 });
      this.#products.value = result.items;
    } finally {
      this.#loading.value = false;
    }
  }

  render() {
    return html`${() => {
      const isLoadingStore = this.#storeRepo.isLoading.value;

      if (isLoadingStore) {
        return html`
          <div class="max-w-7xl mx-auto px-4 py-6 space-y-4">
            <div class="aspect-[4/1] rounded-2xl bg-slate-200 animate-pulse"></div>
            <div class="h-8 w-64 bg-slate-200 rounded animate-pulse"></div>
          </div>
        `;
      }

      const s = this.store.value;
      if (!s) {
        return html`
          <div class="max-w-3xl mx-auto px-4 py-16 text-center">
            <div class="text-4xl mb-3">🤷</div>
            <h2 class="text-xl font-semibold text-slate-900">Магазин не найден</h2>
            <router-link to="/" class="inline-block mt-4 text-brand-600 hover:underline">← На главную</router-link>
          </div>
        `;
      }

      const products = this.#products.value;
      const groups = this.categoryGroups.value;

      return html`
        <div class="max-w-7xl mx-auto px-4 py-6 space-y-6">
          <nav class="text-sm text-slate-500 flex items-center gap-2">
            <router-link to="/" class="hover:text-brand-600">Главная</router-link>
            <span>/</span>
            <span class="text-slate-700">${s.name}</span>
          </nav>

          <header class="rounded-2xl overflow-hidden bg-white shadow-sm">
            <div class="aspect-[4/1] bg-slate-100">
              <img src=${s.banner} alt="" class="w-full h-full object-cover">
            </div>
            <div class="p-6 flex flex-col sm:flex-row items-start sm:items-end gap-4 -mt-12 sm:-mt-16">
              <img src=${s.logo} alt=${s.name} class="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-4 border-white shadow-md object-cover bg-white flex-shrink-0">
              <div class="flex-1">
                <h1 class="text-2xl sm:text-3xl font-bold text-slate-900">${s.name}</h1>
                <div class="flex items-center gap-3 text-sm mt-2 flex-wrap">
                  <span class="flex items-center gap-1 text-amber-500">
                    <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                    <span class="font-semibold text-slate-900">${s.rating.toFixed(1)}</span>
                  </span>
                  <span class="text-slate-500">${s.reviewCount} отзывов</span>
                  <span class="text-slate-300">·</span>
                  <span class="text-slate-600">📍 ${s.city}</span>
                  <span class="text-slate-300">·</span>
                  <span class="text-slate-600">🚚 ${s.shippingDays.min}–${s.shippingDays.max} дн.</span>
                  <span class="text-slate-300">·</span>
                  <span class="text-slate-600">с ${s.yearFounded}</span>
                </div>
                <p class="text-slate-600 mt-3 text-sm leading-relaxed">${s.description}</p>
              </div>
              <div class="flex-shrink-0 flex flex-col items-end gap-1">
                <div class="text-2xl font-bold text-slate-900">${products.length}</div>
                <div class="text-xs text-slate-500 uppercase tracking-wide">товаров</div>
              </div>
            </div>
          </header>

          ${this.#loading.value ? html`
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              ${Array.from({ length: 5 }).map((_, i) => html`
                <product-card-skeleton key=${`sk-${i}`}></product-card-skeleton>
              `)}
            </div>
          ` : products.length === 0 ? html`
            <div class="bg-white rounded-xl p-12 text-center text-slate-500">
              <div class="text-4xl mb-3">📦</div>
              <div class="font-medium">У этого продавца пока нет товаров</div>
            </div>
          ` : html`
            <div class="space-y-6">
              ${Array.from(groups.entries()).map(([catId, list]) => {
                const cat = this.#categories.byId(catId);
                return html`
                  <section key=${catId}>
                    <div class="flex items-center justify-between mb-3">
                      <h2 class="text-lg font-bold text-slate-900 flex items-center gap-2">
                        ${cat ? html`<span class="text-2xl">${cat.icon}</span>` : null}
                        <span>${cat?.name ?? 'Товары'}</span>
                        <span class="text-sm font-normal text-slate-500">(${list.length})</span>
                      </h2>
                      ${cat ? html`<router-link to=${`/category/${cat.slug}`} class="text-sm text-brand-600 hover:underline">Вся категория →</router-link>` : null}
                    </div>
                    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                      ${list.map(p => html`<product-card key=${p.id} .product=${p}></product-card>`)}
                    </div>
                  </section>
                `;
              })}
            </div>
          `}
        </div>
      `;
    }}`;
  }
}
export default StorePage;
