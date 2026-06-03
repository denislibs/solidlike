import { Component, FlintElement, input } from '@flint/element';
import type { Order, OrderStatus } from "~/features/orders/domain.js";
import {
  ORDER_STATUS_FLOW,
  ORDER_STATUS_LABELS,
  buildStatusHistory,
} from "~/features/orders/domain.js";

const STATUS_DESCRIPTIONS: Record<OrderStatus, string> = {
  pending: "Ожидаем оплату",
  paid: "Оплата прошла, продавец увидел заказ",
  assembling: "Продавец собирает заказ на складе",
  packed: "Заказ упакован и готов к отправке",
  shipped: "Заказ передан в службу доставки",
  delivered: "Заказ доставлен получателю",
  cancelled: "Заказ был отменён",
};

@Component({ selector: "order-timeline", shadow: "none" })
export class OrderTimeline extends FlintElement {
  order = input<Order | null>(null, { type: Object });

  render() {
    return (
      <>{() => {
        const o = this.order.value;
        if (!o) return null;

        const history = buildStatusHistory(o);
        const historyMap = new Map(history.map((e) => [e.status, e]));
        const isCancelled = o.status === "cancelled";

        return (
          <ol class="relative border-l-2 border-slate-200 ml-3 space-y-6">
            {ORDER_STATUS_FLOW.map((status) => {
              const entry = historyMap.get(status);
              const isCompleted = entry !== undefined;
              const isCurrent = !isCancelled && status === o.status;
              const isFuture = !isCompleted && !isCurrent;

              const dotCls = isCurrent
                ? "absolute -left-[2.4rem] top-1 w-4 h-4 rounded-full bg-brand-600 ring-4 ring-brand-100 animate-pulse"
                : isCompleted
                  ? "absolute -left-[2.4rem] top-1 w-4 h-4 rounded-full bg-emerald-500"
                  : "absolute -left-[2.4rem] top-1 w-4 h-4 rounded-full bg-slate-300";

              const titleCls = isFuture
                ? "text-slate-400"
                : "text-slate-900 font-medium";
              const descCls = isFuture
                ? "text-sm text-slate-400"
                : "text-sm text-slate-600";
              const dateStr = entry
                ? new Date(entry.at).toLocaleString("ru-RU", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "";

              return (
                <li class="ml-8 relative">
                  <span class={dotCls}></span>
                  <div class={titleCls}>{ORDER_STATUS_LABELS[status]}</div>
                  <div class={descCls}>{STATUS_DESCRIPTIONS[status]}</div>
                  {dateStr
                    ? <div class="text-xs text-slate-500 mt-1">
                        {dateStr}
                      </div>
                    : null}
                  {entry?.note
                    ? <div class="text-xs text-slate-500 italic mt-1">
                        {entry.note}
                      </div>
                    : null}
                </li>
              );
            })}
            {isCancelled
              ? (() => {
                  const cancelEntry = history.find(
                    (e) => e.status === "cancelled",
                  );
                  const dateStr = cancelEntry
                    ? new Date(cancelEntry.at).toLocaleString("ru-RU", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "";
                  return (
                    <li class="ml-8 relative">
                      <span
                        class="absolute -left-[2.4rem] top-1 w-4 h-4 rounded-full bg-rose-500 ring-4 ring-rose-100"
                      ></span>
                      <div class="text-rose-700 font-medium">
                        {ORDER_STATUS_LABELS.cancelled}
                      </div>
                      <div class="text-sm text-rose-600">
                        {STATUS_DESCRIPTIONS.cancelled}
                      </div>
                      {dateStr
                        ? <div class="text-xs text-rose-500 mt-1">
                            {dateStr}
                          </div>
                        : null}
                    </li>
                  );
                })()
              : null}
          </ol>
        );
      }}</>
    );
  }
}
