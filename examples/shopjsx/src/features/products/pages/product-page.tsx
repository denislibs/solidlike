import { derived, inject, signal, resource } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { CartService } from '~/features/cart/cart.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import { CategoryService } from '~/features/categories/category.service.js';
import { StoreService } from '~/features/stores/store.service.js';
import { SellerService } from '~/features/seller/seller.service.js';
import { ReviewService } from '~/features/reviews/review.service.js';
import { ProductRepository } from '~/features/products/repository.js';
import { RecentService } from '~/features/products/recent.service.js';
import { RouterService, RouterLink } from '@flint/router';
import { FlintHead } from '@flint/head';
import type { Product } from '~/features/products/domain.js';
import type { Review } from '~/features/reviews/domain.js';
import { PriceTag } from '~/shared/components/price-tag.js';
import { FavoriteButton } from '~/features/favorites/components/favorite-button.js';
import { QtyInput } from '~/shared/components/qty-input.js';
import { ProductGallery } from '../components/product-gallery.js';
import { ProductSpecs } from '../components/product-specs.js';
import { StoreMini } from '~/features/stores/components/store-mini.js';
import { ReviewList } from '~/features/reviews/components/review-list.js';
import { ProductRow } from '../components/product-row.js';
import { SellerProductForm } from '~/features/seller/components/seller-product-form.js';

interface ProductData {
  product: Product | null;
  similar: Product[];
  reviews: Review[];
}

const EMPTY: ProductData = { product: null, similar: [], reviews: [] };

@Component({ selector: 'product-page', shadow: 'none', imports: [PriceTag, FavoriteButton, QtyInput, ProductGallery, ProductSpecs, StoreMini, ReviewList, ProductRow, SellerProductForm, RouterLink, FlintHead] })
export class ProductPage extends FlintElement implements OnMount {
  #cart = inject(CartService);
  #auth = inject(AuthService);
  #categories = inject(CategoryService);
  #stores = inject(StoreService);
  #seller = inject(SellerService);
  #reviews = inject(ReviewService);
  #repo = inject(ProductRepository);
  #router = inject(RouterService);
  #recent = inject(RecentService);

  #editing = signal<boolean>(false);

