import { Component, FlintElement, html, input } from '@flint/core';
import type { Order, OrderStatus } from '../../domain/order.js';
import { ORDER_STATUS_FLOW, ORDER_STATUS_LABELS } from '../../domain/order.js';

const STATUS_DESCRIPTIONS: Record<OrderStatus, string> = {
  pending:    'Ожидаем оплату',
  paid:       'Оплата прошла, готовим заказ',
  processing: 'Собираем товары на складе',
  shipped:    'Заказ передан в службу доставки',
  delivered:  'Заказ доставлен получателю',
  cancelled:  'Заказ был отменён',
};

@Component({ selector: 'order-timeline', shadow: 'none' })
export class OrderTimeline extends FlintElement {
  order = input<Order | null>(null);

  protected render() {
    return html`${() => {
      const o = this.order.value;
      if (!o) return null;

      // Build a per-status entry: completed if в history, current if равен текущему статусу.
      const historyMap = new Map(o.statusHistory.map(e => [e.status, e]));
      const isCancelled = o.status === 'cancelled';

      return html`
        <ol class="relative border-l-2 border-slate-200 ml-3 space-y-6">
          ${ORDER_STATUS_FLOW.map(status => {
            const entry = historyMap.get(status);
            const isCompleted = entry !== undefined;
            const isCurrent = !isCancelled && status === o.status;
            const isFuture = !isCompleted && !isCurrent;

            const dotCls = isCurrent
              ? 'bg-brand-600 ring-4 ring-brand-100 animate-pulse'
              : isCompleted
                ? 'bg-emerald-500'
                : 'bg-slate-300';

            const titleCls = isFuture ? 'text-slate-400' : 'text-slate-900 font-medium';
            const descCls = isFuture ? 'text-slate-400' : 'text-slate-600';
            const dateStr = entry ? new Date(entry.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

            return html`
              <li class="ml-8 relative">
                <span class=${`absolute -left-[2.4rem] top-1 w-4 h-4 rounded-full ${dotCls}`}></span>
                <div class=${titleCls}>${ORDER_STATUS_LABELS[status]}</div>
                <div class=${`text-sm ${descCls}`}>${STATUS_DESCRIPTIONS[status]}</div>
                ${dateStr ? html`<div class="text-xs text-slate-500 mt-1">${dateStr}</div>` : null}
                ${entry?.note ? html`<div class="text-xs text-slate-500 italic mt-1">${entry.note}</div>` : null}
              </li>
            `;
          })}
          ${isCancelled ? (() => {
            const cancelEntry = o.statusHistory.find(e => e.status === 'cancelled');
            const dateStr = cancelEntry ? new Date(cancelEntry.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
            return html`
              <li class="ml-8 relative">
                <span class="absolute -left-[2.4rem] top-1 w-4 h-4 rounded-full bg-rose-500 ring-4 ring-rose-100"></span>
                <div class="text-rose-700 font-medium">${ORDER_STATUS_LABELS.cancelled}</div>
                <div class="text-sm text-rose-600">${STATUS_DESCRIPTIONS.cancelled}</div>
                ${dateStr ? html`<div class="text-xs text-rose-500 mt-1">${dateStr}</div>` : null}
                ${cancelEntry?.note ? html`<div class="text-xs text-rose-500 italic mt-1">${cancelEntry.note}</div>` : null}
              </li>
            `;
          })() : null}
        </ol>
      `;
    }}`;
  }
}
