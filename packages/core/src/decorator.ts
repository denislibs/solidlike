import type { Provider } from './injector.js';

export interface ComponentConfig {
  selector: string;
  styles?: CSSStyleSheet | CSSStyleSheet[];
  shadow?: 'open' | 'closed' | 'none';
  providers?: Provider[];
  /**
   * Other Flint component classes used inside this component's template.
   * Listing them here:
   * 1. Forces a real ESM import (no side-effect-only imports needed)
   * 2. Guarantees synchronous registration before this component renders, so
   *    nested custom elements upgrade correctly on first mount
   * 3. Makes the dependency graph explicit — the linter / dev warning can
   *    catch unknown tags in templates against this list
   *
   * Recursive: imports of an imported component are also forced-registered.
   */
  imports?: ReadonlyArray<Function>;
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

/**
 * Force-register a single Flint component class with the browser's custom
 * element registry. No-op if already registered or if the class wasn't
 * decorated with `@Component`. Synchronous — safe to call right before
 * mounting a parent that uses this component.
 */
export function ensureRegistered(target: Function): void {
  const config = componentConfigs.get(target);
  if (!config) return; // not a Flint component — silently ignore
  if (customElements.get(config.selector) != null) return; // already registered
  customElements.define(config.selector, target as CustomElementConstructor);
}

/**
 * Force-register a class AND every component it lists in `imports`,
 * recursively. Used by `connectedCallback` to walk the import graph of the
 * component being mounted, so all nested tags are valid custom elements
 * by the time the template engine touches them.
 */
export function ensureRegisteredDeep(target: Function): void {
  ensureRegistered(target);
  const config = componentConfigs.get(target);
  if (!config?.imports) return;
  for (const imported of config.imports) {
    ensureRegisteredDeep(imported);
  }
}

/**
 * Return the set of selectors that this component's `imports` directly
 * declares — used by the dev validator. Only direct imports count (not
 * transitive): each component is responsible for declaring exactly the
 * tags it renders in its own template, no leaking through child internals.
 */
export function collectImportSelectors(target: Function): Set<string> {
  const selectors = new Set<string>();
  const config = componentConfigs.get(target);
  if (!config?.imports) return selectors;
  for (const imported of config.imports) {
    const cfg = componentConfigs.get(imported);
    if (cfg?.selector) selectors.add(cfg.selector);
  }
  return selectors;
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

    // Note: we deliberately do NOT call customElements.define() here.
    // Importing a component module only stores its config; the element is
    // registered with the browser only when:
    //   - it appears in another component's `imports` and that component
    //     mounts (transitive via `ensureRegisteredDeep`), OR
    //   - it is the root passed to `bootstrap()`, OR
    //   - the consumer calls `ensureRegistered(Class)` explicitly.
    //
    // This keeps registration fully explicit — no module-load side effects,
    // no race conditions on microtask ordering.
  };
}
