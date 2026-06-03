import { inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { CategoryService } from '~/features/categories/category.service.js';
import { CategoryTile } from './category-tile.js';
@Component({ selector: 'category-grid', shadow: 'none', imports: [CategoryTile] })
export class CategoryGrid extends FlintElement {
  #categories = inject(CategoryService);

  render() {
    return (
      <>{() => {
        if (this.#categories.isLoading.value) {
          return (
            <div class="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-10 gap-3">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={`sk-${i}`} class="aspect-square rounded-2xl bg-slate-200 animate-pulse"></div>
              ))}
            </div>
          );
        }
        const list = this.#categories.list.value;
        return (
          <div class="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-10 gap-3">
            {list.map(c => <category-tile key={c.id} category={c}></category-tile>)}
          </div>
        );
      }}</>
    );
  }
}
