import { html, inject } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import { CartService } from '../../application/cart.service.js';
import { AuthService } from '../../application/auth.service.js';
import { RouterService } from '@flint/router';

@Component({ selector: 'add-to-cart-button', shadow: 'none' })
export class AddToCartButton extends FlintElement {
  productId = input<string>('');
  inStock = input<boolean>(true);
  size = input<'sm' | 'md'>('md');

  #cart = inject(CartService);
  #auth = inject(AuthService);
  #router = inject(RouterService);

  #onClick = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    if (!this.#auth.isAuthenticated.peek()) {
      void this.#router.push('/login');
      return;
    }
    void this.#cart.add(this.productId.value);
  };

  render() {
    const inCart = () => this.#cart.has(this.productId.value);
    const klass = () => {
      const sm = this.size.value === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-4 py-2 text-base';
      const base = `inline-flex items-center justify-center font-medium rounded-lg transition ${sm}`;
      if (!this.inStock.value) return `${base} bg-slate-200 text-slate-500 cursor-not-allowed`;
      if (inCart()) return `${base} bg-emerald-100 text-emerald-700 hover:bg-emerald-200`;
      return `${base} bg-brand-600 text-white hover:bg-brand-700`;
    };
    const label = () => {
      if (!this.inStock.value) return 'Нет в наличии';
      if (inCart()) return '✓ В корзине';
      return 'В корзину';
    };

    return html`
      <button @click=${this.#onClick} class=${klass} ?disabled=${() => !this.inStock.value}>
        ${label}
      </button>
    `;
  }
}
