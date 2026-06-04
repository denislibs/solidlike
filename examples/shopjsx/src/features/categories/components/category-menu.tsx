import { signal, inject, resource, effect } from '@flint/core';
import { Component, FlintElement, output } from '@flint/element';
import type { OnMount } from '@flint/element';
import { keyPressed } from '@flint/utils';
import { CategoryService } from '~/features/categories/category.service.js';
import { ProductRepository } from '~/features/products/repository.js';
import type { Product } from '~/features/products/domain.js';

import { RouterLink } from '@flint/router';
@Component({ selector: 'category-menu', shadow: 'none',
  imports: [RouterLink],
})
export class CategoryMenu extends FlintElement implements OnMount {
  #categories = inject(CategoryService);
  #repo = inject(ProductRepository);

  #activeId = signal<string | null>(null);
  #escapePressed = keyPressed('Escape');

  closed = output<void>();

  // Reactive featured products: refetches when active category changes;
  // ProductRepository handles caching internally, so re-asks are cheap.
  #featuredRes = resource<Product[]>(async () => {
    const id = this.#activeId.value;
    if (!id) return [];
    const result = await this.#repo.query({ categoryId: id, limit: 6, sort: 'popularity' });
    return result.items;
  }, { initialValue: [] });

  onMount() {
    // Seed the first category once the list is available.
    effect(() => {
      if (this.#activeId.peek() !== null) return;
      const first = this.#categories.list.value[0];
      if (first) this.#activeId.value = first.id;
    });

    // Close on Escape — keyPressed flips true on keydown, false on keyup.
    effect(() => {
      if (this.#escapePressed.value) this.closed.emit();
    });
  }

  #close = () => this.closed.emit();

  #setActive = (id: string) => () => {
    this.#activeId.value = id;
  };

  render() {
    return (
      <>{() => {
        const cats = this.#categories.list.value;
        const activeId = this.#activeId.value ?? cats[0]?.id ?? null;
        const featured = this.#featuredRes.data.value ?? [];
        const activeCat = cats.find(c => c.id === activeId);

        return (
          <div class="absolute left-0 right-0 top-full bg-white border-t border-slate-200 shadow-2xl z-40">
            <div class="max-w-7xl mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 max-h-[calc(100vh-100px)] overflow-y-auto">
              <ul class="flex flex-col">
                {cats.map(c => {
                  const isActive = c.id === activeId;
                  const cls = isActive
                    ? 'flex items-center gap-3 px-3 py-2.5 rounded-lg bg-brand-50 text-brand-700 font-medium cursor-pointer'
                    : 'flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer';
                  return (
                    <li key={c.id}>
                      <router-link
                        to={`/category/${c.slug}`}
                        onMouseenter={this.#setActive(c.id)}
                        onClick={this.#close}
                        class={cls}>
                        <span class="text-2xl">{c.icon}</span>
                        <span class="flex-1 text-sm">{c.name}</span>
                        <svg class="w-4 h-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <polyline points="9 18 15 12 9 6"/>
                        </svg>
                      </router-link>
                    </li>
                  );
                })}
              </ul>

              <div class="border-l border-slate-100 pl-4">
                {activeCat ? (
                  <>
                    <div class="flex items-center justify-between mb-3">
                      <h3 class="text-base font-semibold text-slate-900">{activeCat.name}</h3>
                      <router-link to={`/category/${activeCat.slug}`} onClick={this.#close} class="text-sm text-brand-600 hover:underline">
                        Все товары →
                      </router-link>
                    </div>
                    {activeCat.description ? (
                      <p class="text-sm text-slate-500 mb-3">{activeCat.description}</p>
                    ) : null}
                  </>
                ) : null}

                {featured.length > 0 ? (
                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {featured.map(p => (
                      <router-link key={p.id} to={`/product/${p.id}`} onClick={this.#close}
                        class="group flex flex-col gap-1.5 p-2 rounded-lg hover:bg-slate-50 transition">
                        <div class="aspect-square bg-slate-50 rounded-lg overflow-hidden">
                          <img src={p.images[0]} alt={p.name} class="w-full h-full object-contain p-2" />
                        </div>
                        <div class="text-xs text-slate-700 line-clamp-2 group-hover:text-brand-600 leading-tight">{p.name}</div>
                        <div class="text-sm font-semibold text-slate-900">{(p.price / 100).toLocaleString('ru-RU')}₽</div>
                      </router-link>
                    ))}
                  </div>
                ) : (
                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={`sk-${i}`} class="flex flex-col gap-1.5 p-2">
                        <div class="aspect-square bg-slate-100 rounded-lg animate-pulse"></div>
                        <div class="h-3 bg-slate-100 rounded animate-pulse"></div>
                        <div class="h-3 w-16 bg-slate-100 rounded animate-pulse"></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }}</>
    );
  }
}
