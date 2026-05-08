// Re-exports below already cause modules to load — no separate side-effect
// imports needed. The decorators inside register the custom elements.
export { portal } from './portal.js';
export type { PortalOptions, PortalHandle } from './portal.js';
export { FlintPortal } from './flint-portal.js';
export { FlintPortalHost } from './portal-host.js';
