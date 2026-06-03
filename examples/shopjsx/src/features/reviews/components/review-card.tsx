import { Component, FlintElement, input } from '@flint/element';
import type { Review } from '~/features/reviews/domain.js';

@Component({ selector: 'review-card', shadow: 'none' })
export class ReviewCard extends FlintElement {
  review = input<Review | null>(null, { type: Object });

  render() {
    return (
      <>{() => {
        const r = this.review.value;
        if (!r) return null;
        const date = new Date(r.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
        const initials = r.author.split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();
        return (
          <article class="p-4 rounded-xl bg-slate-50">
            <header class="flex items-center gap-3 mb-2">
              <div class="w-10 h-10 rounded-full bg-gradient-to-br from-brand-400 to-violet-500 text-white flex items-center justify-center font-semibold text-sm flex-shrink-0">
                {initials}
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2">
                  <div class="font-medium text-slate-900 text-sm truncate">{r.author}</div>
                  {r.verified ? (
                    <span class="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded font-medium">
                      ✓ Проверен
                    </span>
                  ) : null}
                </div>
                <div class="text-xs text-slate-500">{date}</div>
              </div>
              <div class="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map(n => {
                  const cls = n <= r.rating ? 'w-4 h-4 text-amber-500' : 'w-4 h-4 text-slate-300';
                  return (
                    <svg key={n} class={cls} viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>
                    </svg>
                  );
                })}
              </div>
            </header>
            <p class="text-sm text-slate-700 leading-relaxed mb-2">{r.text}</p>
            {r.pros || r.cons ? (
              <dl class="space-y-1 text-xs">
                {r.pros ? (
                  <div class="flex gap-2">
                    <dt class="text-emerald-700 font-medium flex-shrink-0">+ Достоинства:</dt>
                    <dd class="text-slate-700">{r.pros}</dd>
                  </div>
                ) : null}
                {r.cons ? (
                  <div class="flex gap-2">
                    <dt class="text-rose-700 font-medium flex-shrink-0">− Недостатки:</dt>
                    <dd class="text-slate-700">{r.cons}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
          </article>
        );
      }}</>
    );
  }
}
