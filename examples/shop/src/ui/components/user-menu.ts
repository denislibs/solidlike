import { html, signal, inject, effect } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount, OnUnmount } from '@flint/element';
import { keyPressed } from '@flint/utils';
import { AuthService } from '../../application/auth.service.js';
import { RouterService, RouterLink } from '@flint/router';
import { isSeller } from '../../domain/user.js';

@Component({ selector: 'user-menu', shadow: 'none',
  imports: [RouterLink],
})
export class UserMenu extends FlintElement implements OnMount, OnUnmount {
  #auth = inject(AuthService);
  #router = inject(RouterService);
  #open = signal<boolean>(false);
  #escapePressed = keyPressed('Escape');

  onMount() {
    document.addEventListener('click', this.#onDocClick);

    // Close on Escape.
    effect(() => {
      if (this.#escapePressed.value && this.#open.peek()) {
        this.#open.value = false;
      }
    });
  }
  onUnmount() {
    document.removeEventListener('click', this.#onDocClick);
  }

  #onDocClick = (e: MouseEvent) => {
    if (!this.#open.peek()) return;
    const target = e.target as Node | null;
    if (target && this.contains(target)) return;
    this.#open.value = false;
  };

  #toggle = (e: MouseEvent) => {
    e.stopPropagation();
    this.#open.value = !this.#open.peek();
  };

  #close = () => { this.#open.value = false; };

  #onLogout = async () => {
    this.#open.value = false;
    await this.#auth.logout();
    void this.#router.push('/');
  };

  #onBecomeSeller = async () => {
    this.#open.value = false;
    await this.#auth.becomeSeller();
    void this.#router.push('/seller');
  };

  render() {
    return html`
      <div class="relative">
        ${() => {
          const user = this.#auth.user.value;
          if (!user) {
            return html`
              <button @click=${this.#toggle}
                class="px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 transition flex flex-col items-center gap-0.5">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                  <circle cx="12" cy="7" r="4"/>
                </svg>
                <span class="hidden sm:inline text-[10px]">Войти</span>
              </button>
            `;
          }
          const initials = user.name.split(' ').map(s => s[0]).slice(0, 2).join('').toUpperCase() || '?';
          return html`
            <button @click=${this.#toggle}
              class="px-2 py-1 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 transition flex items-center gap-2">
              <div class="w-8 h-8 rounded-full bg-gradient-to-br from-brand-400 to-violet-500 text-white flex items-center justify-center text-xs font-semibold">${initials}</div>
              <span class="hidden lg:inline text-sm">${user.name.split(' ')[0]}</span>
            </button>
          `;
        }}

        ${() => {
          if (!this.#open.value) return null;
          const user = this.#auth.user.value;
          if (!user) {
            return html`
              <div class="absolute right-0 top-full mt-2 w-56 bg-white rounded-xl shadow-lg border border-slate-100 z-50 p-2">
                <router-link to="/login" @click=${this.#close} class="block px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition">Войти</router-link>
                <router-link to="/register" @click=${this.#close} class="block px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition">Зарегистрироваться</router-link>
              </div>
            `;
          }
          return html`
            <div class="absolute right-0 top-full mt-2 w-64 bg-white rounded-xl shadow-lg border border-slate-100 z-50 overflow-hidden">
              <div class="px-4 py-3 bg-slate-50 border-b border-slate-100">
                <div class="font-medium text-slate-900 truncate">${user.name}</div>
                <div class="text-xs text-slate-500 truncate">${user.email}</div>
                <div class="text-xs text-slate-500 mt-1">
                  ${user.role === 'seller' || user.role === 'both' ? '🏪 Продавец' : '🛒 Покупатель'}
                </div>
              </div>
              <nav class="p-2">
                <router-link to="/orders" @click=${this.#close} class="block px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition">📦 Мои заказы</router-link>
                <router-link to="/favorites" @click=${this.#close} class="block px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition">❤️ Избранное</router-link>
                ${isSeller(user) ? html`
                  <router-link to="/seller" @click=${this.#close} class="block px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition">🏪 Кабинет продавца</router-link>
                ` : html`
                  <button @click=${this.#onBecomeSeller} class="w-full text-left px-3 py-2 rounded-lg text-sm text-brand-600 hover:bg-brand-50 transition">⭐ Стать продавцом</button>
                `}
                <button @click=${this.#onLogout} class="w-full text-left px-3 py-2 rounded-lg text-sm text-rose-600 hover:bg-rose-50 transition mt-1 border-t border-slate-100 pt-2">Выйти</button>
              </nav>
            </div>
          `;
        }}
      </div>
    `;
  }
}
