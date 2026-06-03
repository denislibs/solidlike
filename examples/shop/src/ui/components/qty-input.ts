import { html } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';

@Component({ selector: 'qty-input', shadow: 'none' })
export class QtyInput extends FlintElement {
  value = input<number>(1);
  min = input<number>(1);
  max = input<number>(99);

  changed = output<number>();

  #dec = () => {
    const next = Math.max(this.min.value, this.value.value - 1);
    if (next !== this.value.value) this.changed.emit(next);
  };
  #inc = () => {
    const next = Math.min(this.max.value, this.value.value + 1);
    if (next !== this.value.value) this.changed.emit(next);
  };

  render() {
    return html`
      <div class="inline-flex items-center border border-slate-300 rounded-lg overflow-hidden">
        <button
          @click=${this.#dec}
          class="w-8 h-8 flex items-center justify-center hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
          aria-label="Уменьшить"
        >−</button>
        <span class="w-8 text-center font-medium tabular-nums">${this.value}</span>
        <button
          @click=${this.#inc}
          class="w-8 h-8 flex items-center justify-center hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
          aria-label="Увеличить"
        >+</button>
      </div>
    `;
  }
}
