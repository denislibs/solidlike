import { Component, FlintElement, html, derived, inject, signal } from '@flint/core';
import type { OnMount } from '@flint/core';
import { CartService } from '../../application/cart.service.js';
import { AuthService } from '../../application/auth.service.js';
import { CategoryService } from '../../application/category.service.js';
import { StoreService } from '../../application/store.service.js';
import { ReviewService } from '../../application/review.service.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import { RouterService } from '@flint/router';
import type { Product } from '../../domain/product.js';
import type { Review } from '../../domain/review.js';
import '../components/price-tag.js';
import '../components/favorite-button.js';
import '../components/qty-input.js';
import '../components/product-gallery.js';
import '../components/product-specs.js';
import '../components/store-mini.js';
import '../components/review-list.js';
import '../components/product-row.js';

@Component({ selector: 'product-page', shadow: 'none' })
export class ProductPage extends FlintElement implements OnMount {
  #cart = inject(CartService);
  #auth = inject(AuthService);
  #categories = inject(CategoryService);
  #stores = inject(StoreService);
  #reviews = inject(ReviewService);
  #repo = inject(ProductRepository);
  #router = inject(RouterService);

  #product = signal<Product | null>(null);
  #loading = signal<boolean>(true);
  #error = signal<string | null>(null);
  #similar = signal<Product[]>([]);
  #reviewList = signal<Review[]>([]);

  product = derived(() => this.#product.value);

  qty = derived(() => {
    const p = this.#product.value;
    if (!p) return 1;
    const item = this.#cart.items.value.find(it => it.productId === p.id);
    return item?.quantity ?? 1;
  });

  onMount() {
    window.scrollTo(0, 0);
    this.effect(() => {
      const id = this.#router.route.value?.params['id'];
      if (!id) return;
      void this.#loadProduct(id);
    });
  }

  async #loadProduct(id: string): Promise<void> {
    this.#loading.value = true;
    this.#error.value = null;
    try {
      const p = await this.#repo.fetchById(id);
      this.#product.value = p ?? null;
      if (p) {
        const [similarRes, reviews] = await Promise.all([
          this.#repo.query({ categoryId: p.categoryId, limit: 12 }),
          this.#reviews.loadForProduct(p.id),
        ]);
        this.#similar.value = similarRes.items.filter(x => x.id !== p.id).slice(0, 8);
        this.#reviewList.value = reviews;
      }
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
    } finally {
      this.#loading.value = false;
    }
  }

  #onAddToCart = () => {
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    const p = this.#product.value;
    if (!p || !p.inStock) return;
    if (!this.#cart.has(p.id)) void this.#cart.add(p.id);
  };

  #onQtyChange = (e: Event) => {
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    const next = (e as CustomEvent<number>).detail;
    const p = this.#product.value;
    if (!p) return;
    if (this.#cart.has(p.id)) void this.#cart.setQuantity(p.id, next);
    else void this.#cart.add(p.id, next);
  };

