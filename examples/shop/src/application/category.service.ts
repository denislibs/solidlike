import { derived, inject } from '@flint/core';
import { CategoryRepository } from '../infrastructure/category-repository.js';
import type { Category } from '../domain/category.js';

export class CategoryService {
  #repo = inject(CategoryRepository);

  isLoading = this.#repo.isLoading;
  list = derived<Category[]>(() => this.#repo.list());

  bySlug(slug: string): Category | undefined { return this.#repo.bySlug(slug); }
  byId(id: string): Category | undefined { return this.#repo.byId(id); }
}
