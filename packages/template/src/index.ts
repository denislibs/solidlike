/**
 * @flint/template — tagged-template runtime + Part-based JSX path.
 *
 * Required when:
 *   - You write `html\`<div>...</div>\`` anywhere
 *   - You use JSX without the @flint/jsx-compiler pre-pass (i.e. raw
 *     `jsx()` factory output, which routes through this package's
 *     materialiser)
 *
 * NOT required when:
 *   - You only use JSX through @flint/jsx-compiler + @flint/dom-runtime
 *     (the new compiled fast path)
 *
 * Importing this file registers the template mounter with @flint/core via
 * the `_setTemplateRuntime` hook — so just `import '@flint/template'` once
 * in your entry suffices; the rest of your code can use `html\`\`` normally.
 */
import { _setTemplateRuntime } from '@flint/core';
import { mount } from './template.js';
import { disposePart } from './parts.js';

// JSX runtime + reconciler interop side-effects: register JSX materialiser
// + reconciler-level JSX mounters via the same hooks the old in-core path
// used, so JSX nodes embedded in templates still render correctly.
import './jsx-mount.js';

// Self-registration with @flint/core's Component class.
_setTemplateRuntime(
  // mount returns a richer shape; we cast to MountedTemplate (core's view).
  // mount() returns { parts, values, customTags } — already-compatible.
  mount as unknown as Parameters<typeof _setTemplateRuntime>[0],
  disposePart as Parameters<typeof _setTemplateRuntime>[1],
);

// Public re-exports
export { mount, parseTemplate, type MountedTemplate, type ParsedTemplate, type PartMeta, type PartKind } from './template.js';
// Re-export of the html/isTemplateResult that actually live in @flint/core,
// so existing imports `from '@flint/template'` still resolve.
export { html, isTemplateResult } from '@flint/core';
export { commitPart, commitFromValues, disposePart, type Part, type AttributePart, type BooleanPart, type ChildPart, type EventPart, type PropertyPart } from './parts.js';
export { reconcile, reconcileIndexed, createItem, type MountedItem, type Renderable } from './reconciler.js';
export { ErrorBoundary } from './error-boundary.js';
