import { define } from '@flint/core';
import { RouterOutlet } from './router-outlet.js';
import { RouterLink } from './router-link.js';

// Auto-register custom elements on first import
try {
  define(RouterOutlet);
} catch (e) {
  // Already registered, continue
}

try {
  define(RouterLink);
} catch (e) {
  // Already registered, continue
}

export { createRouter, Router, type RouterOptions } from './create-router.js';
export { RouterContext, RouteContext } from './contexts.js';
export { RouterOutlet } from './router-outlet.js';
export { RouterLink } from './router-link.js';
export type {
  Route, RouteRecord, RouteLocation, ComponentFactory,
  NavigationGuard, AfterNavigationHook, NavigationGuardReturn,
  NavigationResult, ScrollPosition, ScrollBehavior
} from './types.js';
