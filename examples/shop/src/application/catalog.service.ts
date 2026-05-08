import { signal, derived, effect, inject } from '@flint/core';
import type { Signal } from '@flint/core';
import type { Product } from '../domain/product.js';
import { ProductRepository } from '../infrastructure/product-repository.js';

export type SortBy = 'popularity' | 'price-asc' | 'price-desc' | 'name' | 'newest' | 'rating';

const SEARCH_DEBOUNCE_MS = 300;

export class CatalogService {
  #repo = inject(ProductRepository);

  search = signal<string>('');
  categoryId = signal<string | 'all'>('all');
  storeId = signal<string | 'all'>('all');
  minPrice = signal<number>(0);
  maxPrice = signal<number>(20_000_000);
  sortBy = signal<SortBy>('popularity');
  inStockOnly = signal<boolean>(false);

  #items = signal<Product[]>([]);
  #total = signal<number>(0);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#status.value === 'loading' || this.#status.value === 'idle');
  error = derived(() => this.#error.value);

  filtered: Signal<Product[]> = derived(() => {
    const list = this.#items.value;
    const min = this.minPrice.value;
    const max = this.maxPrice.value;
    if (min === 0 && max >= 20_000_000) return list;
    return list.filter(p => p.price >= min && p.price <= max);
  });

  totalCount = derived(() => this.filtered.value.length);
  serverTotal = derived(() => this.#total.value);

  #debounceHandle: number | null = null;
  #firstAutoRun = true;

  constructor() {
    void this.refresh();
    // Auto-refresh on filter changes that require server-side requery.
    // Price filter is client-side only (see `filtered` derived) — not in deps.
    effect(() => {
      // Read all signals that affect server query.
      this.search.value;
      this.categoryId.value;
      this.storeId.value;
      this.sortBy.value;
      this.inStockOnly.value;
      // Skip the very first run — initial refresh already kicked off in ctor.
      if (this.#firstAutoRun) { this.#firstAutoRun = false; return; }
      if (this.#debounceHandle !== null) clearTimeout(this.#debounceHandle);
      this.#debounceHandle = window.setTimeout(() => {
        this.#debounceHandle = null;
        void this.refresh();
      }, SEARCH_DEBOUNCE_MS);
    });
  }

  resetFilters(): void {
    this.search.value = '';
    this.categoryId.value = 'all';
    this.storeId.value = 'all';
    this.minPrice.value = 0;
    this.maxPrice.value = 20_000_000;
    this.inStockOnly.value = false;
    this.sortBy.value = 'popularity';
    // The auto-refresh effect picks up the changes (debounced).
  }

  async refresh(): Promise<void> {
    this.#status.value = 'loading';
    this.#error.value = null;
    try {
      const result = await this.#repo.query({
        categoryId: this.categoryId.peek() === 'all' ? undefined : this.categoryId.peek(),
        storeId: this.storeId.peek() === 'all' ? undefined : this.storeId.peek(),
        q: this.search.peek().trim() || undefined,
        sort: this.sortBy.peek(),
        inStock: this.inStockOnly.peek(),
        limit: 100,
      });
      this.#items.value = result.items;
      this.#total.value = result.total;
      this.#status.value = 'ready';
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
      this.#status.value = 'error';
    }
  }

  byId(id: string): Product | undefined {
    return this.#repo.byId(id);
  }

  topRated(limit: number = 8): Product[] {
    return this.#items.value.slice().sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount).slice(0, limit);
  }
  withDiscount(limit: number = 8): Product[] {
    return this.#items.value
      .filter(p => p.oldPrice && p.oldPrice > p.price)
      .sort((a, b) => ((b.oldPrice! - b.price) / b.oldPrice!) - ((a.oldPrice! - a.price) / a.oldPrice!))
      .slice(0, limit);
  }
  newest(limit: number = 8): Product[] {
    return this.#items.value.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }
}
