import { Component, FlintElement, input, output } from '@flint/element';
import type { PickupPoint } from '~/features/pickup-points/domain.js';
import { PICKUP_TYPE_LABELS, PICKUP_TYPE_BADGE } from '~/features/pickup-points/domain.js';

@Component({ selector: 'pickup-point-card', shadow: 'none' })
export class PickupPointCard extends FlintElement {
  point = input<PickupPoint | null>(null, { type: Object });
  selected = input<boolean>(false);

  selectPoint = output<string>();

  #onClick = () => {
    const p = this.point.value;
    if (p) this.selectPoint.emit(p.id);
  };

  render() {
    return (
      <>{() => {
        const p = this.point.value;
        if (!p) return null;
        const isSel = this.selected.value;
        const klass = isSel
          ? 'w-full text-left p-4 rounded-xl border-2 border-brand-600 bg-brand-50 shadow-sm transition'
          : 'w-full text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition';
        const badgeKlass = `inline-flex items-center px-2 py-0.5 text-xs font-medium rounded ${PICKUP_TYPE_BADGE[p.type]}`;

        return (
          <button onClick={this.#onClick} class={klass} type="button">
            <div class="flex items-start justify-between gap-3 mb-2">
              <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 mb-1">
                  <span class={badgeKlass}>{PICKUP_TYPE_LABELS[p.type]}</span>
                  <span class="inline-flex items-center gap-1 text-xs text-slate-500">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" class="text-amber-500">
                      <path d="M12 2 14.6 8.5 21.5 9 16.2 13.5 18 20.5 12 17 6 20.5 7.8 13.5 2.5 9 9.4 8.5z"/>
                    </svg>
                    {p.rating.toFixed(1)}
                  </span>
                </div>
                <h3 class="font-medium text-slate-900 truncate">{p.name}</h3>
              </div>
              {isSel ? (
                <span class="flex-shrink-0 w-6 h-6 rounded-full bg-brand-600 text-white flex items-center justify-center text-sm">✓</span>
              ) : null}
            </div>

            <div class="text-sm text-slate-700 mb-1">{p.address}</div>
            {p.metro ? (
              <div class="text-xs text-slate-500 mb-1 flex items-center gap-1">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" class="text-rose-500">
                  <circle cx="12" cy="12" r="10"/>
                </svg>
                м. {p.metro}{p.landmark ? ` · ${p.landmark}` : ''}
              </div>
            ) : p.landmark ? (
              <div class="text-xs text-slate-500 mb-1">{p.landmark}</div>
            ) : null}
            <div class="text-xs text-slate-500">{p.workingHours}</div>
          </button>
        );
      }}</>
    );
  }
}
