/**
 * @flint/core — framework primitives. Does NOT include the tagged-template
 * runtime, JSX runtime, or DOM helpers — those live in:
 *
 *   - @flint/template      — html``, Parts, reconciler, runtime jsx() factory
 *   - @flint/dom-runtime   — compiled-JSX target helpers
 *
 * Component classes need a renderer registered (template or dom-runtime).
 * If you write `html\`\`` somewhere, `import '@flint/template'` once in
 * your entry. If you only use compiled JSX, neither is auto-imported —
 * `@flint/vite` arranges things based on `jsxMode` config.
 */
export { signal, derived, effect, untrack } from './signal.js';
export { isSignal } from './utils.js';
export { html, isTemplateResult } from './html.js';
export { store } from './store.js';
export { resource } from './resource.js';
export type { Resource, ResourceOptions } from './resource.js';
export { css } from './styles.js';
export {
  Component as FlintElement,
  bootstrap,
  _setTemplateRuntime,
  _setJSXRenderer,
  type MountedTemplate,
} from './component.js';
export type { OnMount, OnUnmount, OnRenderError } from './component.js';
export { Component, getComponentConfig, getComponentSelector, ensureRegistered, ensureRegisteredDeep } from './decorator.js';
export type { ComponentConfig } from './decorator.js';
// Function-component model — no Custom Element required.
export { render, type RenderOptions } from './render.js';
export { onMount, onCleanup } from './lifecycle.js';
export { setDevMode, isDevMode, warnOnce } from './dev.js';
export { input } from './input.js';
export type { InputSignal, RequiredInputSignal } from './input.js';
export { output } from './output.js';
export type { OutputEmitter } from './output.js';
export { OutputEmitterImpl } from './output.js';
export { inject, provideRoot, InjectionToken, forwardRef, ForwardRef, runInInjectionContext } from './inject.js';
export type { ServiceToken, InjectOptions } from './inject.js';
export { Injector, parseProviders, setCurrentInjector, getCurrentInjector, getRootInjector } from './injector.js';
export type { Provider, ProviderEntry } from './injector.js';
export { ref } from './ref.js';
export { Show, For, Switch, Match, Otherwise } from './control-flow.js';
export { isControlFlow, mapArrayKeyed } from './control-flow.js';
export type { ShowProps, ForProps, MatchProps, OtherwiseProps } from './control-flow.js';
// Symbol exports needed by @flint/template / @flint/dom-runtime
export { JSX_NODE } from './jsx-types.js';
export type { JSXNode } from './jsx-types.js';
export { SIGNAL, INPUT, OUTPUT, TEMPLATE } from './types.js';
export type { Signal, SignalOptions, SubscribeOptions, TemplateResult, TypeHint } from './types.js';
export type { Ref, RefObject } from './ref.js';
