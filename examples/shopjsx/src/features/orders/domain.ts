import type { Money } from '~/shared/domain/money.js';
import type { CartItem } from '~/features/cart/domain.js';
import type { DeliveryMethod } from '~/features/checkout/customer.js';

export type OrderStatus =
  | 'pending'
  | 'paid'
  | 'assembling'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface OrderStatusEntry {
  status: OrderStatus;
  at: string;
  note?: string;
}

export interface OrderItem {
  productId: string;
  quantity: number;
  price: Money;
  name: string;
  image: string;
}

export interface Order {
  id: string;
  items: OrderItem[];
  subtotal: Money;
  shipping: Money;
  total: Money;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  deliveryMethod: DeliveryMethod;
  deliveryAddress?: string | null;
  pickupPointId?: string | null;
  paymentMethod: string;
  status: OrderStatus;
  createdAt: string;
  paidAt?: string | null;
  assembledAt?: string | null;
  packedAt?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending:    'Ожидает оплаты',
  paid:       'Оплачен',
  assembling: 'Собирается',
  packed:     'Упакован',
  shipped:    'В доставке',
  delivered:  'Доставлен',
  cancelled:  'Отменён',
};

export const ORDER_STATUS_FLOW: OrderStatus[] = [
  'pending', 'paid', 'assembling', 'packed', 'shipped', 'delivered',
];

export function isFinalStatus(s: OrderStatus): boolean {
  return s === 'delivered' || s === 'cancelled';
}

export function canCancel(s: OrderStatus): boolean {
  return s === 'pending' || s === 'paid' || s === 'assembling';
}

export function buildStatusHistory(o: Pick<Order, 'createdAt' | 'paidAt' | 'assembledAt' | 'packedAt' | 'shippedAt' | 'deliveredAt' | 'cancelledAt'>): OrderStatusEntry[] {
  const entries: OrderStatusEntry[] = [{ status: 'pending', at: o.createdAt }];
  if (o.paidAt) entries.push({ status: 'paid', at: o.paidAt });
  if (o.assembledAt) entries.push({ status: 'assembling', at: o.assembledAt });
  if (o.packedAt) entries.push({ status: 'packed', at: o.packedAt });
  if (o.shippedAt) entries.push({ status: 'shipped', at: o.shippedAt });
  if (o.deliveredAt) entries.push({ status: 'delivered', at: o.deliveredAt });
  if (o.cancelledAt) entries.push({ status: 'cancelled', at: o.cancelledAt, note: 'Отменён пользователем' });
  return entries;
}

void ({} as CartItem);
