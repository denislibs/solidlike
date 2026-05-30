export { createRouter, Router, type RouterOptions } from './create-router.js';
export { OutletDepth } from './outlet-depth.js';
export { RouterOutlet } from './router-outlet.js';
export { RouterLink } from './router-link.js';
export { RouterService } from './router-service.js';
export type {
  Route, RouteRecord, RouteLocation, ComponentClass, ComponentFactory,
  NavigationGuard, AfterNavigationHook, NavigationGuardReturn,
  NavigationResult, ScrollPosition, ScrollBehavior
} from './types.js';

// Register router-provided Custom Elements with the JSX intrinsic registry.
// Lives in index.ts (not a side-effect import) so it always reaches the
// emitted dist/index.d.ts and applies automatically to consumers' tsconfig.
import type {} from '@flint/core/jsx-runtime';
import type { RouterOutlet as _RouterOutlet } from './router-outlet.js';
import type { RouterLink as _RouterLink } from './router-link.js';
declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'router-outlet': _RouterOutlet;
    'router-link': _RouterLink;
  }
}
