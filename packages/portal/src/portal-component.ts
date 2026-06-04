/**
 * `<Portal>` — function-component declarative portal.
 *
 * Renders its children into a different host element (default `document.body`).
 * Useful for modals, tooltips, toasts — anywhere the DOM needs to escape the
 * current parent's stacking/overflow context while keeping logical placement
 * in the JSX tree.
 *
 * ```tsx
 * <Show when={modalOpen}>
 *   <Portal>
 *     <div class="modal">…</div>
 *   </Portal>
 * </Show>
 * ```
 *
 * Replaces the CE-based `<flint-portal>`. The function returns an empty
 * Text node so the original parent still sees a child at the JSX
 * position; the real DOM moves to the portal host. On unmount the moved
 * container is removed and the placeholder cleanup tears down with the
 * surrounding scope.
 */
import { onCleanup } from '@flint/core';

export interface PortalProps {
  /** CSS selector for the portal's host parent. Default: `'body'`. */
  to?: string;
  /** Children to project into the portal host. */
  children?: Node | Node[];
}

export const Portal = (props: PortalProps): Node => {
  // Placeholder returned to the parent — keeps the JSX slot occupied even
  // though the visible DOM lives elsewhere. An empty text node is cheap,
  // non-rendered, and survives reordering by the parent's reconciler.
  const placeholder = document.createTextNode('');

  if (typeof document === 'undefined') return placeholder;

  const selector = props.to || 'body';
  const targetParent = document.querySelector(selector) ?? document.body;
  const container = document.createElement('div');
  container.dataset.flintPortal = '';
  targetParent.appendChild(container);

  if (props.children) {
    if (Array.isArray(props.children)) {
      for (const c of props.children) container.appendChild(c);
    } else {
      container.appendChild(props.children);
    }
  }

  onCleanup(() => container.remove());

  return placeholder;
};
