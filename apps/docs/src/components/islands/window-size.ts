import { Component, FlintElement, html, signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

function windowSize(): { width: Signal<number>; height: Signal<number> } {
  const width  = signal(typeof window === 'undefined' ? 0 : window.innerWidth);
  const height = signal(typeof window === 'undefined' ? 0 : window.innerHeight);
  effect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      width.value  = window.innerWidth;
      height.value = window.innerHeight;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });
  return { width, height };
}

function mediaQuery(query: string): Signal<boolean> {
  if (typeof window === 'undefined') return signal(false);
  const mql = window.matchMedia(query);
  const out = signal(mql.matches);
  effect(() => {
    const onChange = (e: MediaQueryListEvent) => { out.value = e.matches; };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  });
  return out;
}

@Component({ selector: 'demo-window-size', shadow: 'none' })
export class DemoWindowSize extends FlintElement {
  size = windowSize();
  isMobile = mediaQuery('(max-width: 640px)');
  prefersDark = mediaQuery('(prefers-color-scheme: dark)');

  render() {
    return html`
      <div class="space-y-2 text-sm">
        <div class="flex justify-between p-2 rounded bg-slate-900">
          <span class="text-slate-400">window.innerWidth</span>
          <span class="text-orange-300 font-mono">${this.size.width}px</span>
        </div>
        <div class="flex justify-between p-2 rounded bg-slate-900">
          <span class="text-slate-400">window.innerHeight</span>
          <span class="text-orange-300 font-mono">${this.size.height}px</span>
        </div>
        <div class="flex justify-between p-2 rounded bg-slate-900">
          <span class="text-slate-400">(max-width: 640px)</span>
          <span class=${() => this.isMobile.value ? 'text-emerald-400' : 'text-slate-500'}>
            ${() => String(this.isMobile.value)}
          </span>
        </div>
        <div class="flex justify-between p-2 rounded bg-slate-900">
          <span class="text-slate-400">(prefers-color-scheme: dark)</span>
          <span class=${() => this.prefersDark.value ? 'text-emerald-400' : 'text-slate-500'}>
            ${() => String(this.prefersDark.value)}
          </span>
        </div>
        <div class="text-xs text-slate-500">Resize the window — values update live.</div>
      </div>
    `;
  }
}
