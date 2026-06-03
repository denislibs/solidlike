import { html, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { CatalogService, type SortBy } from '../../application/catalog.service.js';
import { CategoryService } from '../../application/category.service.js';

@Component({ selector: 'filter-panel', shadow: 'none' })
export class FilterPanel extends FlintElement {
  #catalog = inject(CatalogService);
  #categories = inject(CategoryService);

  #onSearch = (e: Event) => {
    this.#catalog.search.value = (e.target as HTMLInputElement).value;
  };
  #onCategory = (e: Event) => {
    this.#catalog.categoryId.value = (e.target as HTMLSelectElement).value;
  };
  #onSort = (e: Event) => {
    this.#catalog.sortBy.value = (e.target as HTMLSelectElement).value as SortBy;
  };
  #onMinPrice = (e: Event) => {
    const v = parseInt((e.target as HTMLInputElement).value, 10);
    this.#catalog.minPrice.value = isNaN(v) ? 0 : v * 100;
  };
  #onMaxPrice = (e: Event) => {
    const v = parseInt((e.target as HTMLInputElement).value, 10);
    this.#catalog.maxPrice.value = isNaN(v) ? 20_000_000 : v * 100;
  };
  #onInStock = (e: Event) => {
    this.#catalog.inStockOnly.value = (e.target as HTMLInputElement).checked;
  };
  #onReset = () => this.#catalog.resetFilters();

  render() {
    const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
    const labelCls = 'block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2';

    return html`
      <aside class="bg-white p-4 rounded-xl shadow-sm space-y-4">
        <h3 class="font-semibold text-slate-900">Фильтры</h3>

        <div>
          <label for="f-search" class=${labelCls}>Поиск</label>
          <input id="f-search" type="search" placeholder="Название или описание..." class=${inputCls}
            .value=${this.#catalog.search} @input=${this.#onSearch}>
        </div>

        <div>
          <label for="f-cat" class=${labelCls}>Категория</label>
          <select id="f-cat" class=${inputCls} .value=${this.#catalog.categoryId} @change=${this.#onCategory}>
            <option value="all">Все категории</option>
            ${() => this.#categories.list.value.map(c => html`<option value=${c.id}>${c.name}</option>`)}
          </select>
        </div>

        <div>
          <label class=${labelCls}>Цена, ₽</label>
          <div class="flex gap-2">
            <input type="number" min="0" placeholder="от" class=${inputCls} @change=${this.#onMinPrice}>
            <input type="number" min="0" placeholder="до" class=${inputCls} @change=${this.#onMaxPrice}>
          </div>
        </div>

        <div>
          <label for="f-sort" class=${labelCls}>Сортировка</label>
          <select id="f-sort" class=${inputCls} .value=${this.#catalog.sortBy} @change=${this.#onSort}>
            <option value="popularity">По популярности</option>
            <option value="price-asc">Сначала дешевле</option>
            <option value="price-desc">Сначала дороже</option>
            <option value="name">По названию</option>
          </select>
        </div>

        <label class="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" .checked=${this.#catalog.inStockOnly} @change=${this.#onInStock}
            class="rounded border-slate-300 text-brand-600 focus:ring-brand-500">
          <span>Только в наличии</span>
        </label>

        <button @click=${this.#onReset} class="w-full px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-700 hover:bg-slate-50">
          Сбросить фильтры
        </button>
      </aside>
    `;
  }
}
