import type { Money } from './money.js';
import type { CartItem } from './cart.js';
import type { Customer, Address, DeliveryMethod } from './customer.js';

export type OrderStatus =
  | 'pending'      // только что создан, ждёт оплаты
  | 'paid'         // оплачен
  | 'processing'   // собирается
  | 'shipped'      // отправлен
  | 'delivered'    // доставлен
  | 'cancelled';   // отменён

export interface OrderStatusEntry {
  status: OrderStatus;
  at: string;       // ISO timestamp
  note?: string;
}

export interface Order {
  id: string;
  items: CartItem[];
  subtotal: Money;
  shipping: Money;
  total: Money;
  customer: Customer;
  // For courier delivery — full address. For pickup — undefined.
  deliveryAddress?: Address;
  // For pickup delivery — id of the selected pickup point. For courier — undefined.
  pickupPointId?: string;
  deliveryMethod: DeliveryMethod;
  status: OrderStatus;
  statusHistory: OrderStatusEntry[];
  trackingNumber?: string;
  estimatedDelivery?: string;
  createdAt: string;
  paidAt?: string;
  shippedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending:    'Ожидает оплаты',
  paid:       'Оплачен',
  processing: 'Собирается',
  shipped:    'В доставке',
  delivered:  'Доставлен',
  cancelled:  'Отменён',
};

export const ORDER_STATUS_FLOW: OrderStatus[] = [
  'pending', 'paid', 'processing', 'shipped', 'delivered',
];

export function isFinalStatus(s: OrderStatus): boolean {
  return s === 'delivered' || s === 'cancelled';
}

export function canCancel(s: OrderStatus): boolean {
  return s === 'pending' || s === 'paid' || s === 'processing';
}
