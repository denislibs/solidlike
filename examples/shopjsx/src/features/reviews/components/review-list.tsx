import { Component, FlintElement, input } from '@flint/element';
import type { Review } from '~/features/reviews/domain.js';
import { ReviewCard } from './review-card.js';
@Component({ selector: 'review-list', shadow: 'none', imports: [ReviewCard] })
export class ReviewList extends FlintElement {
  reviews = input<Review[]>([], { type: Array });

  render() {
    return (
      <>{() => {
        const list = this.reviews.value;
        if (list.length === 0) {
          return (
            <div class="text-sm text-slate-500 py-6 text-center">
              Пока нет отзывов. Будьте первым!
            </div>
          );
        }
        const avg = list.reduce((s, r) => s + r.rating, 0) / list.length;
        return (
          <div class="space-y-4">
            <div class="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div class="text-3xl font-bold text-slate-900">{avg.toFixed(1)}</div>
              <div>
                <div class="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map(n => {
                    const cls = n <= Math.round(avg) ? 'w-4 h-4 text-amber-500' : 'w-4 h-4 text-slate-300';
                    return (
                      <svg key={n} class={cls} viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>
                      </svg>
                    );
                  })}
                </div>
                <div class="text-xs text-slate-500 mt-1">На основе {list.length} отзывов</div>
              </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              {list.map(r => <review-card key={r.id} review={r}></review-card>)}
            </div>
          </div>
        );
      }}</>
    );
  }
}
