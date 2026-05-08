import { Component, FlintElement, html } from '@flint/core';
import { array, control } from '@flint/forms';

@Component({ selector: 'demo-form-array', shadow: 'none' })
export class DemoFormArray extends FlintElement {
  tags = array<string>(
    () => control('', undefined, {
      validators: [(v: string) => v.trim() === '' ? 'Cannot be empty' : null],
    }),
    ['flint', 'web-components'],
  );

  render() {
    return html`
      <div class="space-y-3">
        <div class="text-sm text-slate-400">
          ${() => `${this.tags.length.value} tag(s)`}
        </div>

        <ul class="space-y-2">
          ${() => this.tags.controls.value.map((c, i) => html`
            <li key=${i} class="flex gap-2 items-start">
              <input
                class="flex-1 px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
                .value=${c.value.value}
                @input=${(e: Event) => c.setValue((e.target as HTMLInputElement).value)}
                @blur=${() => c.markTouched()}
              />
              <button
                class="px-2 py-1 text-rose-400 hover:text-rose-300"
                @click=${() => this.tags.removeAt(i)}
              >✕</button>
              ${() => c.touched.value && c.error.value
                ? html`<span class="text-rose-400 text-xs self-center">${c.error.value}</span>`
                : null}
            </li>
          `)}
        </ul>

        <div class="flex gap-2">
          <button
            class="px-3 py-1 rounded bg-orange-500 text-white text-sm"
            @click=${() => this.tags.push('')}
          >+ Add</button>
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm"
            @click=${() => this.tags.reset()}
          >reset</button>
        </div>

        <pre class="p-2 rounded bg-slate-900 text-orange-300 text-xs overflow-x-auto">${
          () => JSON.stringify(this.tags.value.value, null, 2)
        }</pre>
      </div>
    `;
  }
}