  #onCheckout = () => {
    void this.#router.push('/cart');
  };

  render() {
    return html`${() => {
      if (this.#loading.value) {
        return html`
          <div class="max-w-7xl mx-auto px-4 py-6">
            <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 bg-white rounded-2xl shadow-sm p-6">
              <div class="aspect-square rounded-xl bg-slate-200 animate-pulse"></div>
              <div class="flex flex-col gap-4">
                <div class="h-3 w-20 bg-slate-200 rounded animate-pulse"></div>
                <div class="h-7 bg-slate-200 rounded animate-pulse"></div>
                <div class="h-4 bg-slate-200 rounded w-3/4 animate-pulse"></div>
                <div class="h-10 w-32 bg-slate-200 rounded animate-pulse"></div>
              </div>
            </div>
          </div>
        `;
      }

      const p = this.#product.value;
      if (!p) {
        return html`
          <div class="max-w-3xl mx-auto px-4 py-16 text-center">
            <div class="text-4xl mb-3">🤷</div>
            <h2 class="text-xl font-semibold text-slate-900">Товар не найден</h2>
            <router-link to="/" class="inline-block mt-4 text-brand-600 hover:underline">← На главную</router-link>
          </div>
        `;
      }

      const cat = this.#categories.byId(p.categoryId);
      const store = this.#stores.byId(p.storeId);
      const reviews = this.#reviewList.value;
      const inCart = this.#cart.has(p.id);
      const similar = this.#similar.value;

      return html`
        <div class="max-w-7xl mx-auto px-4 py-6 space-y-6">
          <nav class="text-sm text-slate-500 flex flex-wrap items-center gap-2">
            <router-link to="/" class="hover:text-brand-600">Главная</router-link>
            <span>/</span>
            ${cat ? html`
              <router-link to=${`/category/${cat.slug}`} class="hover:text-brand-600">${cat.name}</router-link>
              <span>/</span>
            ` : null}
            <span class="text-slate-700 truncate">${p.name}</span>
          </nav>

          <div class="bg-white rounded-2xl shadow-sm p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-8">
            <div class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,320px)] gap-6">
              <product-gallery .images=${p.images} .alt=${p.name}></product-gallery>

              <div class="flex flex-col gap-4">
                <div>
                  <div class="text-xs text-slate-500">${p.brand}</div>
                  <h1 class="text-2xl font-bold text-slate-900 mt-1 leading-tight">${p.name}</h1>
                </div>

                <div class="flex items-center gap-3 text-sm">
                  <div class="flex items-center gap-1 text-amber-500">
                    <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                    <span class="font-semibold text-slate-900">${p.rating.toFixed(1)}</span>
                  </div>
                  <a href="#reviews" class="text-slate-500 hover:text-brand-600 transition">${reviews.length} отзывов</a>
                  <span class="text-slate-400">·</span>
                  <span class="text-slate-500">Артикул: ${p.sku}</span>
                </div>

                <p class="text-slate-700 leading-relaxed text-sm">${p.shortDescription}</p>

                ${store ? html`<store-mini .store=${store}></store-mini>` : null}
              </div>
            </div>

            <aside class="bg-slate-50 rounded-xl p-5 h-fit lg:sticky lg:top-20 space-y-4">
              <div class="flex items-baseline gap-3">
                <price-tag .amount=${p.price} size="lg"></price-tag>
                ${p.oldPrice ? html`
                  <span class="text-base text-slate-400 line-through">${(p.oldPrice / 100).toLocaleString('ru-RU')}₽</span>
                ` : null}
              </div>

              ${p.inStock
                ? html`<div class="text-sm text-emerald-700 font-medium">В наличии</div>`
                : html`<div class="text-sm text-rose-600 font-medium">Нет в наличии</div>`}

              ${p.inStock ? html`
                <div class="flex items-center gap-2">
                  <qty-input .value=${this.qty.value} min="1" max="99" @changed=${this.#onQtyChange}></qty-input>
                  <favorite-button product-id=${p.id}></favorite-button>
                </div>
                ${inCart
                  ? html`<button @click=${this.#onCheckout} class="w-full px-6 py-3 bg-emerald-600 text-white font-medium rounded-lg hover:bg-emerald-700 transition">✓ В корзине · Перейти в корзину</button>`
                  : html`<button @click=${this.#onAddToCart} class="w-full px-6 py-3 bg-brand-600 text-white font-medium rounded-lg hover:bg-brand-700 transition">Добавить в корзину</button>`}
              ` : html`
                <div class="px-4 py-3 bg-white border border-slate-200 text-slate-600 rounded-lg text-sm text-center">
                  Этот товар сейчас недоступен.
                </div>
              `}

              <div class="border-t border-slate-200 pt-3 space-y-2 text-xs text-slate-600">
                <div class="flex items-start gap-2">
                  <span class="text-emerald-600 mt-0.5">✓</span>
                  <div>${store ? `Доставка: ${store.shippingDays.min}–${store.shippingDays.max} дн.` : 'Быстрая доставка'}</div>
                </div>
                <div class="flex items-start gap-2">
                  <span class="text-emerald-600 mt-0.5">✓</span>
                  <div>Самовывоз из пункта выдачи</div>
                </div>
                <div class="flex items-start gap-2">
                  <span class="text-emerald-600 mt-0.5">✓</span>
                  <div>Возврат в течение 14 дней</div>
                </div>
              </div>
            </aside>
          </div>

          <section class="bg-white rounded-2xl shadow-sm p-6">
            <h2 class="text-lg font-bold text-slate-900 mb-4">Описание</h2>
            <p class="text-slate-700 leading-relaxed whitespace-pre-line">${p.description}</p>
          </section>

          ${Object.keys(p.specs).length > 0 ? html`
            <section class="bg-white rounded-2xl shadow-sm p-6">
              <h2 class="text-lg font-bold text-slate-900 mb-4">Характеристики</h2>
              <product-specs .specs=${p.specs}></product-specs>
            </section>
          ` : null}

          <section id="reviews" class="bg-white rounded-2xl shadow-sm p-6">
            <h2 class="text-lg font-bold text-slate-900 mb-4">Отзывы (${reviews.length})</h2>
            <review-list .reviews=${reviews}></review-list>
          </section>

          ${similar.length > 0 ? html`
            <section>
              <h2 class="text-lg font-bold text-slate-900 mb-3">Похожие товары</h2>
              <product-row .products=${similar}></product-row>
            </section>
          ` : null}
        </div>
      `;
    }}`;
  }
}
export default ProductPage;
