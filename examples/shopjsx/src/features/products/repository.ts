import { signal, derived, inject } from '@flint/core';
import type { Product } from '~/features/products/domain.js';
import { HttpService } from '~/shared/infrastructure/http.service.js';

export interface ProductListQuery {
  categoryId?: string;
  storeId?: string;
  q?: string;
  sort?: 'popularity' | 'price-asc' | 'price-desc' | 'name' | 'newest' | 'rating';
  inStock?: boolean;
  limit?: number;
  offset?: number;
}

export interface ProductListResult {
  items: Product[];
  total: number;
  limit: number;
  offset: number;
}

export class ProductRepository {
  #http = inject(HttpService);

  #byId = new Map<string, Product>();
  #idsLoading = new Map<string, Promise<Product | undefined>>();

  // Last-result for category/store browse pages — used to satisfy `byId` lookups
  // for products that have already appeared in some list view (avoids a round-trip
  // when navigating from a list page into a product detail).
  #lastList = signal<Product[]>([]);
  #listStatus = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  #listError = signal<string | null>(null);

  isLoading = derived(() => this.#listStatus.value === 'loading');
  isReady = derived(() => this.#listStatus.value === 'ready');
  error = derived(() => this.#listError.value);

  list(): Product[] { return this.#lastList.value; }

  byId(id: string): Product | undefined {
    return this.#byId.get(id);
  }

  /** Fetch a single product by id (cached after first fetch). */
  async fetchById(id: string): Promise<Product | undefined> {
    const cached = this.#byId.get(id);
    if (cached) return cached;
    const pending = this.#idsLoading.get(id);
    if (pending) return pending;
    const promise = (async () => {
      try {
        const p = await this.#http.getJson<Product>(`/api/products/${encodeURIComponent(id)}`);
        this.#byId.set(p.id, p);
        return p;
      } catch (e) {
        if (e instanceof Error && e.message.includes('404')) return undefined;
        throw e;
      } finally {
        this.#idsLoading.delete(id);
      }
    })();
    this.#idsLoading.set(id, promise);
    return promise;
  }

  async query(q: ProductListQuery): Promise<ProductListResult> {
    this.#listStatus.value = 'loading';
    this.#listError.value = null;
    try {
      const result = await this.#http.getJson<ProductListResult>('/api/products', {
        query: {
          categoryId: q.categoryId,
          storeId: q.storeId,
          q: q.q,
          sort: q.sort,
          inStock: q.inStock ? 'true' : undefined,
          limit: q.limit,
          offset: q.offset,
        },
      });
      for (const p of result.items) this.#byId.set(p.id, p);
      this.#lastList.value = result.items;
      this.#listStatus.value = 'ready';
      return result;
    } catch (e) {
      this.#listError.value = e instanceof Error ? e.message : String(e);
      this.#listStatus.value = 'error';
      throw e;
    }
  }

  /** Insert/replace a product in cache (used after seller create/update). */
  upsert(p: Product): void { this.#byId.set(p.id, p); }
  removeFromCache(id: string): void { this.#byId.delete(id); }
}
