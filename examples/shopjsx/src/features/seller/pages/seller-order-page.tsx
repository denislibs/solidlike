import { derived, inject, resource } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import type { OnMount } from '@flint/element';
import { RouterService, RouterLink } from '@flint/router';
import { SellerService } from '~/features/seller/seller.service.js';
import type { SellerOrder, SellerOrderItem } from '~/features/seller/seller.service.js';
import { AuthService } from '~/features/auth/auth.service.js';
import { PickupPointRepository } from '~/features/pickup-points/repository.js';
import { formatMoney, multiplyMoney } from '~/shared/domain/money.js';
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUS_FLOW,
  isFinalStatus,
  canCancel,
} from '~/features/orders/domain.js';
import type { OrderStatus } from '~/features/orders/domain.js';
import { PICKUP_TYPE_LABELS } from '~/features/pickup-points/domain.js';

const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  pending:    'Подтвердить оплату',
  paid:       'Принять и начать сборку',
  assembling: 'Заказ упакован',
  packed:     'Передать в доставку',
  shipped:    'Отметить как доставлен',
};

const STATUS_HINT: Partial<Record<OrderStatus, string>> = {
  pending:    'Покупатель ещё не оплатил. После оплаты заказ появится в работе.',
  paid:       'Заказ оплачен. Соберите товары со склада и нажмите «Начать сборку».',
  assembling: 'Идёт сборка. Когда товары упакованы — отметьте, что заказ упакован.',
  packed:     'Заказ упакован и ждёт передачи курьеру или в ПВЗ.',
  shipped:    'Заказ в пути. Дождитесь подтверждения доставки.',
  delivered:  'Заказ успешно доставлен покупателю.',
  cancelled:  'Заказ был отменён.',
};

const STATUS_BADGE: Record<OrderStatus, string> = {
  pending:    'bg-amber-100 text-amber-800',
  paid:       'bg-blue-100 text-blue-800',
  assembling: 'bg-indigo-100 text-indigo-800',
  packed:     'bg-cyan-100 text-cyan-800',
  shipped:    'bg-violet-100 text-violet-800',
  delivered:  'bg-emerald-100 text-emerald-800',
  cancelled:  'bg-rose-100 text-rose-700',
};

@Component({ selector: 'seller-order-page', shadow: 'none',
  imports: [RouterLink],
})
export class SellerOrderPage extends FlintElement implements OnMount {
  #router = inject(RouterService);
  #seller = inject(SellerService);
  #auth = inject(AuthService);
  #pickup = inject(PickupPointRepository);

  #orderId = derived(() => this.#router.route.value?.params['id'] ?? null);

