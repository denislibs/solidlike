import { Component, FlintElement, html, signal, derived, effect } from '@flint/core';
import type { Signal } from '@flint/core';

interface Countdown {
  remaining: Signal<number>;
  running: Signal<boolean>;
  start(seconds: number): void;
  pause(): void;
  resume(): void;
  reset(): void;
}

function countdown(): Countdown {
  const remaining = signal(0);
  const running = signal(false);

  effect(() => {
    if (!running.value) return;
    const id = setInterval(() => {
      const r = remaining.value;
      if (r <= 0) { running.value = false; return; }
      remaining.value = r - 1;
    }, 1000);
    return () => clearInterval(id);
  });

  return {
    remaining,
    running,
    start(seconds) { remaining.value = seconds; running.value = true; },
    pause()   { running.value = false; },
    resume()  { if (remaining.value > 0) running.value = true; },
    reset()   { running.value = false; remaining.value = 0; },
  };
}

@Component({ selector: 'demo-countdown', shadow: 'none' })
export class DemoCountdown extends FlintElement {
  timer = countdown();

  display = derived(() => {
    const total = this.timer.remaining.value;
    const m = Math.floor(total / 60).toString().padStart(2, '0');
    const s = (total % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  });

  render() {
    return html`
      <div class="space-y-3">
        <div class="text-5xl font-mono font-bold text-center text-orange-300 tabular-nums">
          ${this.display}
        </div>
        <div class="flex gap-2 justify-center">
          <button
            class="px-3 py-1 rounded bg-orange-500 text-white text-sm"
            @click=${() => this.timer.start(10)}
          >Start 10s</button>
          <button
            class="px-3 py-1 rounded bg-orange-500 text-white text-sm"
            @click=${() => this.timer.start(60)}
          >Start 1m</button>
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm"
            @click=${() => this.timer.running.value ? this.timer.pause() : this.timer.resume()}
          >${() => this.timer.running.value ? 'Pause' : 'Resume'}</button>
          <button
            class="px-3 py-1 rounded bg-slate-700 text-white text-sm"
            @click=${() => this.timer.reset()}
          >Reset</button>
        </div>
        <div class="text-xs text-slate-500 text-center">
          running: ${() => String(this.timer.running.value)}
        </div>
      </div>
    `;
  }
}
