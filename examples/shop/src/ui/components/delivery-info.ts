import { Component, FlintElement, html, input } from '@flint/core';
import type { Order } from '../../domain/order.js';

@Component({ selector: 'delivery-info', shadow: 'none' })
export class DeliveryInfo extends FlintElement {
  order = input<Order | null>(null);

  protected render() {
    return html`${() => {
      const o = this.order.value;
      if (!o) return null;
      const a = o.deliveryAddress;
      const eta = o.estimatedDelivery
        ? new Date(o.estimatedDelivery).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
        : null;

      return html`
        <div class="bg-white rounded-xl shadow-sm p-5 space-y-4">
          <h3 class="font-semibold text-slate-900">Доставка</h3>

          <div class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <div class="text-slate-500">Способ</div>
            <div class="text-slate-900">${o.deliveryMethod === 'courier' ? 'Курьером по адресу' : 'Самовывоз'}</div>

            ${o.deliveryMethod === 'courier' ? html`
              <div class="text-slate-500">Адрес</div>
              <div class="text-slate-900">
                ${a.city}, ${a.street}, ${a.house}${a.apartment ? `, кв. ${a.apartment}` : ''}<br>
                <span class="text-slate-600">Индекс: ${a.postalCode}</span>
              </div>
            ` : null}

            <div class="text-slate-500">Получатель</div>
            <div class="text-slate-900">
              ${o.customer.name}<br>
              <span class="text-slate-600">${o.customer.phone} · ${o.customer.email}</span>
            </div>

            ${o.trackingNumber ? html`
              <div class="text-slate-500">Трек-номер</div>
              <div class="text-slate-900 font-mono">${o.trackingNumber}</div>
            ` : null}

            ${eta ? html`
              <div class="text-slate-500">Ожидается</div>
              <div class="text-emerald-700 font-medium">${eta}</div>
            ` : null}
          </div>
        </div>
      `;
    }}`;
  }
}
