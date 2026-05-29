/**
 * TypeScript automatic JSX runtime entry point.
 *
 * Consumers opt in via tsconfig:
 *   "jsx": "react-jsx",
 *   "jsxImportSource": "@flint/core"
 *
 * TS then rewrites <div onclick={fn}>x</div> to:
 *   jsx('div', { onclick: fn, children: 'x' })
 *
 * Our `jsx()` returns a lazy `JSXNode` description; nothing happens until
 * the framework's mount path renders it (see jsx-mount.ts). This lets the
 * same value be rendered to DOM in the browser or — eventually — to string
 * during SSR, without forking the API.
 */

import { JSX_NODE } from './jsx-types.js';
import type { JSXNode, JSXChild } from './jsx-types.js';
// Side-effect import: registers the mount adapter so JSX returned by render()
// or embedded in template ${} slots actually renders. Tree-shaken away alongside
// the rest of this entry point if jsx-runtime is never imported.
import './jsx-mount.js';

/** Sentinel `type` for `<>...</>` fragments. */
export const Fragment = Symbol('Fragment') as unknown as { __isFragment: true };

interface PropsWithChildren {
  children?: JSXChild;
  [key: string]: unknown;
}

/** TS automatic-runtime entry. Single-child variant (one or zero children). */
export function jsx(
  type: string | typeof Fragment,
  props: PropsWithChildren,
  key?: unknown,
): JSXNode {
  return buildNode(type, props, key);
}

/** TS automatic-runtime entry. Multi-children variant (children is always an
 *  array). Functionally identical to `jsx()` — we don't separate the storage
 *  shape, the mount path normalises both to an array. */
export function jsxs(
  type: string | typeof Fragment,
  props: PropsWithChildren,
  key?: unknown,
): JSXNode {
  return buildNode(type, props, key);
}

/** Dev-mode entry (TS emits this with `jsx: "react-jsxdev"`). Currently
 *  identical to `jsx()`; reserved for future source-location wiring. */
export function jsxDEV(
  type: string | typeof Fragment,
  props: PropsWithChildren,
  key?: unknown,
): JSXNode {
  return buildNode(type, props, key);
}

function buildNode(
  type: string | typeof Fragment,
  props: PropsWithChildren,
  key?: unknown,
): JSXNode {
  const { children, ...rest } = props;
  return {
    [JSX_NODE]: true,
    type,
    props: rest as Record<string, unknown>,
    children: children ?? null,
    ...(key !== undefined ? { key } : {}),
  } as JSXNode;
}

/** Type guard — true if value is a Flint JSX node (created by jsx/jsxs/jsxDEV). */
export function isJSXNode(value: unknown): value is JSXNode {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as { [JSX_NODE]?: boolean })[JSX_NODE] === true
  );
}

export type { JSXNode, JSXChild } from './jsx-types.js';
