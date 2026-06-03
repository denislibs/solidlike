import { Component, FlintElement, input } from '@flint/element';
import type { OnMount } from '@flint/element';
import { html, effect } from '@flint/core';
import { animate } from './animate.js';

/**
 * `<flint-transition>` — animate the host's appearance/disappearance.
 *
 * Pass `.show=${boolean}`, `.enter=${keyframes}`, `.leave=${keyframes}` and
 * (optionally) `.duration` / `.easing`. Children always remain in the slot;
 * the host's `display` is toggled around the leave animation so content stays
 * mounted long enough for the transition to play out.
 *
 * @example
 * ```ts
 * <flint-transition .show=${visible}
 *   .enter=${{ opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0)'] }}
 *   .leave=${{ opacity: [1, 0] }}>
 *   <div class="toast">Saved!</div>
 * </flint-transition>
 * ```
 */
@Component({ selector: 'flint-transition' })
export class FlintTransition extends FlintElement implements OnMount {
  show     = input<boolean>(true, { type: Boolean });
  enter    = input<Keyframe[] | PropertyIndexedKeyframes | null>(null, { type: Object });
  leave    = input<Keyframe[] | PropertyIndexedKeyframes | null>(null, { type: Object });
  duration = input<number>(200, { type: Number });
  easing   = input<string>('ease-out');

  #current: Animation | null = null;

  onMount(): void {
    const host = this as unknown as HTMLElement;
    if (!this.show.peek()) host.style.display = 'none';
    let first = true;
    effect(() => {
      const should = this.show.value;
      if (first) { first = false; return; } // skip initial run — no animation on mount
      this.#transitionTo(should);
    });
  }

  #transitionTo(should: boolean): void {
    const host = this as unknown as HTMLElement;
    if (this.#current) { this.#current.cancel(); this.#current = null; }

    const opts = { duration: this.duration.peek(), easing: this.easing.peek() };

    if (should) {
      host.style.removeProperty('display');
      const kf = this.enter.peek();
      if (!kf) return;
      this.#current = animate(host, kf, opts);
      this.#current.finished.then(() => { this.#current = null; }).catch(() => {});
    } else {
      const kf = this.leave.peek();
      if (!kf) {
        host.style.display = 'none';
        return;
      }
      const a = animate(host, kf, opts);
      this.#current = a;
      a.finished.then(() => {
        // Only hide if no newer animation has taken over.
        if (this.#current === a) {
          host.style.display = 'none';
          this.#current = null;
        }
      }).catch(() => {});
    }
  }

  render() {
    return html`<slot></slot>`;
  }
}
