import { Component, FlintElement, html } from '@flint/core';
import { history } from '@flint/store';

@Component({ selector: 'demo-history', shadow: 'none' })
export class DemoHistory extends FlintElement {
  text = history('', { limit: 50 });

  render() {
    return html`
      <div class="space-y-2">
        <input
          class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700 font-mono"
          placeholder="Type something — every keystroke is a history step"
          .value=${this.text.value}
          @input=${(e: Event) => this.text.set((e.target as HTMLInputElement).value)}
        />
        <div class="flex gap-2">
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm disabled:bg-slate-800 disabled:text-slate-500"
            ?disabled=${() => !this.text.canUndo.value}
            @click=${() => this.text.undo()}
          >↶ Undo</button>
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm disabled:bg-slate-800 disabled:text-slate-500"
            ?disabled=${() => !this.text.canRedo.value}
            @click=${() => this.text.redo()}
          >↷ Redo</button>
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm"
            @click=${() => this.text.reset('')}
          >reset</button>
        </div>
        <div class="text-xs text-slate-500">
          canUndo: <span class="text-orange-300">${() => String(this.text.canUndo.value)}</span> ·
          canRedo: <span class="text-orange-300">${() => String(this.text.canRedo.value)}</span>
        </div>
      </div>
    `;
  }
}
