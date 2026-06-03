import { inject } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import type { Order } from '~/features/orders/domain.js';
import { PickupPointRepository } from '~/features/pickup-points/repository.js';
import { PICKUP_TYPE_LABELS } from '~/features/pickup-points/domain.js';

@Component({ selector: 'delivery-info', shadow: 'none' })
export class DeliveryInfo extends FlintElement {
  order = input<Order | null>(null, { type: Object });

  #pickupRepo = inject(PickupPointRepository);

  render() {
    return (
      <>{() => {
        const o = this.order.value;
        if (!o) return null;

        const isCourier = o.deliveryMethod === 'courier';
        const point = !isCourier && o.pickupPointId ? this.#pickupRepo.byId(o.pickupPointId) : null;

        return (
          <div class="bg-white rounded-xl shadow-sm p-5 space-y-4">
            <h3 class="font-semibold text-slate-900">{isCourier ? 'Доставка' : 'Самовывоз'}</h3>

            <div class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <div class="text-slate-500">Способ</div>
              <div class="text-slate-900">{isCourier ? 'Курьером по адресу' : 'Из пункта выдачи'}</div>

              {isCourier && o.deliveryAddress ? (
                <>
                  <div class="text-slate-500">Адрес</div>
                  <div class="text-slate-900 whitespace-pre-line">{o.deliveryAddress}</div>
                </>
              ) : null}

              {!isCourier && point ? (
                <>
                  <div class="text-slate-500">Пункт</div>
                  <div class="text-slate-900">
                    <div class="font-medium">{point.name}</div>
                    <div class="text-slate-600 text-xs mt-0.5">{PICKUP_TYPE_LABELS[point.type]}</div>
                  </div>

                  <div class="text-slate-500">Адрес</div>
                  <div class="text-slate-900">
                    {point.city}, {point.address}
                    {point.metro ? <><br /><span class="text-slate-600 text-xs">м. {point.metro}</span></> : null}
                  </div>

                  <div class="text-slate-500">Часы работы</div>
                  <div class="text-slate-900">{point.workingHours}</div>
                </>
              ) : null}

              {!isCourier && o.pickupPointId && !point ? (
                <>
                  <div class="text-slate-500">Пункт</div>
                  <div class="text-slate-500 italic">id: {o.pickupPointId}</div>
                </>
              ) : null}

              <div class="text-slate-500">Получатель</div>
              <div class="text-slate-900">
                {o.contactName}<br />
                <span class="text-slate-600">{o.contactPhone} · {o.contactEmail}</span>
              </div>
            </div>
          </div>
        );
      }}</>
    );
  }
}
