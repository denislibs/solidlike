import type { Provider } from './injector.js';

export interface ComponentConfig {
  selector: string;
  styles?: CSSStyleSheet | CSSStyleSheet[];
  shadow?: 'open' | 'closed' | 'none';
  providers?: Provider[];
}

const componentConfigs = new WeakMap<Function, ComponentConfig>();

export function getComponentConfig(Cls: Function): ComponentConfig | undefined {
  return componentConfigs.get(Cls);
}

export function getComponentSelector(Cls: Function): string | undefined {
  return componentConfigs.get(Cls)?.selector;
}

const SELECTOR_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;

/** Internal registry: selector → class. Used for synchronous conflict detection. */
const selectorRegistry = new Map<string, Function>();

function validateSelector(s: string): void {
  if (!s.includes('-')) {
    throw new Error(`Flint: @Component selector "${s}" must contain a dash (Custom Elements requirement)`);
  }
  if (!SELECTOR_RE.test(s)) {
    throw new Error(`Flint: @Component selector "${s}" must be lowercase kebab-case (e.g. "my-thing")`);
  }
}

export function Component(
  config: ComponentConfig,
): (target: Function, context?: ClassDecoratorContext) => void {
  validateSelector(config.selector);
  return function (target: Function, _context?: ClassDecoratorContext): void {
    // Synchronous conflict check against our internal registry
    const existing = selectorRegistry.get(config.selector);
    if (existing != null && existing !== target) {
      throw new Error(
        `Flint: selector "${config.selector}" already registered to a different class`,
      );
    }
    // No-op if same class re-registered
    if (existing === target) return;

    selectorRegistry.set(config.selector, target);
    componentConfigs.set(target, config);

    queueMicrotask(() => {
      // Guard against the customElements registry as well (e.g. SSR or duplicate defines)
      if (customElements.get(config.selector) == null) {
        customElements.define(config.selector, target as CustomElementConstructor);
      }
    });
  };
}
