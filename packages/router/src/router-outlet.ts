/**
 * `<RouterOutlet>` — function-component slot where the matched route renders.
 *
 * The router walks `route.matched` (one record per nested route segment);
 * each `<RouterOutlet>` reads its own depth from injection context and
 * renders `route.matched[depth]`. This composes naturally — children
 * routes nest by putting their own `<RouterOutlet>` inside their layout.
 *
 * Replaces the CE-based `<router-outlet>`. The matched route's component
 * can be either:
 *   - a plain function component  →  call it, get DOM, insert
 *   - a class with `@Component({ selector })` (legacy)  →  createElement
 *     by selector so it still upgrades correctly when @flint/element is
 *     loaded
 *
 * ```tsx
 * <main>
 *   <RouterOutlet />
 * </main>
 * ```
 */
import {
  effect,
  inject,
  untrack,
  provideRoot,
  getComponentSelector,
  getCurrentInjector,
  setCurrentInjector,
  Injector,
} from '@flint/core';
import { OutletDepth } from './outlet-depth.js';
import { RouterService } from './router-service.js';

export const RouterOutlet = (): HTMLElement => {
  // Anchor element — the outlet itself stays in the parent tree; the
  // matched route's DOM lives inside.
  const host = document.createElement('div');
  host.dataset.flintOutlet = '';

  // Each outlet contributes a deeper `OutletDepth` for any nested
  // `<RouterOutlet>` rendered inside the matched route. We create a child
  // injector with that provider so descendants resolve the new value
  // (skip-self lookup of the parent's depth).
  const parentDepth = inject(OutletDepth, { optional: true });
  const myDepth = (parentDepth?.value ?? -1) + 1;

  // Build a child injector for the matched route's render so nested
  // outlets see incremented depth. Parent = the current injector at
  // call time — that's the parent component's scope.
  const parent = getCurrentInjector();
  const childInjector = new Injector(parent ?? null, new Map());
  // Inject OutletDepth into the child injector via provideRoot-like API;
  // we set the cache entry directly since providers map is empty.
  (childInjector as unknown as { cache: Map<unknown, unknown> }).cache.set(
    OutletDepth,
    new OutletDepth(myDepth),
  );

  const router = inject(RouterService);
  let currentDispose: (() => void) | null = null;

  effect(() => {
    const route = router.route.value;
    const record = route?.matched[myDepth];

    untrack(() => {
      // Tear down whatever's currently rendered before mounting the new match.
      currentDispose?.();
      currentDispose = null;
      host.replaceChildren();

      if (!record) return;
      const Comp = record._resolved;
      if (!Comp || typeof Comp !== 'function') return;

      // Try the CE-class path first — if @flint/element decorated this with
      // `@Component({ selector })`, render via createElement so the CE
      // lifecycle fires. Falls back to a plain function call otherwise.
      const selector = getComponentSelector(Comp);
      const prev = setCurrentInjector(childInjector);
      try {
        if (selector) {
          const el = document.createElement(selector);
          host.appendChild(el);
          currentDispose = () => { el.remove(); };
        } else {
          // Plain function component — call with no props (route data is
          // resolved via inject(RouterService).route inside the component).
          const out = (Comp as unknown as () => unknown)();
          if (out instanceof Node) {
            host.appendChild(out);
            currentDispose = () => { (out as ChildNode).remove(); };
          } else if (Array.isArray(out)) {
            for (const n of out as Node[]) host.appendChild(n);
            currentDispose = () => {
              for (const n of out as Node[]) (n as ChildNode).remove?.();
            };
          }
        }
      } finally {
        setCurrentInjector(prev);
      }
    });
  });

  return host;
};
