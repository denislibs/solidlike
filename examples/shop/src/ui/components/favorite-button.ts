import { html, inject } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import { FavoritesService } from '../../application/favorites.service.js';
import { AuthService } from '../../application/auth.service.js';
import { RouterService } from '@flint/router';

@Component({ selector: 'favorite-button', shadow: 'none' })
export class FavoriteButton extends FlintElement {
  productId = input<string>('');

  #favorites = inject(FavoritesService);
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #onClick = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    void this.#favorites.toggle(this.productId.value);
  };

  render() {
    const isFav = () => this.#favorites.has(this.productId.value);
    const klass = () => {
      const base = 'w-9 h-9 flex items-center justify-center rounded-full bg-white/90 hover:bg-white shadow transition';
      return isFav() ? `${base} text-rose-500` : `${base} text-slate-400 hover:text-rose-500`;
    };
    const label = () => isFav() ? 'Убрать из избранного' : 'Добавить в избранное';

    return html`
      <button @click=${this.#onClick} class=${klass} aria-label=${label}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill=${() => isFav() ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
        </svg>
      </button>
    `;
  }
}
