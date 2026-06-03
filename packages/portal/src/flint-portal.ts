import { Component, FlintElement, input } from '@flint/element';
import type { OnMount, OnUnmount } from '@flint/element';
import { html } from '@flint/core';

/**
 * `<flint-portal>` — declarative version of `portal()`.
 *
 * Captures the element's light-DOM children and moves them into a fresh
 * container appended to `target` (default `body`). The original parent
 * template's reactive parts continue to work because they hold direct
 * DOM-node references that aren't affected by being re-parented.
 *
 * Note: dynamic children added via the parent's reactive thunks land at their
 * marker comment, which moves with the rest. Children added externally later
 * are also moved via `MutationObserver`.
 *
 * @example
 * ```html
 * <flint-portal>
 *   <div class="modal">...</div>
 * </flint-portal>
 * ```
 *
 * For programmatic / conditional portals, prefer the imperative `portal()` helper.
 */
@Component({ selector: 'flint-portal', shadow: 'none' })
export class FlintPortal extends FlintElement implements OnMount, OnUnmount {
  /** CSS selector for the portal's host parent. Default: `'body'`. */
  to = input<string>('body');

  #targetContainer: HTMLElement | null = null;
  #observer: MutationObserver | null = null;

  override connectedCallback(): void {
    if (typeof document === 'undefined' || this.#targetContainer) {
      super.connectedCallback();
      return;
    }

    const sel = this.to.peek() || 'body';
    const targetParent = document.querySelector(sel) ?? document.body;
    const container = document.createElement('div');
    container.dataset.flintPortal = '';
    targetParent.appendChild(container);
    this.#targetContainer = container;

    // Move existing children (including reactive-part marker comments) NOW,
    // before super calls mount(this, html``) which would clear them.
    while (this.firstChild) container.appendChild(this.firstChild);

    // Defensive: catch anything appended later (e.g. external code mutating
    // the host directly). Reactive parts won't trigger this — their content
    // sits at the relocated marker — but DOM mutations from outside would.
    this.#observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (this.#targetContainer) this.#targetContainer.appendChild(node);
        }
      }
    });
    this.#observer.observe(this, { childList: true });

    super.connectedCallback();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#observer?.disconnect();
    this.#observer = null;
    this.#targetContainer?.remove();
    this.#targetContainer = null;
  }

  onMount(): void { /* no-op; logic in connectedCallback */ }
  onUnmount(): void { /* no-op; logic in disconnectedCallback */ }

  render() { return html``; }
}
