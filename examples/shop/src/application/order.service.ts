import { signal, derived, effect, inject } from '@flint/core';
import { Storage } from '../infrastructure/storage.js';
import { ProductRepository } from '../infrastructure/product-repository.js';
import { CartService } from './cart.service.js';
import type { CartItem } from '../domain/cart.js';
import type { Customer, Address, DeliveryMethod } from '../domain/customer.js';
import type { Order, OrderStatus } from '../domain/order.js';
import { ORDER_STATUS_FLOW, isFinalStatus } from '../domain/order.js';
import { addMoney, multiplyMoney } from '../domain/money.js';

const KEY = 'flint:shop:orders';
const SHIPPING_COST = 50000; // 500₽
const FREE_SHIPPING_THRESHOLD = 5_000_000; // 50 000₽

// Demo timing for status auto-progress (ms).
// Real-world this would come from a backend; we simulate locally.
const STATUS_DELAYS: Partial<Record<OrderStatus, number>> = {
  pending:    3_000,    // → paid
  paid:       5_000,    // → processing
  processing: 8_000,    // → shipped
  shipped:    15_000,   // → delivered
};

export type PlaceOrderInput =
  | { customer: Customer; deliveryMethod: 'courier'; deliveryAddress: Address }
  | { customer: Customer; deliveryMethod: 'pickup';  pickupPointId: string };

export class OrderService {
  #storage = inject(Storage);
  #repo = inject(ProductRepository);
  #cart = inject(CartService);

  orders = signal<Order[]>(this.#storage.read<Order[]>(KEY) ?? []);

  activeOrdersCount = derived(() =>
    this.orders.value.filter(o => !isFinalStatus(o.status)).length,
  );

  #timers = new Map<string, number>();

  constructor() {
    effect(() => {
      this.#storage.write(KEY, this.orders.value);
    });

    // Resume timers for any non-final orders left over from a previous session.
    queueMicrotask(() => {
      for (const order of this.orders.peek()) {
        if (!isFinalStatus(order.status)) this.#scheduleNext(order.id);
      }
    });
  }

  byId(id: string): Order | undefined {
    return this.orders.value.find(o => o.id === id);
  }

  placeOrder(input: PlaceOrderInput): Order {
    const items: CartItem[] = this.#cart.items.value.slice();
    const subtotal = items.reduce((acc, it) => {
      const p = this.#repo.byId(it.productId);
      return p ? addMoney(acc, multiplyMoney(p.price, it.quantity)) : acc;
    }, 0);
    const shipping = input.deliveryMethod === 'pickup' || subtotal >= FREE_SHIPPING_THRESHOLD
      ? 0
      : SHIPPING_COST;
    const total = addMoney(subtotal, shipping);

    const now = new Date().toISOString();
    const id = generateOrderId();

    const order: Order = {
      id,
      items,
      subtotal,
      shipping,
      total,
      customer: input.customer,
      deliveryMethod: input.deliveryMethod,
      ...(input.deliveryMethod === 'courier'
        ? { deliveryAddress: input.deliveryAddress }
        : { pickupPointId: input.pickupPointId }),
      status: 'pending',
      statusHistory: [{ status: 'pending', at: now }],
      createdAt: now,
    };

    this.orders.value = [order, ...this.orders.value];
    this.#cart.clear();
    this.#scheduleNext(id);
    return order;
  }

  cancel(id: string): void {
    const order = this.byId(id);
    if (!order) return;
    if (order.status === 'delivered' || order.status === 'cancelled') return;
    const now = new Date().toISOString();
    this.#updateOrder(id, prev => ({
      ...prev,
      status: 'cancelled',
      cancelledAt: now,
      statusHistory: [...prev.statusHistory, { status: 'cancelled', at: now, note: 'Отменён пользователем' }],
    }));
    this.#clearTimer(id);
  }

  /** Demo helper: skip current status delay and advance immediately. */
  advanceStatus(id: string): void {
    const order = this.byId(id);
    if (!order || isFinalStatus(order.status)) return;
    this.#clearTimer(id);
    this.#advance(id);
  }

  // Internal: schedule next status transition based on STATUS_DELAYS.
  #scheduleNext(id: string): void {
    const order = this.byId(id);
    if (!order || isFinalStatus(order.status)) return;
    const delay = STATUS_DELAYS[order.status];
    if (delay === undefined) return;
    this.#clearTimer(id);
    const handle = window.setTimeout(() => this.#advance(id), delay);
    this.#timers.set(id, handle);
  }

  // Internal: move order to next status in the flow.
  #advance(id: string): void {
    const order = this.byId(id);
    if (!order || isFinalStatus(order.status)) return;
    const idx = ORDER_STATUS_FLOW.indexOf(order.status);
    if (idx < 0 || idx === ORDER_STATUS_FLOW.length - 1) return;
    const next = ORDER_STATUS_FLOW[idx + 1]!;
    const now = new Date().toISOString();

    this.#updateOrder(id, prev => {
      const patch: Partial<Order> = {
        status: next,
        statusHistory: [...prev.statusHistory, { status: next, at: now }],
      };
      if (next === 'paid') patch.paidAt = now;
      if (next === 'shipped') {
        patch.shippedAt = now;
        patch.trackingNumber = generateTrackingNumber();
        const eta = new Date();
        eta.setDate(eta.getDate() + 3 + Math.floor(Math.random() * 3));
        patch.estimatedDelivery = eta.toISOString();
      }
      if (next === 'delivered') patch.deliveredAt = now;
      return { ...prev, ...patch };
    });

    if (!isFinalStatus(next)) this.#scheduleNext(id);
  }

  #updateOrder(id: string, patch: (prev: Order) => Order): void {
    this.orders.value = this.orders.value.map(o => o.id === id ? patch(o) : o);
  }

  #clearTimer(id: string): void {
    const h = this.#timers.get(id);
    if (h !== undefined) {
      clearTimeout(h);
      this.#timers.delete(id);
    }
  }
}

function generateOrderId(): string {
  const year = new Date().getFullYear();
  const seq = Math.floor(Math.random() * 9000) + 1000;
  return `ORD-${year}-${seq}`;
}

function generateTrackingNumber(): string {
  const part = (n: number) => Math.floor(Math.random() * Math.pow(10, n)).toString().padStart(n, '0');
  return `RU${part(9)}FX`;
}
