import { signal, derived, inject } from '@flint/core';
import type { Review } from '~/features/reviews/domain.js';
import { HttpService } from '~/shared/infrastructure/http.service.js';

export class ReviewRepository {
  #http = inject(HttpService);
  #byProduct = new Map<string, Review[]>();
  #loading = signal<Set<string>>(new Set());
  #error = signal<string | null>(null);

  isLoading = derived(() => this.#loading.value.size > 0);
  error = derived(() => this.#error.value);

  byProductId(productId: string): Review[] {
    return this.#byProduct.get(productId) ?? [];
  }

  async loadForProduct(productId: string): Promise<Review[]> {
    if (this.#byProduct.has(productId)) return this.#byProduct.get(productId)!;
    const next = new Set(this.#loading.peek()); next.add(productId);
    this.#loading.value = next;
    try {
      const reviews = await this.#http.getJson<Review[]>('/api/reviews', { query: { productId } });
      this.#byProduct.set(productId, reviews);
      return reviews;
    } catch (e) {
      this.#error.value = e instanceof Error ? e.message : String(e);
      return [];
    } finally {
      const after = new Set(this.#loading.peek()); after.delete(productId);
      this.#loading.value = after;
    }
  }
}
