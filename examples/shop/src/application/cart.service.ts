import { signal, derived, effect, inject } from '@flint/core';
import { Storage } from '../infrastructure/storage.js';
import { ProductRepository } from '../infrastructure/product-repository.js';
import type { CartItem } from '../domain/cart.js';
import { addMoney, multiplyMoney } from '../domain/money.js';

const KEY = 'flint:shop:cart';

export class CartService {
  #storage = inject(Storage);
  #repo = inject(ProductRepository);

  items = signal<CartItem[]>(this.#storage.read<CartItem[]>(KEY) ?? []);

  count = derived(() => this.items.value.reduce((acc, it) => acc + it.quantity, 0));

  subtotal = derived(() => {
    return this.items.value.reduce((acc, it) => {
      const p = this.#repo.byId(it.productId);
      if (!p) return acc;
      return addMoney(acc, multiplyMoney(p.price, it.quantity));
    }, 0);
  });

  isEmpty = derived(() => this.items.value.length === 0);

  constructor() {
    // Persist to localStorage on every change.
    effect(() => {
      this.#storage.write(KEY, this.items.value);
    });
  }

  add(productId: string, quantity: number = 1): void {
    const cur = this.items.value;
    const existing = cur.find(it => it.productId === productId);
    if (existing) {
      this.items.value = cur.map(it =>
        it.productId === productId ? { ...it, quantity: it.quantity + quantity } : it,
      );
    } else {
      this.items.value = [...cur, { productId, quantity }];
    }
  }

  remove(productId: string): void {
    this.items.value = this.items.value.filter(it => it.productId !== productId);
  }

  setQuantity(productId: string, quantity: number): void {
    if (quantity <= 0) return this.remove(productId);
    this.items.value = this.items.value.map(it =>
      it.productId === productId ? { ...it, quantity } : it,
    );
  }

  clear(): void {
    this.items.value = [];
  }

  has(productId: string): boolean {
    return this.items.value.some(it => it.productId === productId);
  }
}
