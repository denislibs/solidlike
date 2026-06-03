import { inject, resource, effect } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { flipList } from "@flint/animations";
import { FlintHead } from "@flint/head";
import { urlParam } from "@flint/utils";
import {
  CatalogService,
  type SortBy,
} from "~/features/catalog/catalog.service.js";
import { StoreService } from "~/features/stores/store.service.js";
import { ProductRepository } from "~/features/products/repository.js";
import type { Store } from "~/features/stores/domain.js";
import { ProductCard } from "~/features/products/components/product-card.js";
import { ProductCardSkeleton } from "~/features/products/components/product-card-skeleton.js";
import { FilterPanel } from "../components/filter-panel.js";
import { StoreCard } from "~/features/stores/components/store-card.js";

const SKELETON_COUNT = 9;
const ALLOWED_SORTS: ReadonlySet<SortBy> = new Set([
  "popularity",
  "price-asc",
  "price-desc",
  "name",
  "newest",
  "rating",
]);

@Component({
  selector: "catalog-page",
  shadow: "none",
  imports: [
    ProductCard,
    ProductCardSkeleton,
    FilterPanel,
    StoreCard,
    FlintHead,
  ],
})
export class CatalogPage extends FlintElement implements OnMount {
  #catalog = inject(CatalogService);
  #stores = inject(StoreService);
  #repo = inject(ProductRepository);

  // Auto-fetches matching stores whenever the catalog search query changes;
  // resource handles race-safety AND auto-disposes with the page.
  #matchingStoresRes = resource<Store[]>(
    (signal) => {
      const q = this.#catalog.search.value.trim();
      return q ? this.#stores.search(q, signal) : Promise.resolve([]);
    },
    { initialValue: [] },
  );

  #onRetry = () => {
    void this.#repo.query({ limit: 100 });
  };

  // Two-way sync between URL `?q=` / `?sort=` and CatalogService state.
  // Lives only while this page is mounted — leaving the catalog won't pollute
  // unrelated routes (e.g. /product/123) with filter params.
  onMount(): void {
    const urlQ = urlParam("q");
    const urlSort = urlParam("sort");

    // URL → state (initial + back/forward via popstate, handled inside urlParam).
    effect(() => {
      const q = urlQ.value ?? "";
      if (q !== this.#catalog.search.peek()) this.#catalog.search.value = q;
    });
    effect(() => {
      const s = urlSort.value;
      if (
        s &&
        ALLOWED_SORTS.has(s as SortBy) &&
        s !== this.#catalog.sortBy.peek()
      ) {
        this.#catalog.sortBy.value = s as SortBy;
      }
    });

    // State → URL.
    effect(() => {
      const v = this.#catalog.search.value.trim();
      urlQ.value = v || null;
    });
    effect(() => {
      const v = this.#catalog.sortBy.value;
      urlSort.value = v === "popularity" ? null : v;
    });
  }

  // Callback ref: attaches flipList when the grid mounts, detaches on unmount.
  // Reattaches automatically when the grid re-renders (e.g. ready ↔ empty).
  #flipDispose: (() => void) | null = null;
  #gridRef = (el: Element | null): void => {
    if (this.#flipDispose) {
      this.#flipDispose();
      this.#flipDispose = null;
    }
    if (el)
      this.#flipDispose = flipList(el, this.#catalog.filtered, (p) => p.id, {
        duration: 300,
      });
  };

  render() {
    return (
      <>
        <flint-head
          pageTitle={"Каталог"}
          titleTemplate={"%s · Flint Shop"}
          description={"Все товары Flint Shop. Фильтры по категории, цене и магазину."}
        ></flint-head>

        <div class="max-w-7xl mx-auto px-4 py-6">
          <div class="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
            <filter-panel></filter-panel>

            <div>
              <div class="flex items-center justify-between mb-4">
                <h1 class="text-2xl font-bold text-slate-900">Каталог</h1>
                <div class="text-sm text-slate-600">
                  {() =>
                    this.#catalog.isLoading.value
                      ? "Загружаем товары…"
                      : `Найдено ${this.#catalog.totalCount.value}`}
                </div>
              </div>

              {() => {
                const stores = this.#matchingStoresRes.data.value ?? [];
                if (stores.length === 0) return null;
                return (
                  <section class="mb-5">
                    <h2
                      class="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-2"
                    >
                      Магазины · {stores.length}
                    </h2>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {stores.map(
                        (s) => <store-card key={s.id} store={s}></store-card>,
                      )}
                    </div>
                  </section>
                );
              }}
              {() => {
                const err = this.#catalog.error.value;
                if (err) {
                  return (
                    <div
                      class="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center"
                    >
                      <div class="text-3xl mb-2">⚠️</div>
                      <div class="font-medium text-rose-900">
                        Не удалось загрузить товары
                      </div>
                      <div class="text-sm text-rose-700 mt-1">{err}</div>
                      <button
                        onClick={this.#onRetry}
                        class="mt-4 px-4 py-2 bg-rose-600 text-white rounded-lg text-sm hover:bg-rose-700 transition"
                      >
                        Повторить
                      </button>
                    </div>
                  );
                }
                if (this.#catalog.isLoading.value) {
                  return (
                    <div
                      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
                    >
                      {Array.from({ length: SKELETON_COUNT }).map(
                        (_, i) => (
                          <product-card-skeleton
                            key={`sk-${i}`}
                          ></product-card-skeleton>
                        ),
                      )}
                    </div>
                  );
                }
                if (this.#catalog.filtered.value.length === 0) {
                  return (
                    <div
                      class="bg-white rounded-xl shadow-sm p-12 text-center text-slate-500"
                    >
                      <div class="text-4xl mb-3">🔍</div>
                      <div class="font-medium">Ничего не найдено</div>
                      <div class="text-sm mt-1">Попробуйте изменить фильтры</div>
                    </div>
                  );
                }
                return null;
              }}

              {/* Stable grid: kept mounted across loading/error/empty states so
                   flipList retains its positions reference and can animate
                   reorders when sort/filter changes. */}
              <div
                ref={this.#gridRef}
                class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
              >
                {() => {
                  if (this.#catalog.error.value) return [];
                  if (this.#catalog.isLoading.value) return [];
                  const list = this.#catalog.filtered.value;
                  return list.map(
                    (p) => (
                      <product-card
                        key={p.id}
                        product={p}
                      ></product-card>
                    ),
                  );
                }}
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }
}
