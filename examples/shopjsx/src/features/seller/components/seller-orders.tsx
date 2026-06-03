import { derived, signal, inject } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { SellerService } from "~/features/seller/seller.service.js";
import type {
  SellerOrder,
  SellerOrderItem,
} from "~/features/seller/seller.service.js";
import { formatMoney, multiplyMoney } from "~/shared/domain/money.js";
import {
  ORDER_STATUS_LABELS,
  isFinalStatus,
  canCancel,
} from "~/features/orders/domain.js";
import type { OrderStatus } from "~/features/orders/domain.js";

import { RouterLink } from "@flint/router";
const STATUS_BADGE: Record<OrderStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  paid: "bg-blue-100 text-blue-800",
  assembling: "bg-indigo-100 text-indigo-800",
  packed: "bg-cyan-100 text-cyan-800",
  shipped: "bg-violet-100 text-violet-800",
  delivered: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-rose-100 text-rose-700",
};

const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  pending: "Подтвердить оплату",
  paid: "Начать сборку",
  assembling: "Заказ упакован",
  packed: "Передать в доставку",
  shipped: "Отметить как доставлен",
};

@Component({ selector: "seller-orders", shadow: "none", imports: [RouterLink] })
export class SellerOrders extends FlintElement {
  #seller = inject(SellerService);

  #filter = signal<"all" | OrderStatus>("all");

  filtered = derived(() => {
    const f = this.#filter.value;
    const list = this.#seller.orders.value;
    return f === "all" ? list : list.filter((o) => o.status === f);
  });

