import { html, signal, inject, effect } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount, OnUnmount } from '@flint/element';
import { keyPressed } from "@flint/utils";
import { CartService } from "../../application/cart.service.js";
import { FavoritesService } from "../../application/favorites.service.js";
import { OrderService } from "../../application/order.service.js";
import { CatalogService } from "../../application/catalog.service.js";
import { RouterService, RouterLink } from "@flint/router";
import { CategoryMenu } from "../components/category-menu.js";
import { UserMenu } from "../components/user-menu.js";

@Component({
  selector: "app-header",
  shadow: "none",
  imports: [CategoryMenu, UserMenu, RouterLink],
})
export class AppHeader extends FlintElement implements OnMount, OnUnmount {
  #cart = inject(CartService);
  #favorites = inject(FavoritesService);
  #orders = inject(OrderService);
  #catalog = inject(CatalogService);
  #router = inject(RouterService);

  #menuOpen = signal<boolean>(false);
  #escapePressed = keyPressed("Escape");
  #lastPath: string | null = null;

  onMount() {
    document.addEventListener("click", this.#onDocClick);

    // Close menu on route change.
    effect(() => {
      const path = this.#router.route.value?.path ?? null;
      if (this.#lastPath !== null && path !== this.#lastPath) {
        this.#menuOpen.value = false;
      }
      this.#lastPath = path;
    });

    // Close menu on Escape.
    effect(() => {
      if (this.#escapePressed.value && this.#menuOpen.peek()) {
        this.#menuOpen.value = false;
      }
    });
  }

  onUnmount() {
    document.removeEventListener("click", this.#onDocClick);
  }

  #onDocClick = (e: MouseEvent) => {
    if (!this.#menuOpen.peek()) return;
    const target = e.target as Node | null;
    if (target && this.contains(target)) return;
    this.#menuOpen.value = false;
  };

  #toggleMenu = (e: MouseEvent) => {
    e.stopPropagation();
    this.#menuOpen.value = !this.#menuOpen.peek();
  };

  #closeMenu = () => {
    this.#menuOpen.value = false;
  };

  #onSearchInput = (e: Event) => {
    this.#catalog.search.value = (e.target as HTMLInputElement).value;
  };

  #onSearchSubmit = (e: Event) => {
    e.preventDefault();
    void this.#router.push("/catalog");
  };

  render() {
    return html`
      <header
        class="bg-white border-b border-slate-200 sticky top-0 z-30 relative"
      >
        <div class="max-w-7xl mx-auto px-4 py-3 flex items-center gap-4">
          <router-link
            to="/"
            class="flex items-center gap-2 font-bold text-lg text-slate-900 hover:text-brand-600 transition flex-shrink-0"
          >
            <span class="text-brand-600">⚡</span>
            <span class="hidden sm:inline">Flint Shop</span>
          </router-link>

          <button
            @click=${this.#toggleMenu}
            class=${() =>
              this.#menuOpen.value
                ? "flex items-center gap-2 px-3 py-2 rounded-lg bg-brand-600 text-white font-medium text-sm transition"
                : "flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-sm transition"}
            type="button"
          >
            <svg
              class="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
            <span class="hidden sm:inline">Каталог</span>
          </button>

          <form @submit=${this.#onSearchSubmit} class="flex-1 max-w-2xl">
            <div class="relative">
              <input
                type="search"
                placeholder="Найти товар..."
                .value=${this.#catalog.search.value}
                @input=${this.#onSearchInput}
                class="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg text-sm bg-slate-50 focus:bg-white focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
              <svg
                class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <circle cx="11" cy="11" r="8"></circle>
                <path d="m21 21-4.3-4.3"></path>
              </svg>
            </div>
          </form>

          <nav class="flex items-center gap-1">
            <router-link
              to="/orders"
              class="relative px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 transition flex flex-col items-center gap-0.5"
            >
              <svg
                class="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M12 2 3 7v10c0 1 1 2 2 2h14c1 0 2-1 2-2V7l-9-5z" />
                <path d="M3 7l9 5 9-5" />
              </svg>
              <span class="hidden sm:inline text-[10px]">Заказы</span>
              ${() =>
                this.#orders.activeOrdersCount.value > 0
                  ? html`
                      <span
                        class="absolute top-0 right-1 bg-brand-600 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold"
                        >${this.#orders.activeOrdersCount}</span
                      >
                    `
                  : null}
            </router-link>

            <router-link
              to="/favorites"
              class="relative px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 transition flex flex-col items-center gap-0.5"
            >
              <svg
                class="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path
                  d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
                />
              </svg>
              <span class="hidden sm:inline text-[10px]">Избранное</span>
              ${() =>
                this.#favorites.count.value > 0
                  ? html`
                      <span
                        class="absolute top-0 right-1 bg-rose-500 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold"
                        >${this.#favorites.count}</span
                      >
                    `
                  : null}
            </router-link>

            <router-link
              to="/cart"
              class="relative px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 transition flex flex-col items-center gap-0.5"
            >
              <svg
                class="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="9" cy="21" r="1" />
                <circle cx="20" cy="21" r="1" />
                <path
                  d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"
                />
              </svg>
              <span class="hidden sm:inline text-[10px]">Корзина</span>
              ${() =>
                this.#cart.count.value > 0
                  ? html`
                      <span
                        class="absolute top-0 right-1 bg-brand-600 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold"
                        >${this.#cart.count}</span
                      >
                    `
                  : null}
            </router-link>

            <user-menu></user-menu>
          </nav>
        </div>

        ${() =>
          this.#menuOpen.value
            ? html`<category-menu @closed=${this.#closeMenu}></category-menu>`
            : null}
      </header>
    `;
  }
}
