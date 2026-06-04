import { inject, signal } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import { StoreService } from '~/features/stores/store.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import { RouterService } from '@flint/router';
import { formatCount } from '~/features/stores/domain.js';

@Component({ selector: 'store-favorite-button', shadow: 'none' })
export class StoreFavoriteButton extends FlintElement {
  storeId = input<string>('');
  isFavorited = input<boolean>(false);
  favoriteCount = input<number>(0);

  #stores = inject(StoreService);
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #pending = signal<boolean>(false);

  #onClick = async (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    const id = this.storeId.value;
    if (!id || this.#pending.peek()) return;
    this.#pending.value = true;
    try {
      await this.#stores.toggleFavorite(id);
    } finally {
      this.#pending.value = false;
    }
  };

  render() {
    return (
      <>{() => {
        const fav = this.isFavorited.value;
        const count = this.favoriteCount.value;
        const cls = fav
          ? 'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-50 text-rose-600 hover:bg-rose-100 transition text-sm font-medium border border-rose-200'
          : 'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 transition text-sm font-medium border border-slate-200';
        return (
          <button onClick={this.#onClick} class={cls} type="button" aria-label={fav ? 'Убрать из избранного' : 'Добавить в избранное'}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill={fav ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
            <span class="tabular-nums">{formatCount(count)}</span>
          </button>
        );
      }}</>
    );
  }
}
