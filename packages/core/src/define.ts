import { Component } from './component.js';
import { discoverReflected } from './reflection.js';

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
