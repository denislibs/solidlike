import { Component, FlintElement, html, input, inject } from '@flint/core';
import type { Order } from '../../domain/order.js';
import { PickupPointRepository } from '../../infrastructure/pickup-point-repository.js';
import { PICKUP_TYPE_LABELS } from '../../domain/pickup-point.js';

@Component({ selector: 'delivery-info', shadow: 'none' })
export class DeliveryInfo extends FlintElement {
  order = input<Order | null>(null);

  #pickupRepo = inject(PickupPointRepository);

  render() {
    return html`${() => {
      const o = this.order.value;
      if (!o) return null;
      const eta = o.estimatedDelivery
        ? new Date(o.estimatedDelivery).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
        : null;

      const isCourier = o.deliveryMethod === 'courier';
      const a = o.deliveryAddress;
      const point = !isCourier && o.pickupPointId ? this.#pickupRepo.byId(o.pickupPointId) : null;

      return html`
        <div class="bg-white rounded-xl shadow-sm p-5 space-y-4">
          <h3 class="font-semibold text-slate-900">${isCourier ? 'Доставка' : 'Самовывоз'}</h3>

          <div class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <div class="text-slate-500">Способ</div>
            <div class="text-slate-900">${isCourier ? 'Курьером по адресу' : 'Из пункта выдачи'}</div>

            ${isCourier && a ? html`
              <div class="text-slate-500">Адрес</div>
              <div class="text-slate-900">
                ${a.city}, ${a.street}, ${a.house}${a.apartment ? `, кв. ${a.apartment}` : ''}<br>
                <span class="text-slate-600">Индекс: ${a.postalCode}</span>
              </div>
            ` : null}

            ${!isCourier && point ? html`
              <div class="text-slate-500">Пункт</div>
              <div class="text-slate-900">
                <div class="font-medium">${point.name}</div>
                <div class="text-slate-600 text-xs mt-0.5">${PICKUP_TYPE_LABELS[point.type]}</div>
              </div>

              <div class="text-slate-500">Адрес</div>
              <div class="text-slate-900">
                ${point.city}, ${point.address}
                ${point.metro ? html`<br><span class="text-slate-600 text-xs">м. ${point.metro}</span>` : null}
              </div>

              <div class="text-slate-500">Часы работы</div>
              <div class="text-slate-900">${point.workingHours}</div>
            ` : null}

            ${!isCourier && o.pickupPointId && !point ? html`
              <div class="text-slate-500">Пункт</div>
              <div class="text-slate-500 italic">id: ${o.pickupPointId} (не загружен)</div>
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
              <div class="text-slate-500">${isCourier ? 'Ожидается' : 'Готов к выдаче'}</div>
              <div class="text-emerald-700 font-medium">${eta}</div>
            ` : null}
          </div>
        </div>
      `;
    }}`;
  }
}
