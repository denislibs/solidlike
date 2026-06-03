import { derived, inject, signal, resource } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { StoreService } from '~/features/stores/store.service.js';
import { CategoryService } from '~/features/categories/category.service.js';
import { SellerService } from '~/features/seller/seller.service.js';
import { ProductRepository } from '~/features/products/repository.js';
import { StoreRepository } from '~/features/stores/repository.js';
import { RouterService, RouterLink } from '@flint/router';
import type { Product } from '~/features/products/domain.js';
import type { SortBy } from '~/features/catalog/catalog.service.js';
import { formatCount } from '~/features/stores/domain.js';
import { ProductCard } from '~/features/products/components/product-card.js';
import { ProductCardSkeleton } from '~/features/products/components/product-card-skeleton.js';
import { StoreFavoriteButton } from '../components/store-favorite-button.js';
import { StoreOwnerPanel } from '~/features/seller/components/store-owner-panel.js';
@Component({ selector: 'store-page', shadow: 'none', imports: [ProductCard, ProductCardSkeleton, StoreFavoriteButton, StoreOwnerPanel, RouterLink] })
export class StorePage extends FlintElement implements OnMount {
  #stores = inject(StoreService);
  #categories = inject(CategoryService);
  #seller = inject(SellerService);
  #productRepo = inject(ProductRepository);
  #storeRepo = inject(StoreRepository);
  #router = inject(RouterService);

  #categoryFilter = signal<string | 'all'>('all');
  #sort = signal<SortBy>('popularity');

  store = derived(() => {
    const slug = this.#router.route.value?.params['slug'];
    if (!slug) return null;
    return this.#stores.bySlug(slug) ?? null;
  });

  // Refetches when store id or sort changes; auto-aborts stale work.
  #res = resource<Product[]>(async () => {
    const s = this.store.value;
    if (!s) return [];
    const result = await this.#productRepo.query({
      storeId: s.id,
      limit: 200,
      sort: this.#sort.value,
    });
    return result.items;
  }, { initialValue: [] });

  isOwner = derived(() => {
    const s = this.store.value;
    if (!s) return false;
    return this.#seller.stores.value.some(own => own.id === s.id);
  });

  filtered = derived(() => {
    const cat = this.#categoryFilter.value;
    const list = this.#res.data.value ?? [];
    return cat === 'all' ? list : list.filter(p => p.categoryId === cat);
  });

  storeCategories = derived(() => {
    const list = this.#res.data.value ?? [];
    const ids = new Set(list.map(p => p.categoryId));
    return this.#categories.list.value.filter(c => ids.has(c.id));
  });

  onMount() {
    window.scrollTo(0, 0);
  }

  #onProductCreated = () => {
    this.#res.refetch();
  };

  #onStoreUpdated = () => {
    void this.#storeRepo.refresh();
  };

  #onCategoryChange = (e: Event) => {
    this.#categoryFilter.value = (e.target as HTMLSelectElement).value;
  };

  #onSortChange = (e: Event) => {
    this.#sort.value = (e.target as HTMLSelectElement).value as SortBy;
  };

  render() {
    return (
      <>{() => {
        const isLoadingStore = this.#storeRepo.isLoading.value;

        if (isLoadingStore) {
          return (
            <div class="max-w-7xl mx-auto px-4 py-4 space-y-3">
              <div class="h-16 rounded-xl bg-slate-200 animate-pulse"></div>
              <div class="aspect-[5/1] rounded-xl bg-slate-200 animate-pulse"></div>
            </div>
          );
        }

        const s = this.store.value;
        if (!s) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">🤷</div>
              <h2 class="text-xl font-semibold text-slate-900">Магазин не найден</h2>
              <router-link to="/" class="inline-block mt-4 text-brand-600 hover:underline">← На главную</router-link>
            </div>
          );
        }

        const allProducts = this.#res.data.value ?? [];
        const products = this.filtered.value;
        const totalProducts = allProducts.length;
        const cats = this.storeCategories.value;

        return (
          <div class="max-w-7xl mx-auto px-4 py-3 space-y-3">
            <nav class="text-sm text-slate-500 flex items-center gap-2">
              <router-link to="/" class="hover:text-brand-600">Главная</router-link>
              <span class="text-slate-300">/</span>
              <span class="text-slate-700">{s.name}</span>
            </nav>

            <header class="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap">
              <img src={s.logo} alt={s.name} class="w-12 h-12 rounded-xl object-cover bg-slate-100 flex-shrink-0" />
              <div class="flex-1 min-w-0">
                <div class="text-base font-bold text-slate-900 truncate">{s.name}</div>
                <div class="text-xs text-slate-500 flex items-center gap-2 flex-wrap mt-0.5">
                  <span>{s.subtitle}</span>
                  <span class="text-slate-300">·</span>
                  <span>1 магазин</span>
                  <span class="text-slate-300">·</span>
                  <span>{formatCount(s.orderCount)} заказов</span>
                </div>
              </div>
              <div class="flex-shrink-0">
                <store-favorite-button
                  store-id={s.id}
                  isFavorited={s.isFavorited ?? false}
                  favoriteCount={s.favoriteCount}>
                </store-favorite-button>
              </div>
            </header>

            <div class="rounded-2xl overflow-hidden bg-white shadow-sm">
              <div class="aspect-[5/1] bg-slate-100">
                <img src={s.banner} alt="" class="w-full h-full object-cover" />
              </div>
            </div>

            {this.isOwner.value ? (
              <store-owner-panel
                store={s}
                productCount={totalProducts}
                onProductCreated={this.#onProductCreated}
                onStoreUpdated={this.#onStoreUpdated}>
              </store-owner-panel>
            ) : null}

            <div class="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap sticky top-[60px] z-10">
              <label class="text-sm text-slate-700 flex items-center gap-2">
                <span>Категория</span>
                <select
                  value={this.#categoryFilter}
                  onChange={this.#onCategoryChange}
                  class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-brand-500">
                  <option value="all">Все ({totalProducts})</option>
                  {cats.map(c => {
                    const count = allProducts.filter(p => p.categoryId === c.id).length;
                    return <option value={c.id}>{c.name} ({count})</option>;
                  })}
                </select>
              </label>
              <div class="flex-1"></div>
              <select
                value={this.#sort}
                onChange={this.#onSortChange}
                class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-brand-500">
                <option value="popularity">Популярные</option>
                <option value="price-asc">Сначала дешевле</option>
                <option value="price-desc">Сначала дороже</option>
                <option value="rating">По рейтингу</option>
                <option value="newest">Новинки</option>
              </select>
            </div>

            {this.#res.loading.value ? (
              <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <product-card-skeleton key={`sk-${i}`}></product-card-skeleton>
                ))}
              </div>
            ) : products.length === 0 ? (
              <div class="bg-white rounded-2xl p-12 text-center text-slate-500">
                <div class="text-4xl mb-3">📦</div>
                <div class="font-medium">У этого продавца пока нет товаров</div>
              </div>
            ) : (
              <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {products.map(p => <product-card key={p.id} product={p}></product-card>)}
              </div>
            )}
          </div>
        );
      }}</>
    );
  }
}
export default StorePage;
