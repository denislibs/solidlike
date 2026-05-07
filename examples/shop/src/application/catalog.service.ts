import { signal, derived, inject } from '@flint/core';
import type { Signal } from '@flint/core';
import type { Product, Category } from '../domain/product.js';
import { ProductRepository } from '../infrastructure/product-repository.js';

export type SortBy = 'popularity' | 'price-asc' | 'price-desc' | 'name';

export class CatalogService {
  #repo = inject(ProductRepository);

  search = signal<string>('');
  category = signal<Category | 'all'>('all');
  minPrice = signal<number>(0);          // в копейках
  maxPrice = signal<number>(20_000_000); // 200 000₽ верхняя планка
  sortBy = signal<SortBy>('popularity');
  inStockOnly = signal<boolean>(false);

  isLoading = this.#repo.isLoading;
  error = this.#repo.error;

  filtered: Signal<Product[]> = derived(() => {
    if (!this.#repo.isReady.value) return [];

    const q = this.search.value.trim().toLowerCase();
    const cat = this.category.value;
    const min = this.minPrice.value;
    const max = this.maxPrice.value;
    const inStock = this.inStockOnly.value;
    const sort = this.sortBy.value;

    let list = this.#repo.list().filter(p => {
      if (cat !== 'all' && p.category !== cat) return false;
      if (p.price < min || p.price > max) return false;
      if (inStock && !p.inStock) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.description.toLowerCase().includes(q)) return false;
      return true;
    });

    list = list.slice();
    switch (sort) {
      case 'popularity': list.sort((a, b) => b.popularity - a.popularity); break;
      case 'price-asc':  list.sort((a, b) => a.price - b.price); break;
      case 'price-desc': list.sort((a, b) => b.price - a.price); break;
      case 'name':       list.sort((a, b) => a.name.localeCompare(b.name, 'ru')); break;
    }
    return list;
  });

  totalCount = derived(() => this.filtered.value.length);

  resetFilters(): void {
    this.search.value = '';
    this.category.value = 'all';
    this.minPrice.value = 0;
    this.maxPrice.value = 20_000_000;
    this.inStockOnly.value = false;
    this.sortBy.value = 'popularity';
  }

  byId(id: string): Product | undefined {
    return this.#repo.byId(id);
  }
}
