/**
 * `tween(source, options)` — an animated read-only signal that smoothly
 * interpolates between values of `source` over `duration` milliseconds.
 *
 * Reading `.value` from the returned signal gives the current interpolated
 * frame; over the duration after a source change, multiple intermediate
 * frames fire (one per `requestAnimationFrame` tick) so any reactive
 * binding re-renders smoothly to the new value.
 *
 * @example
 * ```ts
 * const score = signal(0);
 * const animated = tween(score, { duration: 400 });
 *
 * // In a template:
 * html`<div class="score">${animated}</div>`
 *
 * score.value = 100;   // animated.value pans 0 → 100 over 400ms
 * ```
 *
 * The first `source` value (initial) is emitted without animation. The
 * returned signal is **read-only**; writing throws.
 *
 * Limitations: numeric values only (the interpolator is `prev + (next - prev) * t`).
 * For objects/arrays, write a custom interpolator manually.
 */

import { signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

export interface TweenOptions {
  /** Duration in milliseconds. Default `250`. */
  duration?: number;
  /** Easing function: t in [0, 1] → eased t in [0, 1]. Defaults to a
   *  cubic-ease-out (`1 - (1-t)^3`). */
  easing?: (t: number) => number;
}

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export function tween(source: Signal<number>, options: TweenOptions = {}): Signal<number> {
  const duration = options.duration ?? 250;
  const easing = options.easing ?? easeOutCubic;

  const out = signal<number>(source.peek());
  let rafId: number | null = null;

  effect(() => {
    const target = source.value;
    const start = out.peek();
    if (target === start) return;
    const t0 = performance.now();
    const delta = target - start;
    const step = (now: number): void => {
      const elapsed = now - t0;
      const linearT = Math.min(1, elapsed / duration);
      const eased = easing(linearT);
      out.value = start + delta * eased;
      if (linearT < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        rafId = null;
      }
    };
    // Cancel any pending frame from a previous tween cycle (interrupted mid-flight).
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(step);
    // Cleanup: cancel the rAF when this effect is disposed or re-runs.
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  });

  return out;
}
