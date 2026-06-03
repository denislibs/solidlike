import { derived, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { RouterLink } from "@flint/router";
import { FlintHead } from "@flint/head";
import { CatalogService } from "~/features/catalog/catalog.service.js";
import { ProductRepository } from "~/features/products/repository.js";
import { RecentService } from "~/features/products/recent.service.js";
import { CategoryGrid } from "~/features/categories/components/category-grid.js";
import { ProductRow } from "~/features/products/components/product-row.js";
import { ProductCardSkeleton } from "~/features/products/components/product-card-skeleton.js";

@Component({
  selector: "home-page",
  shadow: "none",
  imports: [CategoryGrid, ProductRow, ProductCardSkeleton, RouterLink, FlintHead],
})
export class HomePage extends FlintElement implements OnMount {
  #catalog = inject(CatalogService);
  #repo = inject(ProductRepository);
  #recent = inject(RecentService);

  popular = derived(() => this.#catalog.topRated(10));
  discounted = derived(() => this.#catalog.withDiscount(10));
  newest = derived(() => this.#catalog.newest(10));
  recentProducts = derived(() => {
    const ids = this.#recent.ids.value;
    if (ids.length === 0) return [];
    return ids
      .map((id) => this.#repo.byId(id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined);
  });

  onMount() {
    window.scrollTo(0, 0);
  }

  render() {
    return (
      <>
        <flint-head
          pageTitle={"Flint Shop — гаджеты от проверенных продавцов"}
          titleTemplate={"%s"}
          description={"Маркетплейс электроники: смартфоны, ноутбуки, аксессуары. Гарантия, быстрая доставка, удобный возврат."}
          og={{
            type: "website",
            title: "Flint Shop",
            description: "Технологии, которые меняют всё",
            siteName: "Flint Shop",
          }}
        ></flint-head>

        <div class="max-w-7xl mx-auto px-4 py-6 space-y-6">
          <section
            class="rounded-2xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 px-6 py-10 sm:px-10 sm:py-14 text-white relative overflow-hidden"
          >
            <div
              class="absolute top-4 right-6 text-7xl sm:text-9xl opacity-20 pointer-events-none"
            >
              ⚡
            </div>
            <div class="relative max-w-2xl">
              <div
                class="text-xs font-semibold uppercase tracking-widest opacity-80 mb-2"
              >
                Flint Marketplace
              </div>
              <h1 class="text-3xl sm:text-5xl font-bold leading-tight mb-3">
                Технологии, которые меняют&nbsp;всё
              </h1>
              <p class="text-base sm:text-lg opacity-90 mb-6">
                Лучшие гаджеты от проверенных продавцов. Гарантия, быстрая
                доставка, удобный возврат.
              </p>
              <div class="flex flex-wrap gap-3">
                <router-link
                  to="/catalog"
                  class="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-brand-700 font-semibold rounded-lg hover:bg-slate-100 transition"
                >
                  Перейти в каталог
                  <svg
                    class="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </router-link>
                <router-link
                  to="/orders"
                  class="inline-flex items-center gap-2 px-5 py-2.5 bg-white/15 hover:bg-white/25 text-white font-medium rounded-lg backdrop-blur transition"
                >
                  Мои заказы
                </router-link>
              </div>
            </div>
          </section>

          <section>
            <h2 class="text-xl font-bold text-slate-900 mb-3">Категории</h2>
            <category-grid></category-grid>
          </section>

          {() => {
            const recent = this.recentProducts.value;
            if (recent.length === 0) return null;
            return (
              <section>
                <div class="flex items-center justify-between mb-3">
                  <h2
                    class="text-xl font-bold text-slate-900 flex items-center gap-2"
                  >
                    <span class="text-slate-500">🕒</span> Вы недавно смотрели
                  </h2>
                  <button
                    onClick={() => this.#recent.clear()}
                    class="text-sm text-slate-500 hover:text-rose-600 hover:underline"
                  >
                    Очистить
                  </button>
                </div>
                <product-row products={recent}></product-row>
              </section>
            );
          }}
          {() => {
            if (this.#repo.isLoading.value) {
              return (
                <section>
                  <div
                    class="h-6 w-48 bg-slate-200 rounded animate-pulse mb-3"
                  ></div>
                  <div
                    class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
                  >
                    {Array.from({ length: 5 }).map(
                      (_, i) => (
                        <product-card-skeleton
                          key={`sk-${i}`}
                        ></product-card-skeleton>
                      ),
                    )}
                  </div>
                </section>
              );
            }
            const discounted = this.discounted.value;
            const popular = this.popular.value;
            const newest = this.newest.value;
            return (
              <>
                {discounted.length > 0
                  ? (
                      <section>
                        <div class="flex items-center justify-between mb-3">
                          <h2
                            class="text-xl font-bold text-slate-900 flex items-center gap-2"
                          >
                            <span class="text-rose-500">🔥</span> Скидки и акции
                          </h2>
                          <router-link
                            to="/catalog"
                            class="text-sm text-brand-600 hover:underline"
                            >Смотреть все →</router-link
                          >
                        </div>
                        <product-row products={discounted}></product-row>
                      </section>
                    )
                  : null}

                <section>
                  <div class="flex items-center justify-between mb-3">
                    <h2
                      class="text-xl font-bold text-slate-900 flex items-center gap-2"
                    >
                      <span class="text-amber-500">⭐</span> Популярные товары
                    </h2>
                    <router-link
                      to="/catalog"
                      class="text-sm text-brand-600 hover:underline"
                      >Смотреть все →</router-link
                    >
                  </div>
                  <product-row products={popular}></product-row>
                </section>

                <section>
                  <div class="flex items-center justify-between mb-3">
                    <h2
                      class="text-xl font-bold text-slate-900 flex items-center gap-2"
                    >
                      <span class="text-emerald-500">✨</span> Новинки
                    </h2>
                    <router-link
                      to="/catalog"
                      class="text-sm text-brand-600 hover:underline"
                      >Смотреть все →</router-link
                    >
                  </div>
                  <product-row products={newest}></product-row>
                </section>
              </>
            );
          }}

          <section class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="bg-white rounded-2xl p-5 flex items-start gap-3">
              <div class="text-2xl">🚚</div>
              <div>
                <div class="font-semibold text-slate-900">Быстрая доставка</div>
                <div class="text-sm text-slate-500 mt-0.5">
                  Курьером или в пункт выдачи
                </div>
              </div>
            </div>
            <div class="bg-white rounded-2xl p-5 flex items-start gap-3">
              <div class="text-2xl">🛡️</div>
              <div>
                <div class="font-semibold text-slate-900">Гарантия качества</div>
                <div class="text-sm text-slate-500 mt-0.5">
                  От проверенных продавцов
                </div>
              </div>
            </div>
            <div class="bg-white rounded-2xl p-5 flex items-start gap-3">
              <div class="text-2xl">↩️</div>
              <div>
                <div class="font-semibold text-slate-900">Лёгкий возврат</div>
                <div class="text-sm text-slate-500 mt-0.5">
                  14 дней на отказ от заказа
                </div>
              </div>
            </div>
          </section>
        </div>
      </>
    );
  }
}
export default HomePage;
