import { Component, FlintElement, html, signal, ref } from '@flint/core';
import type { OnMount, OnUnmount } from '@flint/core';

@Component({ selector: 'demo-mouse-tracker', shadow: 'none' })
export class DemoMouseTracker extends FlintElement implements OnMount, OnUnmount {
  x = signal(0);
  y = signal(0);
  inside = signal(false);
  boxRef = ref<HTMLElement>();

  #onMove = (e: MouseEvent) => {
    const el = this.boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    this.x.value = Math.round(e.clientX - rect.left);
    this.y.value = Math.round(e.clientY - rect.top);
  };
  #onEnter = () => { this.inside.value = true;  };
  #onLeave = () => { this.inside.value = false; };

  onMount(): void {
    const el = this.boxRef.current;
    if (!el) return;
    el.addEventListener('mousemove',  this.#onMove);
    el.addEventListener('mouseenter', this.#onEnter);
    el.addEventListener('mouseleave', this.#onLeave);
  }

  onUnmount(): void {
    const el = this.boxRef.current;
    if (!el) return;
    el.removeEventListener('mousemove',  this.#onMove);
    el.removeEventListener('mouseenter', this.#onEnter);
    el.removeEventListener('mouseleave', this.#onLeave);
  }

  render() {
    return html`
      <div
        ref=${this.boxRef}
        class="relative h-40 rounded border-2 border-dashed border-slate-700 cursor-crosshair overflow-hidden"
      >
        <div
          class="absolute w-4 h-4 rounded-full bg-orange-500 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style=${() => `left:${this.x}px;top:${this.y}px;opacity:${this.inside.value ? 1 : 0}`}
        ></div>
        <div class="absolute top-2 left-2 text-xs font-mono text-slate-400">
          x: <span class="text-orange-300">${this.x}</span> ·
          y: <span class="text-orange-300">${this.y}</span> ·
          inside: <span class="text-orange-300">${() => String(this.inside.value)}</span>
        </div>
      </div>
    `;
  }
}
