import { Component, FlintElement, html, inject } from '@flint/core';
import { CatalogService } from '../../application/catalog.service.js';
import { ProductRepository } from '../../infrastructure/product-repository.js';
import '../components/product-card.js';
import '../components/product-card-skeleton.js';
import '../components/filter-panel.js';

const SKELETON_COUNT = 9;

@Component({ selector: 'catalog-page', shadow: 'none' })
export class CatalogPage extends FlintElement {
  #catalog = inject(CatalogService);
  #repo = inject(ProductRepository);

  #onRetry = () => { void this.#repo.load(); };

  protected render() {
    return html`
      <div class="max-w-7xl mx-auto px-4 py-6">
        <div class="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
          <filter-panel></filter-panel>

          <div>
            <div class="flex items-center justify-between mb-4">
              <h1 class="text-2xl font-bold text-slate-900">Каталог</h1>
              <div class="text-sm text-slate-600">
                ${() => this.#catalog.isLoading.value
                  ? 'Загружаем товары…'
                  : `Найдено ${this.#catalog.totalCount.value}`}
              </div>
            </div>

            ${() => {
              const err = this.#catalog.error.value;
              if (err) {
                return html`
                  <div class="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center">
                    <div class="text-3xl mb-2">⚠️</div>
                    <div class="font-medium text-rose-900">Не удалось загрузить товары</div>
                    <div class="text-sm text-rose-700 mt-1">${err}</div>
                    <button @click=${this.#onRetry} class="mt-4 px-4 py-2 bg-rose-600 text-white rounded-lg text-sm hover:bg-rose-700 transition">
                      Повторить
                    </button>
                  </div>
                `;
              }

              if (this.#catalog.isLoading.value) {
                return html`
                  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    ${Array.from({ length: SKELETON_COUNT }).map((_, i) => html`
                      <product-card-skeleton key=${`sk-${i}`}></product-card-skeleton>
                    `)}
                  </div>
                `;
              }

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
