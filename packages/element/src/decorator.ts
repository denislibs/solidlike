/**
 * `@Component({ selector, ... })` — class decorator that registers a Flint
 * Custom Element's metadata. The actual storage (WeakMap of class → config)
 * and lookup helpers live in @flint/core so dom-runtime can read the
 * registry without depending on this package.
 *
 * We deliberately do NOT call `customElements.define()` here. Importing a
 * component module only stores its config; the element is registered with
 * the browser only when:
 *   - it appears in another component's `imports` and that component
 *     mounts (transitive via `ensureRegisteredDeep`), OR
 *   - it is the root passed to `bootstrap()`, OR
 *   - the consumer calls `ensureRegistered(Class)` explicitly.
 *
 * This keeps registration fully explicit — no module-load side effects, no
 * race conditions on microtask ordering.
 */
import {
  _registerComponentConfig,
  validateSelector,
  type ComponentConfig,
} from '@flint/core';

// Re-export the config type + lookup helpers so authors stay on one
// import (`from '@flint/element'`) instead of importing some from core.
export type { ComponentConfig } from '@flint/core';
export {
  getComponentConfig,
  getComponentSelector,
  ensureRegistered,
  ensureRegisteredDeep,
} from '@flint/core';

export function Component(
  config: ComponentConfig,
): (target: Function, context?: ClassDecoratorContext) => void {
  validateSelector(config.selector);
  return function (target: Function, _context?: ClassDecoratorContext): void {
    _registerComponentConfig(target, config);
  };
}
