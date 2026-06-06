/**
 * @flint/core — framework primitives. Does NOT include the tagged-template
 * runtime, JSX runtime, DOM helpers, or Custom Element machinery. Those
 * live in dedicated packages:
 *
 *   - @flint/template      — html``, Parts, reconciler, runtime jsx() factory
 *   - @flint/dom-runtime   — compiled-JSX target helpers
 *   - @flint/element       — `@Component` decorator, FlintElement class,
 *                            `bootstrap`, `defineElement` — wrap a function
 *                            component as a real Custom Element
 *
 * The default model is function components mounted via `render(...)` from
 * this package — no decorator, no class, no Custom Element required. Reach
 * for @flint/element only when you want to ship a CE-packaged widget.
 */
export {
  signal,
  derived,
  effect,
  renderEffect,
  batch,
  flushSync,
  untrack,
  catchError,
  SignalImpl,
  createRoot,
  createSelector,
  getOwner,
  runWithOwner,
} from './signal.js';
export { isSignal, camelToKebab } from './utils.js';
export { html, isTemplateResult } from './html.js';
export { store } from './store.js';
export { resource } from './resource.js';
export type { Resource, ResourceOptions } from './resource.js';
export { css } from './styles.js';
export { setDevMode, isDevMode, warnOnce, validateRegisteredTags } from './dev.js';
// Custom Element class metadata registry. Reads are universal; the @Component
// decorator (which writes) lives in @flint/element.
export {
  getComponentConfig,
  getComponentSelector,
  ensureRegistered,
  ensureRegisteredDeep,
  collectImportSelectors,
  validateSelector,
  _registerComponentConfig,
  type ComponentConfig,
} from './decorator-registry.js';
export {
  inject,
  provideRoot,
  InjectionToken,
  forwardRef,
  ForwardRef,
  runInInjectionContext,
} from './inject.js';
export type { ServiceToken, InjectOptions } from './inject.js';
export {
  Injector,
  parseProviders,
  setCurrentInjector,
  getCurrentInjector,
  getRootInjector,
} from './injector.js';
export type { Provider, ProviderEntry } from './injector.js';
export { ref } from './ref.js';
// Function-component model — no Custom Element required.
export { render, type RenderOptions } from './render.js';
export { onMount, onCleanup } from './lifecycle.js';
// Props utilities — for composing/decomposing compiler getter-objects
// without freezing reactivity (destructuring kills reactivity, these don't).
export { mergeProps, splitProps } from './props.js';
// Resolve a children prop into a stable cached Node[] view — useful when
// you need to count / iterate / decorate children multiple times without
// re-running the underlying thunks on each access.
export { children, type ChildrenHelper } from './children.js';
export {
  Show,
  For,
  Index,
  Switch,
  Match,
  Otherwise,
  Dynamic,
  ErrorBoundary,
} from './control-flow.js';
export { isControlFlow, mapArrayKeyed, indexArrayKeyed } from './control-flow.js';
export type {
  ShowProps,
  ForProps,
  IndexProps,
  MatchProps,
  OtherwiseProps,
  DynamicProps,
  ErrorBoundaryProps,
} from './control-flow.js';
// Runtime hook registry — used by @flint/template (registers itself on import)
// and @flint/element (reads to know how to mount Component renders). Internal:
// regular users don't touch these.
export {
  _setTemplateRuntime,
  _setJSXRenderer,
  _getTemplateMounter,
  _getPartDisposer,
  _getJSXRenderer,
  type MountedTemplate,
  type TemplateMounter,
  type PartDisposer,
  type JSXRenderer,
} from './runtime-hooks.js';
// Symbols/types needed by @flint/template / @flint/dom-runtime / @flint/element
export { JSX_NODE } from './jsx-types.js';
export type { JSXNode, JSXChild } from './jsx-types.js';
// JSX-runtime convenience type re-exports — type-only, no runtime cost.
export type { ComponentProps, Children } from './jsx-runtime.js';
export { SIGNAL, INPUT, OUTPUT, TEMPLATE } from './types.js';
export type {
  Signal,
  SignalOptions,
  SubscribeOptions,
  TemplateResult,
  TypeHint,
  InputSignal,
  RequiredInputSignal,
  OutputEmitter,
} from './types.js';
export type { Ref, RefObject } from './ref.js';
