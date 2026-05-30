import { signal, derived, inject } from '@flint/core';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import type { Product } from '~/features/products/domain.js';

export class FavoritesService {
  #http = inject(HttpService);
  #auth = inject(AuthService);

  ids = signal<string[]>([]);
  products = signal<Product[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');

  count = derived(() => this.ids.value.length);
  isLoading = derived(() => this.#status.value === 'loading');

  constructor() {
    let lastUserId: string | null | undefined;
    const handle = (u: { id: string } | null) => {
      const userId = u?.id ?? null;
      if (userId === lastUserId) return;
      lastUserId = userId;
      if (userId) void this.refresh();
      else { this.ids.value = []; this.products.value = []; }
    };
    this.#auth.user.subscribe(handle, { immediate: true });
  }

  has(productId: string): boolean {
    return this.ids.value.includes(productId);
  }

  async refresh(): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) { this.ids.value = []; this.products.value = []; return; }
    this.#status.value = 'loading';
    try {
      const [{ ids }, products] = await Promise.all([
        this.#http.getJson<{ ids: string[] }>('/api/favorites'),
        this.#http.getJson<Product[]>('/api/favorites/products'),
      ]);
      this.ids.value = ids;
      this.products.value = products;
      this.#status.value = 'ready';
    } catch {
      this.#status.value = 'error';
    }
  }

  async toggle(productId: string): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) throw new Error('Sign in required');
    if (this.has(productId)) {
      this.ids.value = this.ids.peek().filter(id => id !== productId);
      this.products.value = this.products.peek().filter(p => p.id !== productId);
      await this.#http.delete(`/api/favorites/${encodeURIComponent(productId)}`);
    } else {
      this.ids.value = [...this.ids.peek(), productId];
      await this.#http.post('/api/favorites', { productId });
      void this.refresh();
    }
  }
}
