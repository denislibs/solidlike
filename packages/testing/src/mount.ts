import { getComponentSelector } from '@flint/core';
import type { FlintElement } from '@flint/element';

type FlintComponentClass = typeof FlintElement;

export interface MountOptions<P extends Record<string, unknown> = Record<string, unknown>> {
  /** Initial props/inputs to set on the component before its first render. */
  props?: Partial<P>;
  /** Optional container; defaults to a fresh `<div>` appended to `document.body`. */
  container?: HTMLElement;
}

export interface MountHandle<E extends HTMLElement = HTMLElement> {
  /** The mounted custom element. */
  readonly el: E;
  /** Update one or more props/inputs reactively. */
  update(props: Record<string, unknown>): void;
  /** Remove the element and its container from the DOM, triggering disconnect/disposers. */
  unmount(): void;
}

/**
 * Mount a Flint component for testing. Registers the custom element if needed,
 * applies initial props, and inserts it into the DOM so `connectedCallback`
 * fires and the component renders.
 *
 * @example
 * ```ts
 * const handle = mount(MyComponent, { props: { count: 3 } });
 * expect(handle.el.shadowRoot!.textContent).toContain('3');
 * handle.update({ count: 4 });
 * await flushEffects();
 * handle.unmount();
 * ```
 */
export function mount<E extends HTMLElement = HTMLElement>(
  ComponentClass: FlintComponentClass,
  options: MountOptions = {},
): MountHandle<E> {
  const selector = getComponentSelector(ComponentClass);
  if (!selector) {
    throw new Error('Flint testing: mount() requires a class decorated with @Component');
  }
  if (!customElements.get(selector)) {
    customElements.define(selector, ComponentClass as unknown as CustomElementConstructor);
  }

  const container = options.container ?? document.createElement('div');
  if (!container.isConnected) document.body.appendChild(container);

  const el = document.createElement(selector) as E;
  // Set props BEFORE attaching, so first render sees them.
  if (options.props) writeProps(el, options.props);
  container.appendChild(el);

  return {
    el,
    update(next): void { writeProps(el, next); },
    unmount(): void {
      el.remove();
      // Remove the container only if we created it (not the user-provided one).
      if (!options.container) container.remove();
    },
  };
}

function writeProps(el: HTMLElement, props: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(props)) {
    const target = el as unknown as Record<string, unknown>;
    const sig = target[key];
    // For input signals, route through the trusted attribute-write path so
    // the read-only setter doesn't throw and reactive consumers update.
    if (sig && typeof sig === 'object' && '__setFromAttr' in sig) {
      (sig as { __setFromAttr: (v: unknown) => void }).__setFromAttr(value);
    } else {
      target[key] = value;
    }
  }
}
