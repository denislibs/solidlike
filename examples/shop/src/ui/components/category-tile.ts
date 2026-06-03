import { html } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import type { Category } from '../../domain/category.js';

import { RouterLink } from '@flint/router';

@Component({ 
  selector: 'category-tile', 
  shadow: 'none',
  imports: [RouterLink],
})
export class CategoryTile extends FlintElement {
  category = input<Category | null>(null, { type: Object });

  render() {
    return html`${() => {
      const c = this.category.value;
      if (!c) return null;
      return html`
        <router-link to=${`/category/${c.slug}`} class="group flex flex-col items-center justify-center text-center p-3 rounded-2xl bg-white hover:shadow-md transition border border-transparent hover:border-brand-200">
          <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-brand-50 to-violet-50 flex items-center justify-center text-3xl sm:text-4xl mb-2 group-hover:scale-110 transition">${c.icon}</div>
          <div class="text-xs sm:text-sm font-medium text-slate-700 group-hover:text-brand-600 leading-tight line-clamp-2">${c.name}</div>
        </router-link>
      `;
    }}`;
  }
}
