import { Component, FlintElement, html, signal } from '@flint/core';
import type { Signal } from '@flint/core';

interface Toggle {
  value: Signal<boolean>;
  toggle(): void;
  on(): void;
  off(): void;
}

function toggle(initial = false): Toggle {
  const v = signal(initial);
  return {
    value: v,
    toggle() { v.value = !v.value; },
    on()     { v.value = true;  },
    off()    { v.value = false; },
  };
}

@Component({ selector: 'demo-toggle', shadow: 'none' })
export class DemoToggle extends FlintElement {
  modal = toggle(false);
  dark  = toggle(true);

  render() {
    return html`
      <div class="space-y-3">
        <div class="flex items-center gap-3">
          <button
            class=${() => this.modal.value.value
              ? 'px-3 py-1 rounded bg-emerald-500 text-white text-sm'
              : 'px-3 py-1 rounded bg-slate-700 text-white text-sm'}
            @click=${() => this.modal.toggle()}
          >modal: ${() => this.modal.value.value ? 'open' : 'closed'}</button>
          <button class="px-3 py-1 rounded bg-slate-800 text-slate-300 text-xs" @click=${() => this.modal.on()}>on()</button>
          <button class="px-3 py-1 rounded bg-slate-800 text-slate-300 text-xs" @click=${() => this.modal.off()}>off()</button>
        </div>
        <div class="flex items-center gap-3">
          <button
            class=${() => this.dark.value.value
              ? 'px-3 py-1 rounded bg-slate-900 text-slate-100 text-sm border border-slate-700'
              : 'px-3 py-1 rounded bg-slate-100 text-slate-900 text-sm'}
            @click=${() => this.dark.toggle()}
          >theme: ${() => this.dark.value.value ? 'dark' : 'light'}</button>
        </div>
        <div class="text-xs text-slate-500">
          Each toggle exposes <code>value</code>, <code>toggle()</code>, <code>on()</code>, <code>off()</code>.
        </div>
      </div>
    `;
  }
}
