import { signal } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';

@Component({ selector: 'product-gallery', shadow: 'none' })
export class ProductGallery extends FlintElement {
  images = input<string[]>([], { type: Array });
  alt = input<string>('');

  #activeIndex = signal<number>(0);

  render() {
    return (
      <>{() => {
        const imgs = this.images.value;
        if (imgs.length === 0) return null;
        const active = this.#activeIndex.value;
        const safe = Math.min(active, imgs.length - 1);
        const src = imgs[safe];
        const alt = this.alt.value;

        return (
          <div class="flex flex-col-reverse md:flex-row gap-3">
            {imgs.length > 1 ? (
              <div class="flex md:flex-col gap-2 md:max-h-[420px] md:overflow-y-auto">
                {imgs.map((url, i) => {
                  const isActive = i === safe;
                  const cls = isActive
                    ? 'w-16 h-16 rounded-lg border-2 border-brand-600 bg-slate-50 overflow-hidden flex-shrink-0'
                    : 'w-16 h-16 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex-shrink-0 hover:border-slate-400 transition';
                  return (
                    <button key={i} onMouseenter={() => { this.#activeIndex.value = i; }} onClick={() => { this.#activeIndex.value = i; }}
                      class={cls} type="button">
                      <img src={url} alt={`${alt} — ${i + 1}`} class="w-full h-full object-contain p-1" />
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div class="flex-1 aspect-square rounded-xl bg-slate-50 overflow-hidden flex items-center justify-center">
              <img src={src} alt={alt} class="w-full h-full object-contain p-6" />
            </div>
          </div>
        );
      }}</>
    );
  }
}
