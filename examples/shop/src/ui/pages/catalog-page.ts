import { Component, FlintElement, html, inject } from '@flint/core';
import { CatalogService } from '../../application/catalog.service.js';
import '../components/product-card.js';
import '../components/filter-panel.js';

@Component({ selector: 'catalog-page', shadow: 'none' })
export class CatalogPage extends FlintElement {
  #catalog = inject(CatalogService);

  protected render() {
    return html`
      <div class="max-w-7xl mx-auto px-4 py-6">
        <div class="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
          <filter-panel></filter-panel>

          <div>
            <div class="flex items-center justify-between mb-4">
              <h1 class="text-2xl font-bold text-slate-900">Каталог</h1>
              <div class="text-sm text-slate-600">
                ${() => `Найдено ${this.#catalog.totalCount.value}`}
              </div>
            </div>

            ${() => {
              const list = this.#catalog.filtered.value;
              if (list.length === 0) {
                return html`
                  <div class="bg-white rounded-xl shadow-sm p-12 text-center text-slate-500">
                    <div class="text-4xl mb-3">🔍</div>
                    <div class="font-medium">Ничего не найдено</div>
                    <div class="text-sm mt-1">Попробуйте изменить фильтры</div>
                  </div>
                `;
              }
              return html`
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  ${list.map(p => html`<product-card key=${p.id} .product=${p}></product-card>`)}
                </div>
              `;
            }}
          </div>
        </div>
      </div>
    `;
  }
}
