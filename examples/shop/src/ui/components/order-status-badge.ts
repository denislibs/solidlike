import { Component, FlintElement, html, input } from '@flint/core';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../../domain/order.js';

const COLORS: Record<OrderStatus, string> = {
  pending:    'bg-amber-100 text-amber-800',
  paid:       'bg-blue-100 text-blue-800',
  processing: 'bg-indigo-100 text-indigo-800',
  shipped:    'bg-violet-100 text-violet-800',
  delivered:  'bg-emerald-100 text-emerald-800',
  cancelled:  'bg-rose-100 text-rose-800',
};

@Component({ selector: 'order-status-badge', shadow: 'none' })
export class OrderStatusBadge extends FlintElement {
  status = input<OrderStatus>('pending');

  protected render() {
    const klass = () => {
      const c = COLORS[this.status.value];
      return `inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-full ${c}`;
    };
    return html`<span class=${klass}>${() => ORDER_STATUS_LABELS[this.status.value]}</span>`;
  }
}
