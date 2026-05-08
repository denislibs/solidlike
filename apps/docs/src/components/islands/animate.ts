import { Component, FlintElement, html, ref } from '@flint/core';
import { animate } from '@flint/animations';

@Component({ selector: 'demo-animate', shadow: 'none' })
export class DemoAnimate extends FlintElement {
  boxRef = ref<HTMLElement>();

  #pulse = () => {
    const el = this.boxRef.current;
    if (!el) return;
    animate(el, { transform: ['scale(1)', 'scale(1.15)', 'scale(1)'] }, 350);
  };

  #shake = () => {
    const el = this.boxRef.current;
    if (!el) return;
    animate(el, {
      transform: ['translateX(0)', 'translateX(-8px)', 'translateX(8px)', 'translateX(0)'],
    }, 300);
  };

  render() {
    return html`
      <div class="flex flex-col items-center gap-3">
        <div
          ref=${this.boxRef}
          class="w-24 h-24 rounded bg-orange-500 flex items-center justify-center text-white font-bold text-2xl"
        >FL</div>
        <div class="flex gap-2">
          <button class="px-3 py-1 rounded bg-slate-700 text-white text-sm" @click=${this.#pulse}>pulse</button>
          <button class="px-3 py-1 rounded bg-slate-700 text-white text-sm" @click=${this.#shake}>shake</button>
        </div>
      </div>
    `;
  }
}
