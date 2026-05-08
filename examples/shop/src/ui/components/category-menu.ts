import { Component, FlintElement, html, signal, inject, output } from '@flint/core';
import type { OnMount, OnUnmount } from '@flint/core';
import { CategoryService } from '../../application/category.service.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import type { Product } from '../../domain/product.js';

import { RouterLink } from '@flint/router';
@Component({ selector: 'category-menu', shadow: 'none',
  imports: [RouterLink],
})
export class CategoryMenu extends FlintElement implements OnMount, OnUnmount {
  #categories = inject(CategoryService);
  #repo = inject(ProductRepository);

  #activeId = signal<string | null>(null);
  #featured = signal<Product[]>([]);
  #cache = new Map<string, Product[]>();

  closed = output<void>();

  #onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') this.closed.emit();
  };

  onMount() {
    document.addEventListener('keydown', this.#onKey);
    const first = this.#categories.list.value[0];
    if (first) {
      this.#activeId.value = first.id;
      void this.#loadFeatured(first.id);
    }
  }

  onUnmount() {
    document.removeEventListener('keydown', this.#onKey);
  }

  #close = () => this.closed.emit();

  async #loadFeatured(categoryId: string): Promise<void> {
    const cached = this.#cache.get(categoryId);
    if (cached) {
      this.#featured.value = cached;
      return;
    }
    const result = await this.#repo.query({ categoryId, limit: 6, sort: 'popularity' });
    this.#cache.set(categoryId, result.items);
    if (this.#activeId.peek() === categoryId) {
      this.#featured.value = result.items;
    }
  }

  #setActive = (id: string) => () => {
    this.#activeId.value = id;
    const cached = this.#cache.get(id);
    if (cached) this.#featured.value = cached;
    else { this.#featured.value = []; void this.#loadFeatured(id); }
  };

  render() {
    return html`${() => {
      const cats = this.#categories.list.value;
      const activeId = this.#activeId.value ?? cats[0]?.id ?? null;
      const featured = this.#featured.value;
      const activeCat = cats.find(c => c.id === activeId);

      return html`
        <div class="absolute left-0 right-0 top-full bg-white border-t border-slate-200 shadow-2xl z-40">
          <div class="max-w-7xl mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 max-h-[calc(100vh-100px)] overflow-y-auto">
            <ul class="flex flex-col">
              ${cats.map(c => {
                const isActive = c.id === activeId;
                const cls = isActive
                  ? 'flex items-center gap-3 px-3 py-2.5 rounded-lg bg-brand-50 text-brand-700 font-medium cursor-pointer'
                  : 'flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer';
                return html`
                  <li key=${c.id}>
                    <router-link
                      to=${`/category/${c.slug}`}
                      @mouseenter=${this.#setActive(c.id)}
                      @click=${this.#close}
                      class=${cls}>
                      <span class="text-2xl">${c.icon}</span>
                      <span class="flex-1 text-sm">${c.name}</span>
                      <svg class="w-4 h-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="9 18 15 12 9 6"/>
                      </svg>
                    </router-link>
                  </li>
                `;
              })}
            </ul>

            <div class="border-l border-slate-100 pl-4">
              ${activeCat ? html`
                <div class="flex items-center justify-between mb-3">
                  <h3 class="text-base font-semibold text-slate-900">${activeCat.name}</h3>
                  <router-link to=${`/category/${activeCat.slug}`} @click=${this.#close} class="text-sm text-brand-600 hover:underline">
                    Все товары →
                  </router-link>
                </div>
                ${activeCat.description ? html`
                  <p class="text-sm text-slate-500 mb-3">${activeCat.description}</p>
                ` : null}
              ` : null}

              ${featured.length > 0 ? html`
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  ${featured.map(p => html`
                    <router-link key=${p.id} to=${`/product/${p.id}`} @click=${this.#close}
                      class="group flex flex-col gap-1.5 p-2 rounded-lg hover:bg-slate-50 transition">
                      <div class="aspect-square bg-slate-50 rounded-lg overflow-hidden">
                        <img src=${p.images[0]} alt=${p.name} class="w-full h-full object-contain p-2">
                      </div>
                      <div class="text-xs text-slate-700 line-clamp-2 group-hover:text-brand-600 leading-tight">${p.name}</div>
                      <div class="text-sm font-semibold text-slate-900">${(p.price / 100).toLocaleString('ru-RU')}₽</div>
                    </router-link>
                  `)}
                </div>
              ` : html`
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  ${Array.from({ length: 6 }).map((_, i) => html`
                    <div key=${`sk-${i}`} class="flex flex-col gap-1.5 p-2">
                      <div class="aspect-square bg-slate-100 rounded-lg animate-pulse"></div>
                      <div class="h-3 bg-slate-100 rounded animate-pulse"></div>
                      <div class="h-3 w-16 bg-slate-100 rounded animate-pulse"></div>
                    </div>
                  `)}
                </div>
              `}
            </div>
          </div>
        </div>
      `;
    }}`;
  }
}
