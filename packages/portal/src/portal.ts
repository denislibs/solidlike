import { getCurrentInjector } from '@flint/core';
import type { TemplateResult } from '@flint/core';
import { FlintPortalHost } from './portal-host.js';

export interface PortalOptions {
  /**
   * CSS selector or Element to mount the portal under. Default: `document.body`.
   * If a string is given and `querySelector` returns null, falls back to `document.body`.
   */
  target?: string | Element;
}

export interface PortalHandle {
  /** Replace the rendered content. Pass `null` to render nothing. */
  update(content: TemplateResult | null): void;
  /** Remove the portal from the DOM and clean up. */
  dispose(): void;
}

/**
 * Mount a `TemplateResult` at a remote location in the DOM (default: `body`).
 *
 * Returns a handle so callers can update the content reactively or dispose it.
 * If called from within a Flint component, the portal also auto-disposes when
 * that component unmounts (via the active injector's cleanup).
 *
 * @example
 * ```ts
 * const portalRef = portal(html`<div class="modal">Hello</div>`);
 * portalRef.update(html`<div class="modal">Updated</div>`);
 * portalRef.dispose();
 * ```
 */
export function portal(
  content: TemplateResult | null,
  options: PortalOptions = {},
): PortalHandle {
  if (typeof document === 'undefined') {
    // SSR / no-DOM: hand back a no-op handle.
    return { update() {}, dispose() {} };
  }

  const targetParent =
    typeof options.target === 'string'
      ? document.querySelector(options.target) ?? document.body
      : options.target ?? document.body;

  // Ensure the host element is registered. Importing the class is enough —
  // the @Component decorator schedules customElements.define in a microtask.
  void FlintPortalHost;

  const host = document.createElement('flint-portal-host') as FlintPortalHost;
  // Set initial content BEFORE attaching so first render sees it.
  host.content = content;
  targetParent.appendChild(host);

  let disposed = false;
  const handle: PortalHandle = {
    update(next) {
      if (disposed) return;
      host.content = next;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      host.remove();
    },
  };

  // Auto-dispose when the calling component unmounts.
  const injector = getCurrentInjector();
  injector?.registerCleanup(() => handle.dispose());

  return handle;
}
