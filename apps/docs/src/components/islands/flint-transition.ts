import { Component, FlintElement, html, signal } from '@flint/core';
import { FlintTransition as _FlintTransition } from '@flint/animations';

// Side-effect: ensures <flint-transition> is registered when this island loads.
void _FlintTransition;

@Component({ selector: 'demo-flint-transition', shadow: 'none' })
export class DemoFlintTransition extends FlintElement {
  open = signal(false);

  render() {
    return html`
      <div class="space-y-3">
        <button
          class="px-3 py-1 rounded bg-orange-500 text-white text-sm"
          @click=${() => { this.open.value = !this.open.value; }}
        >${() => this.open.value ? 'Hide' : 'Show'}</button>

        <flint-transition
          .show=${this.open}
          .enter=${{ opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0)'] }}
          .leave=${{ opacity: [1, 0], transform: ['translateY(0)', 'translateY(-8px)'] }}
          .duration=${250}
        >
          <div class="p-4 rounded bg-orange-500/20 border border-orange-500/40 text-orange-200">
            ✨ I animate in and out using <code>&lt;flint-transition&gt;</code>.
          </div>
        </flint-transition>
      </div>
    `;
  }
}
