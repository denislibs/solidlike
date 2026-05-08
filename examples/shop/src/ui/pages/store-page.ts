import { Component, FlintElement, html, derived, inject, signal, effect } from '@flint/core';
import type { OnMount } from '@flint/core';
import { StoreService } from '../../application/store.service.js';
import { CategoryService } from '../../application/category.service.js';
import { SellerService } from '../../application/seller.service.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import { StoreRepository } from '../../infrastructure/store-repository.js';
import { RouterService, RouterLink } from '@flint/router';
import type { Product } from '../../domain/product.js';
import type { SortBy } from '../../application/catalog.service.js';
import { formatCount } from '../../domain/store.js';
import { ProductCard } from '../components/product-card.js';
import { ProductCardSkeleton } from '../components/product-card-skeleton.js';
import { StoreFavoriteButton } from '../components/store-favorite-button.js';
import { StoreOwnerPanel } from '../components/store-owner-panel.js';
@Component({ selector: 'store-page', shadow: 'none', imports: [ProductCard, ProductCardSkeleton, StoreFavoriteButton, StoreOwnerPanel, RouterLink] })
export class StorePage extends FlintElement implements OnMount {
  #stores = inject(StoreService);
  #categories = inject(CategoryService);
  #seller = inject(SellerService);
  #productRepo = inject(ProductRepository);
  #storeRepo = inject(StoreRepository);
  #router = inject(RouterService);

  #products = signal<Product[]>([]);
  #loading = signal<boolean>(false);
  #categoryFilter = signal<string | 'all'>('all');
  #sort = signal<SortBy>('popularity');

  isOwner = derived(() => {
    const s = this.store.value;
    if (!s) return false;
    return this.#seller.stores.value.some(own => own.id === s.id);
  });

  #onProductCreated = () => {
    const s = this.store.peek();
    if (s) void this.#loadProducts(s.id);
  };

  #onStoreUpdated = () => {
    void this.#storeRepo.refresh();
  };

  store = derived(() => {
    const slug = this.#router.route.value?.params['slug'];
    if (!slug) return null;
    return this.#stores.bySlug(slug) ?? null;
  });

  filtered = derived(() => {
    const cat = this.#categoryFilter.value;
    const list = this.#products.value;
    return cat === 'all' ? list : list.filter(p => p.categoryId === cat);
  });

  storeCategories = derived(() => {
    const ids = new Set(this.#products.value.map(p => p.categoryId));
    return this.#categories.list.value.filter(c => ids.has(c.id));
  });

  onMount() {
    window.scrollTo(0, 0);
    effect(() => {
      const s = this.store.value;
      if (!s) return;
      void this.#loadProducts(s.id);
    });
  }

  async #loadProducts(storeId: string): Promise<void> {
    this.#loading.value = true;
    try {
      const result = await this.#productRepo.query({ storeId, limit: 200, sort: this.#sort.peek() });
      this.#products.value = result.items;
    } finally {
      this.#loading.value = false;
    }
  }

  #onCategoryChange = (e: Event) => {
    this.#categoryFilter.value = (e.target as HTMLSelectElement).value;
  };

  #onSortChange = async (e: Event) => {
    this.#sort.value = (e.target as HTMLSelectElement).value as SortBy;
    const s = this.store.peek();
    if (s) await this.#loadProducts(s.id);
  };

  render() {
    return html`${() => {
      const isLoadingStore = this.#storeRepo.isLoading.value;

      if (isLoadingStore) {
        return html`
          <div class="max-w-7xl mx-auto px-4 py-4 space-y-3">
            <div class="h-16 rounded-xl bg-slate-200 animate-pulse"></div>
            <div class="aspect-[5/1] rounded-xl bg-slate-200 animate-pulse"></div>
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

      const products = this.filtered.value;
      const totalProducts = this.#products.value.length;
      const cats = this.storeCategories.value;

      return html`
        <div class="max-w-7xl mx-auto px-4 py-3 space-y-3">
          <nav class="text-sm text-slate-500 flex items-center gap-2">
            <router-link to="/" class="hover:text-brand-600">Главная</router-link>
            <span class="text-slate-300">/</span>
            <span class="text-slate-700">${s.name}</span>
          </nav>

          <header class="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap">
            <img src=${s.logo} alt=${s.name} class="w-12 h-12 rounded-xl object-cover bg-slate-100 flex-shrink-0">
            <div class="flex-1 min-w-0">
              <div class="text-base font-bold text-slate-900 truncate">${s.name}</div>
              <div class="text-xs text-slate-500 flex items-center gap-2 flex-wrap mt-0.5">
                <span>${s.subtitle}</span>
                <span class="text-slate-300">·</span>
                <span>1 магазин</span>
                <span class="text-slate-300">·</span>
                <span>${formatCount(s.orderCount)} заказов</span>
              </div>
            </div>
            <div class="flex-shrink-0">
              <store-favorite-button
                store-id=${s.id}
                .isFavorited=${s.isFavorited ?? false}
                .favoriteCount=${s.favoriteCount}>
              </store-favorite-button>
            </div>
          </header>

          <div class="rounded-2xl overflow-hidden bg-white shadow-sm">
            <div class="aspect-[5/1] bg-slate-100">
              <img src=${s.banner} alt="" class="w-full h-full object-cover">
            </div>
          </div>

          ${this.isOwner.value ? html`
            <store-owner-panel
              .store=${s}
              .productCount=${totalProducts}
              @product-created=${this.#onProductCreated}
              @store-updated=${this.#onStoreUpdated}>
            </store-owner-panel>
          ` : null}

          <div class="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap sticky top-[60px] z-10">
            <label class="text-sm text-slate-700 flex items-center gap-2">
              <span>Категория</span>
              <select
                .value=${this.#categoryFilter}
                @change=${this.#onCategoryChange}
                class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-brand-500">
                <option value="all">Все (${totalProducts})</option>
                ${cats.map(c => {
                  const count = this.#products.value.filter(p => p.categoryId === c.id).length;
                  return html`<option value=${c.id}>${c.name} (${count})</option>`;
                })}
              </select>
            </label>
            <div class="flex-1"></div>
            <select
              .value=${this.#sort}
              @change=${this.#onSortChange}
              class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-brand-500">
              <option value="popularity">Популярные</option>
              <option value="price-asc">Сначала дешевле</option>
              <option value="price-desc">Сначала дороже</option>
              <option value="rating">По рейтингу</option>
              <option value="newest">Новинки</option>
            </select>
          </div>

          ${this.#loading.value ? html`
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              ${Array.from({ length: 5 }).map((_, i) => html`
                <product-card-skeleton key=${`sk-${i}`}></product-card-skeleton>
              `)}
            </div>
          ` : products.length === 0 ? html`
            <div class="bg-white rounded-2xl p-12 text-center text-slate-500">
              <div class="text-4xl mb-3">📦</div>
              <div class="font-medium">У этого продавца пока нет товаров</div>
            </div>
          ` : html`
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              ${products.map(p => html`<product-card key=${p.id} .product=${p}></product-card>`)}
            </div>
          `}
        </div>
      `;
    }}`;
  }
}
export default StorePage;
