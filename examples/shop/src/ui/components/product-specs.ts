import { html } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';

@Component({ selector: 'product-specs', shadow: 'none' })
export class ProductSpecs extends FlintElement {
  specs = input<Record<string, string>>({}, { type: Object });

  render() {
    return html`${() => {
      const entries = Object.entries(this.specs.value);
      if (entries.length === 0) return null;
      return html`
        <dl class="grid grid-cols-1 md:grid-cols-2 gap-x-8">
          ${entries.map(([k, v]) => html`
            <div key=${k} class="flex items-baseline justify-between gap-3 py-2 border-b border-slate-100">
              <dt class="text-sm text-slate-500">${k}</dt>
              <dd class="text-sm text-slate-900 font-medium text-right">${v}</dd>
            </div>
          `)}
        </dl>
      `;
    }}`;
  }
}
