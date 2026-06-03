import { html } from '@flint/core';
import { Component, FlintElement } from '@flint/element';

@Component({ selector: 'product-card-skeleton', shadow: 'none' })
export class ProductCardSkeleton extends FlintElement {
  render() {
    return html`
      <article class="bg-white rounded-xl shadow-sm overflow-hidden flex flex-col" aria-hidden="true">
        <div class="aspect-[4/3] bg-slate-200 animate-pulse"></div>
        <div class="p-4 flex-1 flex flex-col gap-3">
          <div class="space-y-2">
            <div class="h-4 bg-slate-200 rounded animate-pulse"></div>
            <div class="h-4 bg-slate-200 rounded w-3/4 animate-pulse"></div>
          </div>
          <div class="flex items-center justify-between mt-auto pt-1">
            <div class="h-6 bg-slate-200 rounded w-20 animate-pulse"></div>
            <div class="h-9 bg-slate-200 rounded w-24 animate-pulse"></div>
          </div>
        </div>
      </article>
    `;
  }
}
