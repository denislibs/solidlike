// Re-exports below already cause modules to load — no separate side-effect
// imports needed. The decorators inside register the custom elements.
export { portal } from './portal.js';
export type { PortalOptions, PortalHandle } from './portal.js';
export { FlintPortal } from './flint-portal.js';
export { FlintPortalHost } from './portal-host.js';

import type {} from '@flint/core/jsx-runtime';
import type { FlintPortal as _FlintPortal } from './flint-portal.js';
import type { FlintPortalHost as _FlintPortalHost } from './portal-host.js';
declare module '@flint/core/jsx-runtime' {
  interface CustomElements {
    'flint-portal': _FlintPortal;
    'flint-portal-host': _FlintPortalHost;
  }
}
