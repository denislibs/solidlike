import { html, derived, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { FavoritesService } from '../../application/favorites.service.js';
import { AuthService } from '../../application/auth.service.js';
import { ProductCard } from '../components/product-card.js';
import { RouterLink } from '@flint/router';
@Component({ selector: 'favorites-page', shadow: 'none', imports: [ProductCard, RouterLink] })
export class FavoritesPage extends FlintElement {
  #favorites = inject(FavoritesService);
  #auth = inject(AuthService);

  products = derived(() => this.#favorites.products.value);

  render() {
    return html`
      <div class="max-w-7xl mx-auto px-4 py-6">
        <h1 class="text-2xl font-bold text-slate-900 mb-6">Избранное</h1>

        ${() => {
          if (!this.#auth.isAuthenticated.value) {
            return html`
              <div class="bg-white rounded-xl shadow-sm p-12 text-center">
                <div class="text-5xl mb-4">🔐</div>
                <h2 class="text-lg font-semibold text-slate-900 mb-2">Войдите, чтобы видеть избранное</h2>
                <p class="text-slate-600 mb-6">Сохранённые товары привязаны к вашему аккаунту</p>
                <router-link to="/login" class="inline-block px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">
                  Войти
                </router-link>
              </div>
            `;
          }
          const list = this.products.value;
          if (list.length === 0) {
            return html`
              <div class="bg-white rounded-xl shadow-sm p-12 text-center">
                <div class="text-5xl mb-4">💝</div>
                <h2 class="text-lg font-semibold text-slate-900 mb-2">Список избранного пуст</h2>
                <p class="text-slate-600 mb-6">Сохраняйте товары, чтобы вернуться к ним позже</p>
                <router-link to="/" class="inline-block px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">
                  Перейти в каталог
                </router-link>
              </div>
            `;
          }
          return html`
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              ${list.map(p => html`<product-card key=${p.id} .product=${p}></product-card>`)}
            </div>
          `;
        }}
      </div>
    `;
  }
}
