import { derived, inject } from '@flint/core';
import { StoreRepository } from '~/features/stores/repository.js';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import type { Store } from '~/features/stores/domain.js';

export class StoreService {
  #repo = inject(StoreRepository);
  #http = inject(HttpService);
  #auth = inject(AuthService);

  isLoading = this.#repo.isLoading;
  list = derived<Store[]>(() => this.#repo.list());

  bySlug(slug: string): Store | undefined { return this.#repo.bySlug(slug); }
  byId(id: string): Store | undefined { return this.#repo.byId(id); }

  /** Server-side text search (does not pollute repository cache). Accepts an
   *  optional AbortSignal so the resource() driver can cancel stale requests. */
  search(q: string, signal?: AbortSignal): Promise<Store[]> { return this.#repo.search(q, signal); }

  /**
   * Toggle store favorite. Returns updated favoriteCount and isFavorited.
   * Requires authentication.
   */
  async toggleFavorite(storeId: string): Promise<{ isFavorited: boolean; favoriteCount: number }> {
    if (!this.#auth.isAuthenticated.peek()) throw new Error('Sign in required');
    const result = await this.#http.post<{ isFavorited: boolean; favoriteCount: number }>(
      `/api/favorites/stores/${encodeURIComponent(storeId)}/toggle`,
    );
    this.#repo.patch(storeId, {
      isFavorited: result.isFavorited,
      favoriteCount: result.favoriteCount,
    });
    return result;
  }
}
