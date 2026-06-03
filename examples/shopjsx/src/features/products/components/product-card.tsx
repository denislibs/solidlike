import { Component, FlintElement, input } from '@flint/element';
import type { Product } from '~/features/products/domain.js';
import { discountPercent } from '~/features/products/domain.js';
import { PriceTag } from '~/shared/components/price-tag.js';
import { FavoriteButton } from '~/features/favorites/components/favorite-button.js';
import { AddToCartButton } from '~/features/cart/components/add-to-cart-button.js';
import { RouterLink } from '@flint/router';
@Component({ selector: 'product-card', shadow: 'none', imports: [PriceTag, FavoriteButton, AddToCartButton, RouterLink] })
export class ProductCard extends FlintElement {
  product = input<Product | null>(null);

  render() {
    return (
      <>{() => {
        const p = this.product.value;
        if (!p) return null;
        const href = `/product/${p.id}`;
        const discount = discountPercent(p);
        return (
          <article class="group relative bg-white rounded-xl shadow-sm hover:shadow-md transition overflow-hidden flex flex-col">
            <router-link to={href} class="block relative aspect-square overflow-hidden bg-slate-50">
              <img src={p.images[0]} alt={p.name} loading="lazy" class="w-full h-full object-contain p-3 group-hover:scale-105 transition duration-300" />
              {!p.inStock ? <div class="absolute inset-0 bg-slate-900/40 flex items-center justify-center"><span class="px-3 py-1 bg-white text-slate-900 text-sm font-medium rounded">Нет в наличии</span></div> : null}
              {discount > 0 ? (
                <div class="absolute top-2 left-2 px-2 py-0.5 bg-rose-500 text-white text-xs font-bold rounded">
                  −{discount}%
                </div>
              ) : null}
            </router-link>
            <div class="absolute top-2 right-2 z-10">
              <favorite-button product-id={p.id}></favorite-button>
            </div>
            <div class="p-3 flex-1 flex flex-col gap-2">
              <div class="flex items-baseline gap-1.5">
                <price-tag amount={p.price} size="md"></price-tag>
                {p.oldPrice ? <span class="text-xs text-slate-400 line-through">{(p.oldPrice / 100).toLocaleString('ru-RU')}₽</span> : null}
              </div>
              <router-link to={href} class="block">
                <h3 class="text-sm text-slate-700 line-clamp-3 hover:text-brand-600 transition leading-snug">{p.name}</h3>
              </router-link>
              <div class="flex items-center gap-2 text-xs">
                <div class="flex items-center gap-0.5 text-amber-500">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                  <span class="font-semibold text-slate-700">{p.rating.toFixed(1)}</span>
                </div>
                <span class="text-slate-400">·</span>
                <span class="text-slate-500">{p.reviewCount} отзыв{p.reviewCount % 10 === 1 && p.reviewCount % 100 !== 11 ? '' : p.reviewCount % 10 >= 2 && p.reviewCount % 10 <= 4 && (p.reviewCount % 100 < 10 || p.reviewCount % 100 >= 20) ? 'а' : 'ов'}</span>
              </div>
              <div class="mt-auto pt-1">
                <add-to-cart-button product-id={p.id} in-stock={p.inStock} size="sm"></add-to-cart-button>
              </div>
            </div>
          </article>
        );
      }}</>
    );
  }
}
