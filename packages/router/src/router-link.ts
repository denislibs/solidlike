/**
 * `<RouterLink>` — function-component anchor that drives the router on click.
 *
 * Replaces the CE-based `<router-link>`. Renders a real `<a href>` so the
 * link is correct for SSR/crawlers and middle-click/cmd-click behave
 * natively; intercepts plain left-clicks to call `router.push`/`replace`
 * instead of letting the browser navigate.
 *
 * ```tsx
 * <RouterLink to="/cart" activeClass="is-active">Cart</RouterLink>
 * <RouterLink to={{ name: 'product', params: { id } }} replace>View</RouterLink>
 * ```
 *
 * `activeClass` is reactive — toggled when the matched route prefix
 * changes. With `exact={true}` only exact path matches add the class.
 */
import { effect, inject } from '@flint/core';
import { RouterService } from './router-service.js';
import type { RouteLocation } from './types.js';

export interface RouterLinkProps {
  to: string | RouteLocation;
  replace?: boolean;
  exact?: boolean;
  activeClass?: string;
  children?: Node | Node[];
}

export const RouterLink = (props: RouterLinkProps): HTMLAnchorElement => {
  const router = inject(RouterService);
  const a = document.createElement('a');

  // Update href reactively. Reading props.to inside the effect re-subscribes
  // every tick — when the parent's getter for `to` changes its source, this
  // effect re-runs and rewrites the attribute.
  effect(() => {
    const resolved = router.resolve(props.to);
    a.href = resolved?.fullPath ?? '#';
  });

  // Active-class toggling. Skipped entirely when activeClass is empty.
  effect(() => {
    const ac = props.activeClass;
    if (!ac) { a.className = ''; return; }
    const target = router.resolve(props.to);
    if (!target) { a.className = ''; return; }
    const current = router.route.value?.path ?? '';
    const matches = props.exact
      ? current === target.path
      : current.startsWith(target.path);
    a.className = matches ? ac : '';
  });

  // Intercept clicks. Let modifier keys + middle-click fall through to the
  // browser so users can open in new tab / window.
  a.addEventListener('click', (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (props.replace) void router.replace(props.to);
    else void router.push(props.to);
  });

  // Append children to the anchor body.
  if (props.children) {
    if (Array.isArray(props.children)) {
      for (const c of props.children) a.appendChild(c);
    } else {
      a.appendChild(props.children);
    }
  }

  return a;
};