  // Single resource: refetches when route id changes; auto-aborts stale work.
  #res = resource<ProductData>(async () => {
    const id = this.#router.route.value?.params['id'];
    if (!id) return EMPTY;
    const product = (await this.#repo.fetchById(id)) ?? null;
    if (!product) return EMPTY;
    this.#recent.record(product.id);
    const [similarRes, reviews] = await Promise.all([
      this.#repo.query({ categoryId: product.categoryId, limit: 12 }),
      this.#reviews.loadForProduct(product.id),
    ]);
    return {
      product,
      similar: similarRes.items.filter(x => x.id !== product.id).slice(0, 8),
      reviews,
    };
  }, { initialValue: EMPTY });

  product = derived(() => this.#res.data.value?.product ?? null);

  isOwner = derived(() => {
    const p = this.product.value;
    if (!p) return false;
    return this.#seller.stores.value.some(s => s.id === p.storeId);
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
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    const p = this.product.peek();
    if (!p || !p.inStock) return;
    if (!this.#cart.has(p.id)) void this.#cart.add(p.id);
  };

  #onQtyChange = (e: Event) => {
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    const next = (e as CustomEvent<number>).detail;
    const p = this.product.peek();
    if (!p) return;
    if (this.#cart.has(p.id)) void this.#cart.setQuantity(p.id, next);
    else void this.#cart.add(p.id, next);
  };

  #onCheckout = () => {
    void this.#router.push('/cart');
  };

  #toggleEdit = () => { this.#editing.value = !this.#editing.peek(); };

  #onProductSaved = () => {
    this.#editing.value = false;
    this.#res.refetch();
  };

  #onDeleteProduct = async () => {
    const p = this.product.peek();
    if (!p) return;
    if (!confirm(`Удалить товар «${p.name}»? Это действие необратимо.`)) return;
    await this.#seller.deleteProduct(p.id);
    void this.#router.push(`/store/${this.#stores.byId(p.storeId)?.slug ?? ''}`);
  };

  render() {
    return (
      <>{() => {
        if (this.#res.loading.value && !this.product.value) {
          return (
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
          );
        }

        const p = this.product.value;
        if (!p) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">🤷</div>
              <h2 class="text-xl font-semibold text-slate-900">Товар не найден</h2>
              <router-link to="/" class="inline-block mt-4 text-brand-600 hover:underline">← На главную</router-link>
            </div>
          );
        }

        const cat = this.#categories.byId(p.categoryId);
        const store = this.#stores.byId(p.storeId);
        const reviews = this.#res.data.value?.reviews ?? [];
        const similar = this.#res.data.value?.similar ?? [];
        const inCart = this.#cart.has(p.id);

        const ogImage = p.images[0];
        return (
          <>
            <flint-head
              pageTitle={p.name}
              titleTemplate={"%s · Flint Shop"}
              description={p.shortDescription}
              og={{
                type: "product",
                title: p.name,
                description: p.shortDescription,
                ...(ogImage ? { image: ogImage } : {}),
              }}
              jsonLd={{
                "@context": "https://schema.org",
                "@type": "Product",
                name: p.name,
                description: p.shortDescription,
                sku: p.sku,
                brand: { "@type": "Brand", name: p.brand },
                ...(p.images.length ? { image: p.images } : {}),
                offers: {
                  "@type": "Offer",
                  price: (p.price / 100).toFixed(2),
                  priceCurrency: "RUB",
                  availability: p.inStock
                    ? "https://schema.org/InStock"
                    : "https://schema.org/OutOfStock",
                },
                aggregateRating: {
                  "@type": "AggregateRating",
                  ratingValue: p.rating,
                  reviewCount: reviews.length,
                },
              }}
            ></flint-head>

            <div class="max-w-7xl mx-auto px-4 py-6 space-y-6">
              <nav class="text-sm text-slate-500 flex flex-wrap items-center gap-2">
                <router-link to="/" class="hover:text-brand-600">Главная</router-link>
                <span>/</span>
                {cat ? (
                  <>
                    <router-link to={`/category/${cat.slug}`} class="hover:text-brand-600">{cat.name}</router-link>
                    <span>/</span>
                  </>
                ) : null}
                <span class="text-slate-700 truncate">{p.name}</span>
              </nav>

              {this.isOwner.value ? (
                <div class="bg-gradient-to-br from-brand-50 to-violet-50 rounded-2xl border border-brand-100 px-4 py-3 flex items-center gap-3 flex-wrap">
                  <span class="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-brand-700 bg-white rounded">
                    ⭐ Ваш товар
                  </span>
                  <span class="text-sm text-slate-600 flex-1">Редактируйте или удалите этот товар.</span>
                  <button onClick={this.#toggleEdit}
                    class={this.#editing.value
                      ? 'px-3 py-1.5 bg-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-300 transition'
                      : 'px-3 py-1.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition'}>
                    {this.#editing.value ? 'Отменить' : '✎ Редактировать'}
                  </button>
                  <button onClick={this.#onDeleteProduct}
                    class="px-3 py-1.5 border border-rose-200 text-rose-700 rounded-lg text-sm font-medium hover:bg-rose-50 transition">
                    Удалить
                  </button>
                </div>
              ) : null}

              {this.#editing.value ? (
                <div class="bg-white rounded-2xl shadow-sm p-6">
                  <h2 class="text-lg font-bold text-slate-900 mb-4">Редактирование товара</h2>
                  <seller-product-form
                    product={p}
                    stores={this.#seller.stores.value}
                    categories={this.#categories.list.value}
                    onSaved={this.#onProductSaved}>
                  </seller-product-form>
                </div>
              ) : null}

              {this.#editing.value ? null : (
              <>
              <div class="bg-white rounded-2xl shadow-sm p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-8">
                <div class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,320px)] gap-6">
                  <product-gallery images={p.images} alt={p.name}></product-gallery>

                  <div class="flex flex-col gap-4">
                    <div>
                      <div class="text-xs text-slate-500">{p.brand}</div>
                      <h1 class="text-2xl font-bold text-slate-900 mt-1 leading-tight">{p.name}</h1>
                    </div>

                    <div class="flex items-center gap-3 text-sm">
                      <div class="flex items-center gap-1 text-amber-500">
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                        <span class="font-semibold text-slate-900">{p.rating.toFixed(1)}</span>
                      </div>
                      <a href="#reviews" class="text-slate-500 hover:text-brand-600 transition">{reviews.length} отзывов</a>
                      <span class="text-slate-400">·</span>
                      <span class="text-slate-500">Артикул: {p.sku}</span>
                    </div>

                    <p class="text-slate-700 leading-relaxed text-sm">{p.shortDescription}</p>

                    {store ? <store-mini store={store}></store-mini> : null}
                  </div>
                </div>

                <aside class="bg-slate-50 rounded-xl p-5 h-fit lg:sticky lg:top-20 space-y-4">
                  <div class="flex items-baseline gap-3">
                    <price-tag amount={p.price} size="lg"></price-tag>
                    {p.oldPrice ? (
                      <span class="text-base text-slate-400 line-through">{(p.oldPrice / 100).toLocaleString('ru-RU')}₽</span>
                    ) : null}
                  </div>

                  {p.inStock
                    ? <div class="text-sm text-emerald-700 font-medium">В наличии</div>
                    : <div class="text-sm text-rose-600 font-medium">Нет в наличии</div>}

                  {p.inStock ? (
                    <>
                      <div class="flex items-center gap-2">
                        <qty-input value={this.qty.value} min="1" max="99" onChanged={this.#onQtyChange}></qty-input>
                        <favorite-button product-id={p.id}></favorite-button>
                      </div>
                      {inCart
                        ? <button onClick={this.#onCheckout} class="w-full px-6 py-3 bg-emerald-600 text-white font-medium rounded-lg hover:bg-emerald-700 transition">✓ В корзине · Перейти в корзину</button>
                        : <button onClick={this.#onAddToCart} class="w-full px-6 py-3 bg-brand-600 text-white font-medium rounded-lg hover:bg-brand-700 transition">Добавить в корзину</button>}
                    </>
                  ) : (
                    <div class="px-4 py-3 bg-white border border-slate-200 text-slate-600 rounded-lg text-sm text-center">
                      Этот товар сейчас недоступен.
                    </div>
                  )}

                  <div class="border-t border-slate-200 pt-3 space-y-2 text-xs text-slate-600">
                    <div class="flex items-start gap-2">
                      <span class="text-emerald-600 mt-0.5">✓</span>
                      <div>{store ? `Доставка: ${store.shippingDays.min}–${store.shippingDays.max} дн.` : 'Быстрая доставка'}</div>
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
                <p class="text-slate-700 leading-relaxed whitespace-pre-line">{p.description}</p>
              </section>

              {Object.keys(p.specs).length > 0 ? (
                <section class="bg-white rounded-2xl shadow-sm p-6">
                  <h2 class="text-lg font-bold text-slate-900 mb-4">Характеристики</h2>
                  <product-specs specs={p.specs}></product-specs>
                </section>
              ) : null}

              <section id="reviews" class="bg-white rounded-2xl shadow-sm p-6">
                <h2 class="text-lg font-bold text-slate-900 mb-4">Отзывы ({reviews.length})</h2>
                <review-list reviews={reviews}></review-list>
              </section>

              {similar.length > 0 ? (
                <section>
                  <h2 class="text-lg font-bold text-slate-900 mb-3">Похожие товары</h2>
                  <product-row products={similar}></product-row>
                </section>
              ) : null}
              </>
              )}
            </div>
          </>
        );
      }}</>
    );
  }
}
export default ProductPage;
