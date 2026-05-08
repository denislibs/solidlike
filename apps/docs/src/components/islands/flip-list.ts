import { Component, FlintElement, html, signal } from '@flint/core';
import { flipList } from '@flint/animations';

interface Item { id: number; label: string; color: string; }

const COLORS = ['#ff7a45', '#52c41a', '#1890ff', '#722ed1', '#eb2f96', '#13c2c2'];

@Component({ selector: 'demo-flip-list', shadow: 'none' })
export class DemoFlipList extends FlintElement {
  items = signal<Item[]>(
    Array.from({ length: 6 }, (_, i) => ({
      id: i + 1,
      label: `Item ${i + 1}`,
      color: COLORS[i % COLORS.length]!,
    })),
  );

  #dispose: (() => void) | null = null;
  #gridRef = (el: Element | null) => {
    if (this.#dispose) { this.#dispose(); this.#dispose = null; }
    if (el) this.#dispose = flipList(el, this.items, (i) => String(i.id), { duration: 350 });
  };

  #shuffle = () => {
    const next = [...this.items.value];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j]!, next[i]!];
    }
    this.items.value = next;
  };

  #sort = () => {
    this.items.value = [...this.items.value].sort((a, b) => a.label.localeCompare(b.label));
  };

  render() {
    return html`
      <div class="space-y-3">
        <div class="flex gap-2">
          <button class="px-3 py-1 rounded bg-orange-500 text-white text-sm" @click=${this.#shuffle}>Shuffle</button>
          <button class="px-3 py-1 rounded bg-slate-700 text-white text-sm" @click=${this.#sort}>Sort A→Z</button>
        </div>
        <div ref=${this.#gridRef} class="grid grid-cols-3 sm:grid-cols-6 gap-2">
          ${() => this.items.value.map(it => html`
            <div
              key=${it.id}
              class="rounded p-3 text-white text-center text-sm font-medium"
              style=${`background:${it.color}`}
            >${it.label}</div>
          `)}
        </div>
      </div>
    `;
  }
}
