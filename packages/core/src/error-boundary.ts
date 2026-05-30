/**
 * `<error-boundary>` — composable render-error containment.
 *
 * When a descendant Flint component's `render()` throws, it dispatches a
 * cancelable `flint:error` event that bubbles. An `<error-boundary>`
 * listens for that event, calls `preventDefault()` to claim the error,
 * and re-renders showing its `fallback` instead of the protected content.
 * The failing subtree is replaced with an empty placeholder locally — the
 * boundary's re-render then swaps it out entirely.
 *
 * Usage (JSX):
 * ```tsx
 * <error-boundary
 *   fallback={(err, retry) => (
 *     <div class="error">
 *       Oops: {err.message}
 *       <button onClick={retry}>Try again</button>
 *     </div>
 *   )}
 *   content={() => <risky-child />}
 * />
 * ```
 *
 * Usage (template):
 * ```ts
 * html`
 *   <error-boundary
 *     .fallback=${(err, retry) => html`<div>Oops: ${err.message}</div>`}
 *     .content=${() => html`<risky-child></risky-child>`}
 *   ></error-boundary>
 * `
 * ```
 *
 * Design notes:
 * - Content is passed as a thunk (`() => Renderable`) rather than as
 *   element children. With `shadow: 'none'` Flint replaces light-DOM
 *   children on mount, so we couldn't recover them; the thunk gives
 *   the boundary explicit control over when content is built.
 * - The `flint:error` listener is installed in the constructor so
 *   ancestor boundaries see errors from descendants that connect
 *   *during* the boundary's own render — i.e. children mounted as part
 *   of `content()` immediately throw on connect.
 * - Synchronous throws *inside* `content()` (not from a connected
 *   component but from the thunk itself) are also caught: the conditional
 *   render wraps `content()` in try/catch.
 */

import { Component } from './decorator.js';
import { Component as ComponentBase } from './component.js';
import { html } from './template.js';
import { signal } from './signal.js';
import { input } from './input.js';
import type { TemplateResult } from './types.js';
import type { JSXNode } from './jsx-types.js';

type Renderable = TemplateResult | JSXNode | null | undefined | false;
type ContentFn = () => Renderable;
type FallbackFn = (error: unknown, retry: () => void) => Renderable;

@Component({ selector: 'error-boundary', shadow: 'none' })
export class ErrorBoundary extends ComponentBase {
  /** Called with the caught error and a `retry()` to clear it. */
  fallback = input.required<FallbackFn>();
  /** Called to produce the protected content. Re-invoked on retry. */
  content = input.required<ContentFn>();

  #error = signal<unknown | null>(null);

  #retry = (): void => {
    this.#error.value = null;
  };

  constructor() {
    super();
    // Install the listener in the constructor — before any descendants are
    // created via `content()`. Descendants throwing during their own
    // `connectedCallback` will already see us as a listener.
    this.addEventListener('flint:error', this.#onError as EventListener);
  }

  #onError = (e: Event): void => {
    const ce = e as CustomEvent<{ error: unknown; source: Element }>;
    // Don't catch our own errors — that would be a loop.
    if (ce.detail.source === this) return;
    e.preventDefault();   // signal to the source: "I'll handle this"
    e.stopPropagation();  // outer boundaries don't see this
    // Defer the signal write to the next microtask so the failing
    // component's mount frame can finish first. Reading the signal inside
    // our reactive thunk then triggers a swap to the fallback.
    queueMicrotask(() => {
      this.#error.value = ce.detail.error;
    });
  };

  override render(): TemplateResult {
    return html`${() => {
      const err = this.#error.value;
      if (err !== null) {
        return this.fallback.value(err, this.#retry);
      }
      // Catch synchronous throws from the content thunk itself.
      try {
        return this.content.value();
      } catch (e) {
        queueMicrotask(() => { this.#error.value = e; });
        return null;
      }
    }}`;
  }
}
