import { Component, FlintElement, input } from '@flint/element';
import type { Store } from '~/features/stores/domain.js';

import { RouterLink } from '@flint/router';
@Component({ selector: 'store-mini', shadow: 'none',
  imports: [RouterLink],
})
export class StoreMini extends FlintElement {
  store = input<Store | null>(null, { type: Object });

  render() {
    return (
      <>{() => {
        const s = this.store.value;
        if (!s) return null;
        return (
          <router-link to={`/store/${s.slug}`} class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-brand-300 hover:bg-slate-50 transition">
            <img src={s.logo} alt={s.name} class="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
            <div class="flex-1 min-w-0">
              <div class="text-sm font-medium text-slate-900 truncate">{s.name}</div>
              <div class="flex items-center gap-2 text-xs text-slate-500">
                <span class="flex items-center gap-0.5 text-amber-500">
                  <svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                  <span class="font-medium text-slate-700">{s.rating.toFixed(1)}</span>
                </span>
                <span class="text-slate-400">·</span>
                <span>{s.reviewCount} отзывов</span>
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
