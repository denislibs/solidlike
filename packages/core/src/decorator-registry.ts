/**
 * Custom Element class metadata registry — class-keyed configuration
 * (selector, styles, providers, imports) stored in a WeakMap. The
 * `@Component` decorator (in @flint/element) writes to this registry;
 * @flint/dom-runtime's `_$createComponent` reads it to decide whether a
 * given JSX tag is a CE class or a plain function component.
 *
 * Lives in @flint/core so the read side has no @flint/element dependency.
 * Function-only apps never touch this file at runtime — the WeakMap stays
 * empty and the lookups return undefined, which dom-runtime treats as
 * "this is a function component".
 */
import type { Provider } from './injector.js';

export interface ComponentConfig {
  selector: string;
  styles?: CSSStyleSheet | CSSStyleSheet[];
  shadow?: 'open' | 'closed' | 'none';
  providers?: Provider[];
  /**
   * Other Flint component classes used inside this component's template.
   * Recursive: imports of an imported component are also force-registered.
   */
  imports?: ReadonlyArray<Function>;
}

const componentConfigs = new WeakMap<Function, ComponentConfig>();

/** Selector → class. Used for synchronous conflict detection by `@Component`. */
const selectorRegistry = new Map<string, Function>();

export function getComponentConfig(Cls: Function): ComponentConfig | undefined {
  return componentConfigs.get(Cls);
}

export function getComponentSelector(Cls: Function): string | undefined {
  return componentConfigs.get(Cls)?.selector;
}

const SELECTOR_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;

export function validateSelector(s: string): void {
  if (!s.includes('-')) {
    throw new Error(`Flint: @Component selector "${s}" must contain a dash (Custom Elements requirement)`);
  }
  if (!SELECTOR_RE.test(s)) {
    throw new Error(`Flint: @Component selector "${s}" must be lowercase kebab-case (e.g. "my-thing")`);
  }
}

/**
 * Internal: store config for a class. Called by the `@Component` decorator
 * in @flint/element. Checks for selector conflicts against previously-
 * registered classes. No-op if the same class is re-registered (HMR).
 */
export function _registerComponentConfig(target: Function, config: ComponentConfig): void {
  const existing = selectorRegistry.get(config.selector);
  if (existing != null && existing !== target) {
    throw new Error(
      `Flint: selector "${config.selector}" already registered to a different class`,
    );
  }
  if (existing === target) return;
  selectorRegistry.set(config.selector, target);
  componentConfigs.set(target, config);
}

/**
 * Force-register one Flint component class with `customElements.define`.
 * No-op if already registered or if the class wasn't decorated with
 * `@Component`. Stays in core (rather than @flint/element) because
 * @flint/dom-runtime calls it directly during _$createComponent to upgrade
 * a CE class before constructing it.
 */
export function ensureRegistered(target: Function): void {
  const config = componentConfigs.get(target);
  if (!config) return;
  if (customElements.get(config.selector) != null) return;
  customElements.define(config.selector, target as CustomElementConstructor);
}

/**
 * Force-register a class AND every component it lists in `imports`,
 * recursively. Used by `bootstrap()` and `Component.connectedCallback`
 * to walk the import graph so nested tags are valid custom elements by
 * the time the template engine touches them.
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
 * Return the set of selectors a component's `imports` directly declares —
 * used by the dev validator. Only direct imports count (not transitive):
 * each component is responsible for declaring exactly the tags it renders
 * in its own template, no leaking through child internals.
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
