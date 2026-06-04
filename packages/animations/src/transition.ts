/**
 * `<Transition>` — function-component wrapper that animates child
 * appearance/disappearance based on a reactive `show` prop.
 *
 * Replaces the CE-based `<flint-transition>`. The function lives entirely
 * in the JSX tree — no upgrade-order gotchas, no shadow-DOM ceremony,
 * children stay in light DOM with the function rendering a single
 * `display: contents` wrapper for a stable animation host.
 *
 * Children always remain in the tree; we toggle the wrapper's `display`
 * around the leave animation so DOM survives long enough to play.
 *
 * ```tsx
 * <Transition
 *   show={visible.value}
 *   enter={{ opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0)'] }}
 *   leave={{ opacity: [1, 0] }}
 *   duration={200}
 *   easing="ease-out"
 * >
 *   <div class="toast">Saved!</div>
 * </Transition>
 * ```
 *
 * Library implementation note: this file does NOT use TSX — at the
 * library boundary we hand the consumer back a real `Element`, so they
 * can compose it through whatever JSX compiler they're running. Building
 * the wrapper directly via `document.createElement` keeps the library
 * dep-free of `@flint/jsx-compiler` / `@flint/dom-runtime`.
 */
import { effect, onCleanup, untrack } from '@flint/core';
import { animate } from './animate.js';

export interface TransitionProps {
  /** Reactive truthy/falsy driver — when it flips, the matching animation plays. */
  show: boolean;
  /** Enter keyframes (played when show → true). Skipped on initial mount. */
  enter?: Keyframe[] | PropertyIndexedKeyframes | null;
  /** Leave keyframes (played when show → false). If absent, element is hidden immediately. */
  leave?: Keyframe[] | PropertyIndexedKeyframes | null;
  duration?: number;
  easing?: string;
  /** Children to animate. Append as light-DOM children of the host wrapper. */
  children?: Node | Node[];
}

export const Transition = (props: TransitionProps): HTMLDivElement => {
  const host = document.createElement('div');
  host.style.display = 'contents';

  // Append children (supports Node or Node[] — matches the dom-runtime
  // calling convention used by compiled JSX).
  if (props.children) {
    if (Array.isArray(props.children)) {
      for (const c of props.children) host.appendChild(c);
    } else {
      host.appendChild(props.children);
    }
  }

  let current: Animation | null = null;

  const transitionTo = (should: boolean): void => {
    if (current) { current.cancel(); current = null; }
    const opts = {
      duration: props.duration ?? 200,
      easing: props.easing ?? 'ease-out',
    };

    if (should) {
      host.style.display = 'contents';
      const kf = props.enter;
      if (!kf) return;
      current = animate(host, kf, opts);
      current.finished.then(() => { current = null; }).catch(() => {});
    } else {
      const kf = props.leave;
      if (!kf) {
        host.style.display = 'none';
        return;
      }
      const a = animate(host, kf, opts);
      current = a;
      a.finished.then(() => {
        // Skip the hide if a newer animation has taken over since.
        if (current === a) {
          host.style.display = 'none';
          current = null;
        }
      }).catch(() => {});
    }
  };

  // Sync initial hidden state without animating.
  untrack(() => {
    if (!props.show) host.style.display = 'none';
  });

  // First effect run captures the initial `show` value as the baseline —
  // we don't animate on mount, only on flips after that.
  let first = true;
  effect(() => {
    const should = props.show;
    if (first) { first = false; return; }
    transitionTo(should);
  });

  onCleanup(() => { current?.cancel(); current = null; });

  return host;
};
