import { signal, derived, inject } from '@flint/core';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import type { CartItem } from '~/features/cart/domain.js';
import { addMoney, multiplyMoney } from '~/shared/domain/money.js';

export class CartService {
  #http = inject(HttpService);
  #auth = inject(AuthService);

  items = signal<CartItem[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');

  count = derived(() => this.items.value.reduce((acc, it) => acc + it.quantity, 0));
  subtotal = derived(() => this.items.value.reduce((acc, it) => addMoney(acc, multiplyMoney(it.price, it.quantity)), 0));
  isEmpty = derived(() => this.items.value.length === 0);
  isLoading = derived(() => this.#status.value === 'loading');

  constructor() {
    let lastUserId: string | null | undefined;
    const handle = (u: { id: string } | null) => {
      const userId = u?.id ?? null;
      if (userId === lastUserId) return;
      lastUserId = userId;
      if (userId) void this.refresh();
      else this.items.value = [];
    };
    this.#auth.user.subscribe(handle, { immediate: true });
  }

  async refresh(): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) { this.items.value = []; return; }
    this.#status.value = 'loading';
    try {
      const { items } = await this.#http.getJson<{ items: CartItem[] }>('/api/cart');
      this.items.value = items;
      this.#status.value = 'ready';
    } catch {
      this.#status.value = 'error';
    }
  }

  async add(productId: string, quantity: number = 1): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) throw new Error('Sign in required');
    const existing = this.items.peek().find(it => it.productId === productId);
    const newQty = (existing?.quantity ?? 0) + quantity;
    await this.#http.post('/api/cart/items', { productId, quantity: newQty });
    await this.refresh();
  }

  async remove(productId: string): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) return;
    this.items.value = this.items.peek().filter(it => it.productId !== productId);
    await this.#http.delete(`/api/cart/items/${encodeURIComponent(productId)}`);
  }

  async setQuantity(productId: string, quantity: number): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) return;
    if (quantity <= 0) return this.remove(productId);
    this.items.value = this.items.peek().map(it =>
      it.productId === productId ? { ...it, quantity } : it,
    );
    await this.#http.patch(`/api/cart/items/${encodeURIComponent(productId)}`, { quantity });
  }

  async clear(): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) return;
    this.items.value = [];
    await this.#http.delete('/api/cart');
  }

  has(productId: string): boolean {
    return this.items.value.some(it => it.productId === productId);
  }
}
