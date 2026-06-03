import { html, derived, inject, signal, effect } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import type { OnMount } from '@flint/element';
import { PickupPointRepository } from '../../infrastructure/pickup-point-repository.js';
import { PickupPointCard } from './pickup-point-card.js';
@Component({ selector: 'pickup-point-selector', shadow: 'none', imports: [PickupPointCard] })
export class PickupPointSelector extends FlintElement implements OnMount {
  selectedId = input<string>('');

  pointSelected = output<string>();

  #repo = inject(PickupPointRepository);
  #city = signal<string>('');
  #search = signal<string>('');

  cities = derived(() => this.#repo.cities());

  filtered = derived(() => {
    const city = this.#city.value;
    const q = this.#search.value.trim().toLowerCase();
    let list = this.#repo.list();
    if (city) list = list.filter(p => p.city === city);
    if (q) {
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q) ||
        p.metro?.toLowerCase().includes(q),
      );
    }
    return list;
  });

  onMount(): void {
    // Auto-pick first city when data loads. Use peek() for the write-target
    // signal so the effect only depends on isReady, not on #city — otherwise
    // the same effect would re-enter synchronously after the write.
    effect(() => {
      if (!this.#repo.isReady.value) return;
      if (this.#city.peek() !== '') return;
      const first = this.#repo.cities()[0];
      if (first) this.#city.value = first;
    });
  }

  #onCity = (e: Event) => {
    this.#city.value = (e.target as HTMLSelectElement).value;
  };

  #onSearch = (e: Event) => {
    this.#search.value = (e.target as HTMLInputElement).value;
  };

  #onSelect = (e: CustomEvent<string>) => {
    this.pointSelected.emit(e.detail);
  };

  render() {
    return html`
      <div class="bg-white rounded-xl shadow-sm p-5">
        <div class="flex items-center justify-between mb-4 gap-3 flex-wrap">
          <h3 class="font-semibold text-slate-900">Выберите пункт выдачи</h3>
          <div class="text-sm text-slate-500">
            ${() => this.#repo.isLoading.value ? 'Загружаем точки...' : `Найдено: ${this.filtered.value.length}`}
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-3 mb-4">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1.5" for="pp-city">Город</label>
            <select id="pp-city" .value=${this.#city} @change=${this.#onCity}
              class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500">
              ${() => this.cities.value.map(c => html`<option value=${c}>${c}</option>`)}
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1.5" for="pp-search">Поиск</label>
            <input id="pp-search" type="search" placeholder="Адрес, метро или название" .value=${this.#search} @input=${this.#onSearch}
              class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500">
          </div>
        </div>

        ${() => {
          if (this.#repo.isLoading.value) {
            return html`
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                ${Array.from({ length: 4 }).map((_, i) => html`
                  <div key=${`sk-${i}`} class="h-28 bg-slate-100 rounded-xl animate-pulse"></div>
                `)}
              </div>
            `;
          }
          const err = this.#repo.error.value;
          if (err) {
            return html`
              <div class="bg-rose-50 border border-rose-200 rounded-lg p-4 text-sm text-rose-800">
                Не удалось загрузить пункты выдачи: ${err}
              </div>
            `;
          }
          const list = this.filtered.value;
          if (list.length === 0) {
            return html`
              <div class="bg-slate-50 border border-slate-200 rounded-lg p-6 text-center text-slate-600 text-sm">
                По вашему запросу ничего не найдено
              </div>
            `;
          }
          return html`
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[480px] overflow-y-auto pr-1">
              ${list.map(p => html`
                <pickup-point-card
                  key=${p.id}
                  .point=${p}
                  ?selected=${() => this.selectedId.value === p.id}
                  @selectPoint=${this.#onSelect}>
                </pickup-point-card>
              `)}
            </div>
          `;
        }}
      </div>
    `;
  }
}
