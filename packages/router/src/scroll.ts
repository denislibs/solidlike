import type { Route, ScrollBehavior, ScrollPosition } from './types.js';

export const defaultScrollBehavior: ScrollBehavior = (to, _from, savedPosition) => {
  if (savedPosition) return savedPosition;
  if (to.hash) return { el: to.hash };
  return { top: 0, left: 0 };
};

export function applyScroll(
  to: Route,
  from: Route,
  savedPosition: ScrollPosition | null,
  behavior: ScrollBehavior | undefined
): void {
  const fn = behavior ?? defaultScrollBehavior;
  const pos = fn(to, from, savedPosition);
  if (pos === false || pos === undefined) return;
  if ('el' in pos) {
    const el = document.querySelector(pos.el);
    if (el) el.scrollIntoView();
    return;
  }
  window.scrollTo({ top: pos.top, left: pos.left });
}