  countsByStatus = derived(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const o of this.#seller.orders.value) {
      counts.all = (counts.all ?? 0) + 1;
      counts[o.status] = (counts[o.status] ?? 0) + 1;
    }
    return counts;
  });

  #onAdvance = (id: string) => async () => {
    await this.#seller.advanceOrder(id);
  };

  #onCancel = (id: string) => async () => {
    if (!confirm("Отменить заказ покупателя?")) return;
    await this.#seller.cancelOrder(id);
  };

  #setFilter = (f: "all" | OrderStatus) => () => {
    this.#filter.value = f;
  };

  #renderTab(label: string, value: "all" | OrderStatus): unknown {
    return (
      <>
        {() => {
          const isActive = this.#filter.value === value;
          const count = this.countsByStatus.value[value] ?? 0;
          const cls = isActive
            ? "px-3 py-1.5 rounded-full text-sm font-medium bg-brand-600 text-white whitespace-nowrap"
            : "px-3 py-1.5 rounded-full text-sm font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 transition whitespace-nowrap";
          return (
            <button onClick={this.#setFilter(value)} class={cls}>
              {label} <span class="opacity-70">{count}</span>
            </button>
          );
        }}
      </>
    );
  }

  render() {
    return (
      <>
        {() => {
          const orders = this.filtered.value;
          return (
            <div class="space-y-4">
              <div class="flex flex-wrap gap-2">
                {this.#renderTab("Все", "all")}
                {this.#renderTab("Ожидают оплаты", "pending")}
                {this.#renderTab("Новые", "paid")}
                {this.#renderTab("Собираются", "assembling")}
                {this.#renderTab("Упакованы", "packed")}
                {this.#renderTab("В доставке", "shipped")}
                {this.#renderTab("Доставлены", "delivered")}
                {this.#renderTab("Отменены", "cancelled")}
              </div>

              {orders.length === 0 ? (
                <div class="text-center py-12 text-slate-500">
                  <div class="text-4xl mb-2">📭</div>
                  <p>Нет заказов в этой категории</p>
                </div>
              ) : (
                <div class="space-y-3">
                  {orders.map((o) => this.#renderOrder(o))}
                </div>
              )}
            </div>
          );
        }}
      </>
    );
  }

  #renderOrder(o: SellerOrder): unknown {
    const date = new Date(o.createdAt).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    const myItems: SellerOrderItem[] = o.items.filter((i) => i.isMine);
    const otherItemsCount = o.items.length - myItems.length;
    const badgeCls = STATUS_BADGE[o.status];
    const nextLabel = NEXT_LABEL[o.status];
    const isFinal = isFinalStatus(o.status);

    return (
      <article
        key={o.id}
        class="border border-slate-200 rounded-xl p-4 space-y-3"
      >
        <header class="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <router-link
                to={`/seller/order/${o.id}`}
                class="font-semibold text-slate-900 hover:text-brand-600 transition"
              >
                {o.id}
              </router-link>
              <span
                class={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full ${badgeCls}`}
              >
                {ORDER_STATUS_LABELS[o.status]}
              </span>
            </div>
            <div class="text-xs text-slate-500 mt-0.5">
              {date} · {o.contactName}
            </div>
          </div>
          <div class="text-right">
            <div class="text-sm text-slate-500">
              Из вашего:{" "}
              <span class="text-slate-900 font-semibold">
                {formatMoney(o.myItemsTotal)}
              </span>
            </div>
            <div class="text-xs text-slate-400">
              Итого по заказу: {formatMoney(o.total)}
            </div>
          </div>
        </header>

        <div class="space-y-2">
          {myItems.map((it) => (
            <div key={it.productId} class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-lg bg-slate-50 overflow-hidden flex-shrink-0">
                <img
                  src={it.image}
                  alt=""
                  class="w-full h-full object-contain p-1"
                />
              </div>
              <div class="flex-1 min-w-0">
                <router-link to={`/product/${it.productId}`} class="block">
                  <div class="text-sm text-slate-900 truncate hover:text-brand-600 transition">
                    {it.name}
                  </div>
                </router-link>
                <div class="text-xs text-slate-500">
                  {formatMoney(it.price)} × {it.quantity}
                </div>
              </div>
              <div class="text-sm font-medium text-slate-900">
                {formatMoney(multiplyMoney(it.price, it.quantity))}
              </div>
            </div>
          ))}
          {otherItemsCount > 0 ? (
            <div class="text-xs text-slate-400 pl-13">
              + {otherItemsCount} {otherItemsCount === 1 ? "товар" : "товаров"}{" "}
              от других продавцов
            </div>
          ) : null}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600 pt-3 border-t border-slate-100">
          <div>
            <div class="text-slate-400 uppercase tracking-wide font-medium mb-1">
              Доставка
            </div>
            <div class="text-slate-700">
              {o.deliveryMethod === "courier" ? "🚚 Курьером" : "📍 Самовывоз"}
            </div>
            {o.deliveryAddress ? (
              <div class="text-slate-500 mt-0.5 text-xs">
                {o.deliveryAddress}
              </div>
            ) : null}
          </div>
          <div>
            <div class="text-slate-400 uppercase tracking-wide font-medium mb-1">
              Контакты
            </div>
            <div class="text-slate-700">{o.contactPhone}</div>
            <div class="text-slate-500 text-xs">{o.contactEmail}</div>
          </div>
          <div>
            <div class="text-slate-400 uppercase tracking-wide font-medium mb-1">
              Оплата
            </div>
            <div class="text-slate-700">
              {o.paymentMethod === "card" ? "Карта" : "Наличные"}
            </div>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-2 items-center">
          <router-link
            to={`/seller/order/${o.id}`}
            class="px-4 py-2 border border-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition"
          >
            Открыть заказ
          </router-link>
          {!isFinal ? (
            <>
              {nextLabel ? (
                <button
                  onClick={this.#onAdvance(o.id)}
                  class="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition"
                >
                  {nextLabel} →
                </button>
              ) : null}
              {canCancel(o.status) ? (
                <button
                  onClick={this.#onCancel(o.id)}
                  class="px-4 py-2 border border-rose-200 text-rose-700 rounded-lg text-sm font-medium hover:bg-rose-50 transition"
                >
                  Отменить
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </article>
    );
  }
}
