import { derived, inject } from '@flint/core';
import { CategoryRepository } from '~/features/categories/repository.js';
import type { Category } from '~/features/categories/domain.js';

export class CategoryService {
  #repo = inject(CategoryRepository);

  isLoading = this.#repo.isLoading;
  list = derived<Category[]>(() => this.#repo.list());

  bySlug(slug: string): Category | undefined { return this.#repo.bySlug(slug); }
  byId(id: string): Category | undefined { return this.#repo.byId(id); }
}
