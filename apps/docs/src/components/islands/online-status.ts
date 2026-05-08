import { Component, FlintElement, html, signal } from '@flint/core';
import type { OnMount, OnUnmount } from '@flint/core';

function onlineStatus() {
  const out = signal(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const handlers = {
    online:  () => { out.value = true;  },
    offline: () => { out.value = false; },
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online',  handlers.online);
    window.addEventListener('offline', handlers.offline);
  }
  const dispose = () => {
    if (typeof window === 'undefined') return;
    window.removeEventListener('online',  handlers.online);
    window.removeEventListener('offline', handlers.offline);
  };
  return { signal: out, dispose };
}

@Component({ selector: 'demo-online-status', shadow: 'none' })
export class DemoOnlineStatus extends FlintElement implements OnMount, OnUnmount {
  #handle = onlineStatus();
  online = this.#handle.signal;

  onMount(): void {}
  onUnmount(): void { this.#handle.dispose(); }

  render() {
    return html`
      <div class="flex items-center gap-3">
        <span
          class=${() => this.online.value
            ? 'inline-block w-3 h-3 rounded-full bg-emerald-400'
            : 'inline-block w-3 h-3 rounded-full bg-rose-500'}
        ></span>
        <span class=${() => this.online.value ? 'text-emerald-300' : 'text-rose-300'}>
          ${() => this.online.value ? 'online' : 'offline'}
        </span>
        <span class="text-xs text-slate-500 ml-auto">
          (toggle DevTools → Network → Offline to test)
        </span>
      </div>
    `;
  }
}
