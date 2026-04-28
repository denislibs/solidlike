import { Component } from './component.js';
import { discoverReflected } from './reflection.js';

/**
 * Register a {@link Component} subclass as a Custom Element. Validates the
 * `tagName` (must be kebab-case with a hyphen), discovers public signal fields
 * for attribute reflection, and calls `customElements.define`.
 *
 * @example
 * ```ts
 * class MyCounter extends Component {
 *   static tagName = 'my-counter';
 *   count = signal(0);
 *   render() { return html`<button @click=${() => this.count.value++}>${this.count}</button>`; }
 * }
 * define(MyCounter);
 * ```
 */
export function define<T extends typeof Component>(Cls: T): T {
  const tag = (Cls as unknown as { tagName?: string }).tagName;
  if (!tag || !/^[a-z][a-z0-9]*-[a-z0-9-]*$/.test(tag)) {
    throw new Error(`Flint: ${Cls.name}.tagName must be a valid kebab-case Custom Element name`);
  }
  if (customElements.get(tag)) {
    throw new Error(`Flint: tag "${tag}" is already registered`);
  }
  const reflected = discoverReflected(Cls as unknown as typeof HTMLElement);
  Object.defineProperty(Cls, 'observedAttributes', {
    value: reflected.map(f => f.attr),
    configurable: true
  });
  customElements.define(tag, Cls as unknown as CustomElementConstructor);
  return Cls;
}
