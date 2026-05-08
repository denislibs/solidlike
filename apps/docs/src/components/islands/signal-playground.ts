import { Component, FlintElement, html, signal, derived } from '@flint/core';

@Component({ selector: 'demo-signal-playground', shadow: 'none' })
export class DemoSignalPlayground extends FlintElement {
  first = signal('Ada');
  last = signal('Lovelace');
  full = derived(() => `${this.first.value} ${this.last.value}`);

  render() {
    return html`
      <div class="space-y-2">
        <label class="block">
          <span class="text-sm text-slate-400">First name</span>
          <input
            class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
            .value=${this.first}
            @input=${(e: Event) => { this.first.value = (e.target as HTMLInputElement).value; }}
          />
        </label>
        <label class="block">
          <span class="text-sm text-slate-400">Last name</span>
          <input
            class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
            .value=${this.last}
            @input=${(e: Event) => { this.last.value = (e.target as HTMLInputElement).value; }}
          />
        </label>
        <div class="mt-3 p-2 rounded bg-slate-900 font-mono text-orange-300">
          derived: ${this.full}
        </div>
      </div>
    `;
  }
}
