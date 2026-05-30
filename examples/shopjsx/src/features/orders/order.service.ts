import { signal, derived, inject } from '@flint/core';
import { HttpService } from '~/shared/infrastructure/http.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import type { Order } from '~/features/orders/domain.js';
import { isFinalStatus } from '~/features/orders/domain.js';

export interface PlaceOrderInput {
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  deliveryMethod: 'courier' | 'pickup';
  deliveryAddress?: string;
  pickupPointId?: string;
  paymentMethod?: 'card' | 'cash';
}

export class OrderService {
  #http = inject(HttpService);
  #auth = inject(AuthService);

  orders = signal<Order[]>([]);
  #status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');

  activeOrdersCount = derived(() =>
    this.orders.value.filter(o => !isFinalStatus(o.status)).length,
  );
  isLoading = derived(() => this.#status.value === 'loading');

  constructor() {
    let lastUserId: string | null | undefined;
    const handle = (u: { id: string } | null) => {
      const userId = u?.id ?? null;
      if (userId === lastUserId) return;
      lastUserId = userId;
      if (userId) void this.refresh();
      else this.orders.value = [];
    };
    this.#auth.user.subscribe(handle, { immediate: true });
  }

  byId(id: string): Order | undefined {
    return this.orders.value.find(o => o.id === id);
  }

  async refresh(): Promise<void> {
    if (!this.#auth.isAuthenticated.peek()) { this.orders.value = []; return; }
    this.#status.value = 'loading';
    try {
      this.orders.value = await this.#http.getJson<Order[]>('/api/orders');
      this.#status.value = 'ready';
    } catch {
      this.#status.value = 'error';
    }
  }

  async placeOrder(input: PlaceOrderInput): Promise<Order> {
    const order = await this.#http.post<Order>('/api/orders', input);
    this.orders.value = [order, ...this.orders.peek()];
    return order;
  }

  async cancel(id: string): Promise<void> {
    const updated = await this.#http.post<Order>(`/api/orders/${encodeURIComponent(id)}/cancel`);
    this.orders.value = this.orders.peek().map(o => o.id === id ? updated : o);
  }

  async advanceStatus(id: string): Promise<void> {
    const updated = await this.#http.post<Order>(`/api/orders/${encodeURIComponent(id)}/advance`);
    this.orders.value = this.orders.peek().map(o => o.id === id ? updated : o);
  }
}
