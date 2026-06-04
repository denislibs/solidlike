import { Component, FlintElement, input } from '@flint/element';
import type { Store } from '~/features/stores/domain.js';
import { formatCount } from '~/features/stores/domain.js';

import { RouterLink } from '@flint/router';
@Component({ selector: 'store-card', shadow: 'none',
  imports: [RouterLink],
})
export class StoreCard extends FlintElement {
  store = input<Store | null>(null, { type: Object });

  render() {
    return (
      <>{() => {
        const s = this.store.value;
        if (!s) return null;
        return (
          <router-link to={`/store/${s.slug}`}
            class="group flex items-center gap-3 p-3 rounded-xl bg-white shadow-sm hover:shadow-md transition border border-transparent hover:border-brand-200">
            <img src={s.logo} alt={s.name} class="w-12 h-12 rounded-lg object-cover bg-slate-100 flex-shrink-0" />
            <div class="flex-1 min-w-0">
              <div class="font-medium text-slate-900 truncate group-hover:text-brand-600">{s.name}</div>
              <div class="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span class="flex items-center gap-0.5 text-amber-500">
                  <svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                  <span class="font-semibold text-slate-700">{s.rating.toFixed(1)}</span>
                </span>
                <span class="text-slate-300">·</span>
                <span>{formatCount(s.orderCount)} заказов</span>
                {s.favoriteCount > 0 ? (
                  <>
                    <span class="text-slate-300">·</span>
                    <span class="flex items-center gap-0.5 text-rose-500">
                      <svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                      {formatCount(s.favoriteCount)}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
            <svg class="w-4 h-4 text-slate-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </router-link>
        );
      }}</>
    );
  }
}
