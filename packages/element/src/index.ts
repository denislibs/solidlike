/**
 * @flint/element — opt-in Custom Element layer.
 *
 * Two ways to author a CE-packaged component:
 *
 *   1. **Class form** (the legacy Flint model):
 *      ```ts
 *      @Component({ selector: 'my-card', shadow: 'open' })
 *      class MyCard extends FlintElement {
 *        text = input.required<string>();
 *        render() { return <div>{this.text}</div>; }
 *      }
 *      bootstrap(MyCard);
 *      ```
 *
 *   2. **`defineElement(tag, FnComponent, opts)`** — Solid-style wrap of a
 *      function component as a CE (see `./define-element.ts`):
 *      ```ts
 *      const MyCard = (props: { text: string }) => <div>{() => props.text}</div>;
 *      defineElement('my-card', MyCard, { props: { text: '' } });
 *      ```
 *
 * Default authoring style is **plain function components** mounted with
 * `render(...)` from @flint/core — no CE involved. Reach for this package
 * only when you need to expose a component as a real `<my-tag>` for
 * non-Flint consumers (HTML pages, other frameworks, embedding).
 */
export {
  Component as FlintElement,
  bootstrap,
  type MountedTemplate,
} from './component.js';
export type { OnMount, OnUnmount, OnRenderError } from './component.js';
export {
  Component,
  getComponentConfig,
  getComponentSelector,
  ensureRegistered,
  ensureRegisteredDeep,
} from './decorator.js';
export type { ComponentConfig } from './decorator.js';
export { input } from './input.js';
export type { InputSignal, RequiredInputSignal } from './input.js';
export { output } from './output.js';
export type { OutputEmitter } from './output.js';
export { OutputEmitterImpl } from './output.js';
export { defineElement, type DefineElementOptions } from './define-element.js';
