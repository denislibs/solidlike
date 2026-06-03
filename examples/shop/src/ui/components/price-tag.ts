import { html } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import { formatMoney } from '../../domain/money.js';

@Component({ selector: 'price-tag', shadow: 'none' })
export class PriceTag extends FlintElement {
  amount = input<number>(0);
  size = input<'sm' | 'md' | 'lg'>('md');

  render() {
    const klass = () => {
      const base = 'font-semibold text-slate-900';
      if (this.size.value === 'sm') return `${base} text-sm`;
      if (this.size.value === 'lg') return `${base} text-2xl`;
      return `${base} text-base`;
    };
    return html`<span class=${klass}>${() => formatMoney(this.amount.value)}</span>`;
  }
}
