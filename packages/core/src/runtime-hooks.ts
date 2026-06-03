/**
 * Internal runtime hook registry — the bridge between the optional render
 * runtimes (@flint/template, JSX renderer) and the optional CE host
 * (@flint/element).
 *
 * Lives in @flint/core so both producer and consumer can address the same
 * module instance. None of the consuming code imports its STATE directly;
 * they go through the typed getters/setters below.
 *
 * - @flint/template calls `_setTemplateRuntime(mount, disposePart)` on
 *   import (its only side-effect).
 * - @flint/template's JSX-mount calls `_setJSXRenderer(fn)` so a Component's
 *   `render()` may return a JSXNode through the template runtime.
 * - @flint/element reads them via `_getTemplateMounter` / `_getPartDisposer`
 *   / `_getJSXRenderer` when its `Component.connectedCallback` runs.
 *
 * If a consumer is missing the relevant producer at runtime, the getters
 * return `null`; @flint/element converts that into a clear "import the
 * runtime" error pointing at the right package.
 */
import type { TemplateResult } from './types.js';

/** Shape of what a render runtime hands back so the host can dispose it. */
export interface MountedTemplate {
  parts: Array<{ kind: string }>;
  values: unknown[];
  customTags: ReadonlySet<string>;
}

export type TemplateMounter = (root: Element | ShadowRoot, result: TemplateResult) => MountedTemplate;
export type PartDisposer = (part: unknown) => void;
export type JSXRenderer = (value: unknown, root: Element | ShadowRoot) => MountedTemplate | null;

let templateMounter: TemplateMounter | null = null;
let partDisposer: PartDisposer | null = null;
let jsxRenderer: JSXRenderer | null = null;

export function _setTemplateRuntime(mounter: TemplateMounter, disposer: PartDisposer): void {
  templateMounter = mounter;
  partDisposer = disposer;
}

export function _setJSXRenderer(fn: JSXRenderer | null): void {
  jsxRenderer = fn;
}

export function _getTemplateMounter(): TemplateMounter | null { return templateMounter; }
export function _getPartDisposer(): PartDisposer | null { return partDisposer; }
export function _getJSXRenderer(): JSXRenderer | null { return jsxRenderer; }
