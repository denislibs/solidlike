/**
 * Imperative `portal()` — mount a `TemplateResult` at a remote DOM location.
 *
 * Returns a handle for reactive updates / disposal. If called from inside
 * a Flint component (i.e. there's a current injector), the portal also
 * auto-disposes when that component unmounts via injector cleanup.
 *
 * Implementation: this is a thin wrapper over `mount()` from
 * @flint/template that points at a fresh container appended to the
 * target. No Custom Element involved — just a `<div data-flint-portal>`
 * append + cleanup.
 *
 * ```ts
 * const ref = portal(html`<div class="modal">Hello</div>`);
 * ref.update(html`<div class="modal">Updated</div>`);
 * ref.dispose();
 * ```
 */
import { getCurrentInjector, isTemplateResult } from '@flint/core';
import type { TemplateResult } from '@flint/core';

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

  const container = document.createElement('div');
  container.dataset.flintPortal = '';
  targetParent.appendChild(container);

  // Track the mount disposer so `update` can re-mount on top of a clean slate.
  // We lazy-import `mount` from @flint/template — only consumers who actually
  // use the portal pay the cost of pulling that runtime in.
  let dispose: (() => void) | null = null;

  const mountContent = (t: TemplateResult | null): void => {
    dispose?.();
    dispose = null;
    container.textContent = '';
    if (!t) return;
    // Synchronous import via dynamic-but-static path; bundlers resolve it at
    // build. @flint/template's `mount` returns a MountedTemplate — for
    // dispose we tear down its `parts` via its registered partDisposer.
    // For now we just clear container.textContent on update — `mount` mutates
    // container in-place and a fresh mount on cleared container works.
    void import('@flint/template').then(({ mount, disposePart }) => {
      if (!t || !isTemplateResult(t)) return;
      const mounted = mount(container, t);
      dispose = () => {
        for (const p of mounted.parts) disposePart(p);
        container.textContent = '';
      };
    });
  };

  mountContent(content);

  let disposed = false;
  const handle: PortalHandle = {
    update(next) {
      if (disposed) return;
      mountContent(next);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      dispose?.();
      container.remove();
    },
  };

  const injector = getCurrentInjector();
  injector?.registerCleanup(() => handle.dispose());

  return handle;
}