  // Resource auto-refetches on id change and updates the seller cache
  // (via SellerService.getOrder). The UI reads the order from the cache so
  // optimistic patches from advance/cancel are picked up live.
  #fetchOrder = resource<SellerOrder | null>((signal) => {
    const id = this.#orderId.value;
    if (!id) return Promise.resolve(null);
    return this.#seller.getOrder(id, signal);
  });

  order = derived<SellerOrder | null>(() => {
    const id = this.#orderId.value;
    if (!id) return null;
    return this.#seller.orders.value.find(o => o.id === id) ?? null;
  });

  onMount() {
    window.scrollTo(0, 0);
  }

  #onAdvance = async () => {
    const o = this.order.peek();
    if (!o) return;
    try {
      await this.#seller.advanceOrder(o.id);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось обновить статус');
    }
  };

  #onCancel = async () => {
    const o = this.order.peek();
    if (!o) return;
    if (!confirm(`Отменить заказ ${o.id}? Это действие нельзя отменить.`)) return;
    try {
      await this.#seller.cancelOrder(o.id);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось отменить заказ');
    }
  };

  render() {
    return (
      <>{() => {
        const user = this.#auth.user.value;
        if (!user || (user.role !== 'seller' && user.role !== 'both')) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">🔐</div>
              <h2 class="text-xl font-semibold text-slate-900 mb-2">Доступно только продавцам</h2>
              <router-link to="/login" class="inline-block mt-4 px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 transition">Войти</router-link>
            </div>
          );
        }

        const err = this.#fetchOrder.error.value;
        if (err) {
          const msg = err instanceof Error ? err.message : 'Не удалось загрузить заказ';
          return (
            <div class="max-w-3xl mx-auto px-4 py-16 text-center">
              <div class="text-4xl mb-3">⚠️</div>
              <h2 class="text-xl font-semibold text-slate-900">Не удалось загрузить заказ</h2>
              <p class="text-slate-600 mt-2 text-sm">{msg}</p>
              <router-link to="/seller" class="inline-block mt-4 text-brand-600 hover:underline">← К заказам</router-link>
            </div>
          );
        }

        const o = this.order.value;
        if (!o) {
          return (
            <div class="max-w-3xl mx-auto px-4 py-12 text-center text-slate-500">
              <div class="text-4xl mb-2">⏳</div>
              <p>{this.#fetchOrder.loading.value ? 'Загружаем заказ…' : 'Заказ не найден'}</p>
            </div>
          );
        }

        return this.#renderOrder(o);
      }}</>
    );
  }

  #renderOrder(o: SellerOrder): unknown {
    const myItems: SellerOrderItem[] = o.items.filter(i => i.isMine);
    const otherItems: SellerOrderItem[] = o.items.filter(i => !i.isMine);
    const final = isFinalStatus(o.status);
    const nextLabel = NEXT_LABEL[o.status];
    const hint = STATUS_HINT[o.status];
    const isCourier = o.deliveryMethod === 'courier';
    const point = !isCourier && o.pickupPointId ? this.#pickup.byId(o.pickupPointId) : null;

    const created = new Date(o.createdAt).toLocaleString('ru-RU', {
      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });

    return (
      <div class="max-w-5xl mx-auto px-4 py-6 space-y-5">
        <div class="text-sm text-slate-500">
          <router-link to="/seller" class="hover:text-brand-600">← К списку заказов</router-link>
        </div>

        <header class="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h1 class="text-2xl font-bold text-slate-900">Заказ {o.id}</h1>
              <span class={`inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-full ${STATUS_BADGE[o.status]}`}>
                {ORDER_STATUS_LABELS[o.status]}
              </span>
            </div>
            <div class="text-sm text-slate-500 mt-1">Создан {created}</div>
          </div>
          <div class="text-right">
            <div class="text-xs text-slate-500 uppercase tracking-wide font-medium">Из вашего магазина</div>
            <div class="text-2xl font-bold text-slate-900">{formatMoney(o.myItemsTotal)}</div>
            <div class="text-xs text-slate-400 mt-0.5">Итого по заказу: {formatMoney(o.total)}</div>
          </div>
        </header>

        {this.#renderProgress(o)}

        {hint ? (
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700">
            {hint}
          </div>
        ) : null}

        {!final ? (
          <section class="bg-white rounded-2xl shadow-sm p-5 space-y-3">
            <h2 class="font-semibold text-slate-900">Действия</h2>
            <div class="flex flex-wrap gap-2">
              {nextLabel ? (
                <button onClick={this.#onAdvance}
                  class="px-5 py-2.5 bg-brand-600 text-white rounded-lg font-medium text-sm hover:bg-brand-700 transition">
                  {nextLabel} →
                </button>
              ) : null}
              <a href={`tel:${o.contactPhone}`}
                class="px-4 py-2.5 border border-slate-200 text-slate-700 rounded-lg font-medium text-sm hover:bg-slate-50 transition">
                📞 Позвонить покупателю
              </a>
              <a href={`mailto:${o.contactEmail}?subject=${encodeURIComponent('Заказ ' + o.id)}`}
                class="px-4 py-2.5 border border-slate-200 text-slate-700 rounded-lg font-medium text-sm hover:bg-slate-50 transition">
                ✉ Написать на email
              </a>
              {canCancel(o.status) ? (
                <button onClick={this.#onCancel}
                  class="px-4 py-2.5 border border-rose-200 text-rose-700 rounded-lg font-medium text-sm hover:bg-rose-50 transition ml-auto">
                  Отменить заказ
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        <div class="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5">
          <section class="bg-white rounded-2xl shadow-sm">
            <h2 class="font-semibold text-slate-900 px-5 py-4 border-b border-slate-100">
              Состав заказа
              <span class="ml-2 text-xs font-normal text-slate-500">
                ваших позиций: {myItems.length}{otherItems.length ? ` · других продавцов: ${otherItems.length}` : ''}
              </span>
            </h2>
            <ul class="divide-y divide-slate-100">
              {myItems.map(it => this.#renderItem(it, true))}
              {otherItems.map(it => this.#renderItem(it, false))}
            </ul>
            <div class="px-5 py-4 border-t border-slate-100 space-y-1.5 text-sm">
              <div class="flex justify-between text-slate-600">
                <span>Сумма ваших товаров</span>
                <span class="text-slate-900 font-semibold tabular-nums">{formatMoney(o.myItemsTotal)}</span>
              </div>
              <div class="flex justify-between text-slate-600">
                <span>Подытог по заказу</span>
                <span class="tabular-nums">{formatMoney(o.subtotal)}</span>
              </div>
              <div class="flex justify-between text-slate-600">
                <span>Доставка</span>
                <span class="tabular-nums">{o.shipping === 0 ? 'Бесплатно' : formatMoney(o.shipping)}</span>
              </div>
              <div class="flex justify-between text-base pt-2 border-t border-slate-100">
                <span class="font-semibold text-slate-900">Итого</span>
                <span class="font-semibold text-slate-900 tabular-nums">{formatMoney(o.total)}</span>
              </div>
            </div>
          </section>

          <aside class="space-y-4 h-fit">
            <section class="bg-white rounded-2xl shadow-sm p-5 space-y-3">
              <h3 class="font-semibold text-slate-900">{isCourier ? '🚚 Доставка' : '📍 Самовывоз'}</h3>
              {isCourier ? (
                <div>
                  <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Адрес</div>
                  <div class="text-sm text-slate-900 whitespace-pre-line">{o.deliveryAddress ?? '—'}</div>
                </div>
              ) : point ? (
                <>
                  <div>
                    <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Пункт выдачи</div>
                    <div class="text-sm text-slate-900 font-medium">{point.name}</div>
                    <div class="text-xs text-slate-500 mt-0.5">{PICKUP_TYPE_LABELS[point.type]}</div>
                  </div>
                  <div>
                    <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Адрес</div>
                    <div class="text-sm text-slate-900">{point.city}, {point.address}</div>
                    {point.metro ? <div class="text-xs text-slate-500 mt-0.5">м. {point.metro}</div> : null}
                  </div>
                  <div>
                    <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Часы работы</div>
                    <div class="text-sm text-slate-900">{point.workingHours}</div>
                  </div>
                </>
              ) : (
                <div class="text-sm text-slate-500 italic">id: {o.pickupPointId ?? '—'}</div>
              )}
            </section>

            <section class="bg-white rounded-2xl shadow-sm p-5 space-y-2.5">
              <h3 class="font-semibold text-slate-900">Покупатель</h3>
              <div>
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Имя</div>
                <div class="text-sm text-slate-900">{o.contactName}</div>
              </div>
              <div>
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Телефон</div>
                <a href={`tel:${o.contactPhone}`} class="text-sm text-brand-600 hover:underline">{o.contactPhone}</a>
              </div>
              <div>
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Email</div>
                <a href={`mailto:${o.contactEmail}`} class="text-sm text-brand-600 hover:underline break-all">{o.contactEmail}</a>
              </div>
              <div>
                <div class="text-xs text-slate-500 uppercase tracking-wide font-medium mb-0.5">Оплата</div>
                <div class="text-sm text-slate-900">{o.paymentMethod === 'card' ? 'Картой онлайн' : 'Наличными'}</div>
              </div>
            </section>
          </aside>
        </div>
      </div>
    );
  }

  #renderItem(it: SellerOrderItem, mine: boolean): unknown {
    const lineTotal = multiplyMoney(it.price, it.quantity);
    return (
      <li key={it.productId} class={mine ? 'px-5 py-4 flex items-center gap-4' : 'px-5 py-4 flex items-center gap-4 bg-slate-50/60'}>
        <router-link to={`/product/${it.productId}`} class="w-14 h-14 rounded-lg bg-slate-50 overflow-hidden flex-shrink-0">
          <img src={it.image} alt={it.name} class="w-full h-full object-contain p-1" />
        </router-link>
        <div class="flex-1 min-w-0">
          <router-link to={`/product/${it.productId}`} class="block">
            <div class="text-sm text-slate-900 truncate hover:text-brand-600 transition">{it.name}</div>
          </router-link>
          <div class="text-xs text-slate-500 mt-0.5">
            {formatMoney(it.price)} × {it.quantity}
            {!mine ? <span class="ml-2 inline-block px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-medium">{it.storeName}</span> : null}
          </div>
        </div>
        <div class="text-sm font-semibold text-slate-900 tabular-nums flex-shrink-0">{formatMoney(lineTotal)}</div>
      </li>
    );
  }

  #renderProgress(o: SellerOrder): unknown {
    const cancelled = o.status === 'cancelled';
    if (cancelled) {
      const at = o.cancelledAt ? new Date(o.cancelledAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      return (
        <section class="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-start gap-3">
          <div class="text-rose-600 text-2xl">✕</div>
          <div>
            <div class="font-semibold text-rose-900">Заказ отменён</div>
            {at ? <div class="text-sm text-rose-700 mt-0.5">{at}</div> : null}
          </div>
        </section>
      );
    }

    const flow = ORDER_STATUS_FLOW;
    const currentIdx = flow.indexOf(o.status);
    const stageDateAt: Record<OrderStatus, string | null | undefined> = {
      pending:    o.createdAt,
      paid:       o.paidAt,
      assembling: o.assembledAt,
      packed:     o.packedAt,
      shipped:    o.shippedAt,
      delivered:  o.deliveredAt,
      cancelled:  o.cancelledAt,
    };

    return (
      <section class="bg-white rounded-2xl shadow-sm p-5">
        <h2 class="font-semibold text-slate-900 mb-4">Прогресс заказа</h2>
        <ol class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {flow.map((status, idx) => {
            const finalReached = o.status === 'delivered';
            const isDone = idx < currentIdx || (finalReached && idx === currentIdx);
            const isCurrent = !finalReached && idx === currentIdx;
            const dotCls = isCurrent
              ? 'w-7 h-7 rounded-full bg-brand-600 text-white flex items-center justify-center text-xs font-bold ring-4 ring-brand-100'
              : isDone
                ? 'w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center text-xs font-bold'
                : 'w-7 h-7 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center text-xs font-bold';
            const titleCls = isCurrent
              ? 'text-sm font-semibold text-slate-900'
              : isDone
                ? 'text-sm font-medium text-slate-700'
                : 'text-sm text-slate-400';
            const at = stageDateAt[status];
            const dateStr = at ? new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

            return (
              <li key={status} class="flex items-start gap-2.5">
                <span class={dotCls}>{isDone ? '✓' : idx + 1}</span>
                <div class="flex-1 min-w-0">
                  <div class={titleCls}>{ORDER_STATUS_LABELS[status]}</div>
                  {dateStr ? <div class="text-xs text-slate-500 mt-0.5">{dateStr}</div> : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    );
  }
}

export default SellerOrderPage;
