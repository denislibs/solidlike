import { derived, inject, effect } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount, OnUnmount } from '@flint/element';
import { CatalogService, type SortBy } from '~/features/catalog/catalog.service.js';
import { CategoryService } from '~/features/categories/category.service.js';
import { RouterService, RouterLink } from '@flint/router';
import { FlintHead } from '@flint/head';
import { ProductCard } from '~/features/products/components/product-card.js';
import { ProductCardSkeleton } from '~/features/products/components/product-card-skeleton.js';
const SKELETON_COUNT = 8;

@Component({ selector: 'category-page', shadow: 'none', imports: [ProductCard, ProductCardSkeleton, RouterLink, FlintHead] })
export class CategoryPage extends FlintElement implements OnMount, OnUnmount {
  #catalog = inject(CatalogService);
  #categories = inject(CategoryService);
  #router = inject(RouterService);

  category = derived(() => {
    const slug = this.#router.route.value?.params['slug'];
    if (!slug) return null;
    return this.#categories.bySlug(slug) ?? null;
  });

  onMount() {
    window.scrollTo(0, 0);
    effect(() => {
      const c = this.category.value;
      if (c) this.#catalog.categoryId.value = c.id;
    });
  }

  onUnmount() {
    if (this.#catalog.categoryId.peek() !== 'all') {
      this.#catalog.categoryId.value = 'all';
    }
  }

  #onSortChange = (e: Event) => {
    this.#catalog.sortBy.value = (e.target as HTMLSelectElement).value as SortBy;
  };

  #onInStock = (e: Event) => {
    this.#catalog.inStockOnly.value = (e.target as HTMLInputElement).checked;
  };

  render() {
    return (
      <>{() => {
        const cat = this.category.value;
        if (!cat && !this.#categories.isLoading.value) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">🤷</div>
              <h2 class="text-xl font-semibold text-slate-900">Категория не найдена</h2>
              <router-link to="/" class="inline-block mt-4 text-brand-600 hover:underline">← На главную</router-link>
            </div>
          );
        }

        return (
          <>
            {cat
              ? <flint-head
                  pageTitle={cat.name}
                  titleTemplate={"%s · Flint Shop"}
                  description={cat.description ?? `Каталог категории ${cat.name} в Flint Shop`}
                  og={{
                    type: "website",
                    title: cat.name,
                    description: cat.description ?? `Каталог ${cat.name}`,
                  }}
                ></flint-head>
              : null}

            <div class="max-w-7xl mx-auto px-4 py-6 space-y-6">
              <nav class="text-sm text-slate-500 flex items-center gap-2">
                <router-link to="/" class="hover:text-brand-600">Главная</router-link>
                <span>/</span>
                <span class="text-slate-700">{cat?.name ?? 'Категория'}</span>
              </nav>

              <header class="bg-gradient-to-r from-brand-50 to-violet-50 rounded-2xl p-6 sm:p-8 flex items-center gap-4 sm:gap-6">
                <div class="text-5xl sm:text-6xl flex-shrink-0">{cat?.icon ?? ''}</div>
                <div class="flex-1 min-w-0">
                  <h1 class="text-2xl sm:text-3xl font-bold text-slate-900">{cat?.name ?? '...'}</h1>
                  {cat?.description ? <p class="text-slate-600 mt-1 text-sm sm:text-base">{cat.description}</p> : null}
                </div>
              </header>

              <div class="bg-white rounded-xl shadow-sm p-3 sm:p-4 flex flex-wrap items-center gap-3">
                <div class="text-sm text-slate-600">
                  {() => this.#catalog.isLoading.value
                    ? 'Загружаем…'
                    : `Найдено ${this.#catalog.totalCount.value}`}
                </div>
                <div class="flex-1"></div>
                <label class="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={this.#catalog.inStockOnly} onChange={this.#onInStock}
                    class="rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                  <span>В наличии</span>
                </label>
                <select onChange={this.#onSortChange} value={this.#catalog.sortBy}
                  class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-brand-500">
                  <option value="popularity">По популярности</option>
                  <option value="price-asc">Сначала дешевле</option>
                  <option value="price-desc">Сначала дороже</option>
                  <option value="name">По названию</option>
                </select>
              </div>

              {() => {
                const err = this.#catalog.error.value;
                if (err) {
                  return (
                    <div class="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center">
                      <div class="text-3xl mb-2">⚠️</div>
                      <div class="font-medium text-rose-900">Не удалось загрузить товары</div>
                      <div class="text-sm text-rose-700 mt-1">{err}</div>
                    </div>
                  );
                }
                if (this.#catalog.isLoading.value) {
                  return (
                    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                      {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
                        <product-card-skeleton key={`sk-${i}`}></product-card-skeleton>
                      ))}
                    </div>
                  );
                }
                const list = this.#catalog.filtered.value;
                if (list.length === 0) {
                  return (
                    <div class="bg-white rounded-xl p-12 text-center text-slate-500">
                      <div class="text-4xl mb-3">🔍</div>
                      <div class="font-medium">В этой категории пока нет товаров</div>
                    </div>
                  );
                }
                return (
                  <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                    {list.map(p => <product-card key={p.id} product={p}></product-card>)}
                  </div>
                );
              }}
            </div>
          </>
        );
      }}</>
    );
  }
}
export default CategoryPage;
