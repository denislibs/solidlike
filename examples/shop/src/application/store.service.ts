import { derived, inject } from '@flint/core';
import { StoreRepository } from '../infrastructure/store-repository.js';
import type { Store } from '../domain/store.js';

export class StoreService {
  #repo = inject(StoreRepository);

  isLoading = this.#repo.isLoading;
  list = derived<Store[]>(() => this.#repo.list());

  bySlug(slug: string): Store | undefined { return this.#repo.bySlug(slug); }
  byId(id: string): Store | undefined { return this.#repo.byId(id); }
}
