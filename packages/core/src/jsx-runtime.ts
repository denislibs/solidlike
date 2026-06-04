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
// JSX mount adapter lives in @flint/template — install it by importing
// '@flint/template' in your entry. This file no longer auto-imports it,
// keeping @flint/core free of DOM-runtime code for projects that only use
// the compiled JSX path via @flint/dom-runtime.

/** Sentinel `type` for `<>...</>` fragments. */
export const Fragment = Symbol('Fragment') as unknown as { __isFragment: true };

interface PropsWithChildren {
  children?: JSXChild;
  [key: string]: unknown;
}

/**
 * TS automatic-runtime entry. Three overloads provide typed lookups:
 *
 * 1. **Known intrinsic tag** (HTML or registered Custom Element): props are
 *    inferred from `JSX.IntrinsicElements[K]`, including REQUIRED inputs
 *    (e.g. `<my-button label="..." />` won't compile without `label`).
 * 2. **Fragment**: only children allowed.
 * 3. **Loose fallback**: any string tag with open props (escape hatch for
 *    dynamic-tag scenarios; loses type-checking on props).
 */
export function jsx<K extends keyof JSX.IntrinsicElements>(
  type: K,
  props: JSX.IntrinsicElements[K] & { children?: JSXChild },
  key?: unknown,
): JSXNode;
export function jsx(
  type: typeof Fragment,
  props: { children?: JSXChild },
  key?: unknown,
): JSXNode;
export function jsx(
  type: string | typeof Fragment,
  props: PropsWithChildren,
  key?: unknown,
): JSXNode {
  return buildNode(type, props, key);
}

/** TS automatic-runtime entry — array-children variant. */
export function jsxs<K extends keyof JSX.IntrinsicElements>(
  type: K,
  props: JSX.IntrinsicElements[K] & { children?: JSXChild },
  key?: unknown,
): JSXNode;
export function jsxs(
  type: typeof Fragment,
  props: { children?: JSXChild },
  key?: unknown,
): JSXNode;
export function jsxs(
  type: string | typeof Fragment,
  props: PropsWithChildren,
  key?: unknown,
): JSXNode {
  return buildNode(type, props, key);
}

/** Dev-mode entry (TS emits this with `jsx: "react-jsxdev"`). */
export function jsxDEV<K extends keyof JSX.IntrinsicElements>(
  type: K,
  props: JSX.IntrinsicElements[K] & { children?: JSXChild },
  key?: unknown,
): JSXNode;
export function jsxDEV(
  type: typeof Fragment,
  props: { children?: JSXChild },
  key?: unknown,
): JSXNode;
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
  // Pull `key` out of props as well — TS's `react-jsx` transform passes it
  // as the third argument, but direct `jsx('tag', { key, ... })` callers
  // (and some bundlers) put it in props. Extract both so reconciliation
  // works regardless of caller style.
  const { children, key: propsKey, ...rest } = props as PropsWithChildren & { key?: unknown };
  const resolvedKey = key !== undefined ? key : propsKey;
  return {
    [JSX_NODE]: true,
    type,
    props: rest as Record<string, unknown>,
    children: children ?? null,
    ...(resolvedKey !== undefined ? { key: resolvedKey } : {}),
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

export type { JSXChild } from './jsx-types.js';
export type { CustomElements, FlintProps } from './jsx-flint.js';
export type {
  // Core typing helpers
  HTMLAttributes, AriaAttributes, DOMEventHandlers,
  Bindable, EventListener, RefHandler,
  HTMLElementAttributeMap,
  // Per-element attribute interfaces — import when you need to type a
  // pass-through props bag for a wrapper or spread.
  HTMLAnchorAttributes,
  HTMLInputAttributes,
  HTMLTextAreaAttributes,
  HTMLSelectAttributes,
  HTMLOptionAttributes,
  HTMLButtonAttributes,
  HTMLFormAttributes,
  HTMLLabelAttributes,
  HTMLImgAttributes,
  HTMLIframeAttributes,
  HTMLVideoAttributes,
  HTMLAudioAttributes,
  HTMLLinkAttributes,
  HTMLMetaAttributes,
  HTMLScriptAttributes,
  HTMLDialogAttributes,
  HTMLDetailsAttributes,
  HTMLProgressAttributes,
  HTMLMeterAttributes,
  HTMLTableAttributes,
  HTMLOlAttributes,
  HTMLLiAttributes,
} from './jsx-html.js';
export type {
  // SVG typing
  SVGAttributes, SVGCoreAttributes, SVGPresentationAttributes,
  SVGConditionalProcessingAttributes, SVGLength, SVGPaint,
  SVGElementAttributeMap,
  // Containers
  SVGSVGAttributes, SVGGAttributes, SVGDefsAttributes, SVGSymbolAttributes,
  SVGUseAttributes, SVGSwitchAttributes, SVGForeignObjectAttributes, SVGViewAttributes,
  // Shapes
  SVGCircleAttributes, SVGEllipseAttributes, SVGRectAttributes, SVGLineAttributes,
  SVGPolylineAttributes, SVGPolygonAttributes, SVGPathAttributes,
  // Text
  SVGTextAttributes, SVGTSpanAttributes, SVGTextPathAttributes,
  SVGTitleAttributes, SVGDescAttributes, SVGMetadataAttributes,
  // Image / anchor
  SVGImageAttributes, SVGAnchorAttributes,
  // Gradients / paint servers
  SVGLinearGradientAttributes, SVGRadialGradientAttributes, SVGStopAttributes, SVGPatternAttributes,
  // Clip / mask / marker
  SVGClipPathAttributes, SVGMaskAttributes, SVGMarkerAttributes,
  // Filter container + primitives
  SVGFilterAttributes, SVGFilterPrimitiveAttributes,
  SVGFEGaussianBlurAttributes, SVGFEOffsetAttributes, SVGFEFloodAttributes,
  SVGFEBlendAttributes, SVGFEColorMatrixAttributes, SVGFEComposeAttributes,
  SVGFEMorphologyAttributes, SVGFEMergeAttributes, SVGFEMergeNodeAttributes,
  SVGFEDropShadowAttributes, SVGFETurbulenceAttributes, SVGFEDisplacementMapAttributes,
  SVGFEConvolveMatrixAttributes, SVGFEComponentTransferAttributes, SVGFEFuncAttributes,
  SVGFEDiffuseLightingAttributes, SVGFESpecularLightingAttributes,
  SVGFEDistantLightAttributes, SVGFEPointLightAttributes, SVGFESpotLightAttributes,
  SVGFEImageAttributes, SVGFETileAttributes,
  // SMIL animation
  SVGAnimationAttributes, SVGAnimateAttributes, SVGAnimateTransformAttributes,
  SVGAnimateMotionAttributes, SVGSetAttributes, SVGMPathAttributes,
} from './jsx-svg.js';

// ─── TypeScript JSX namespace ───────────────────────────────────────────────
// With `jsxImportSource: "@flint/core"`, TypeScript reads the JSX namespace
// from this file. We expose a single `IntrinsicElements` map that unions
// standard HTML tag types with Flint Custom Element registrations.

import type { HTMLElementAttributeMap } from './jsx-html.js';
import type { SVGElementAttributeMap } from './jsx-svg.js';
import type { CustomElements, FlintProps } from './jsx-flint.js';
export type { JSXNode } from './jsx-types.js';

/**
 * Props of any intrinsic JSX element. Use this to write reusable component
 * wrappers over native tags while preserving all attribute/event typing.
 *
 * ```ts
 * import type { ComponentProps } from '@flint/core';
 *
 * interface ButtonProps extends ComponentProps<'button'> {
 *   variant?: 'primary' | 'secondary';
 *   size?: 'sm' | 'md' | 'lg';
 * }
 *
 * const Button = (props: ButtonProps) => {
 *   const [local, rest] = splitProps(props, ['variant', 'size']);
 *   return <button class={() => `btn btn-${local.variant} btn-${local.size}`} {...rest} />;
 * };
 *
 * // All native button attrs typecheck:
 * <Button type="submit" disabled variant="primary" onClick={...}>Save</Button>
 * ```
 *
 * For Flint Custom Element classes registered in `CustomElements`, this
 * type resolves to the same `FlintProps<C>` shape that `<my-card>` JSX
 * usage would get.
 */
export type ComponentProps<K extends keyof JSX.IntrinsicElements> = JSX.IntrinsicElements[K];

/** Re-export so users can annotate `children?: Children` directly. */
export type Children = JSXChild;

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace JSX {
  export type Element = JSXNode;

  export interface ElementChildrenAttribute {
    children: object;
  }

  /**
   * Attributes TypeScript merges into EVERY JSX element's prop type — both
   * intrinsic tags (`<div>`) and components (`<MyCard>`). We use it solely
   * for `key`: a list-reconciliation hint that's universally accepted on
   * any JSX element regardless of whether the consuming component declares
   * it. The compiler strips it out (not forwarded as a real prop) — it
   * exists purely as a marker for `<For>`/`<Index>` keying contexts.
   *
   * Mirrors React's `IntrinsicAttributes.key` typing trick.
   */
  export interface IntrinsicAttributes {
    key?: unknown;
  }

  /**
   * The set of tag names valid as JSX intrinsic elements. Known HTML tags
   * from HTMLElementAttributeMap union'd with the user's Custom Element
   * registrations (extended via `declare module '@flint/core/jsx-runtime'`).
   *
   * Unknown tags (SVG, ad-hoc custom elements not yet registered) will fail
   * to compile — register them by extending `CustomElements`:
   *
   *   declare module '@flint/core/jsx-runtime' {
   *     interface CustomElements {
   *       'my-card': MyCard;
   *     }
   *   }
   *
   * For unmodeled custom elements you can also add a string-keyed entry
   * with `unknown` as the class to bypass typechecking:
   *
   *   declare module '@flint/core/jsx-runtime' {
   *     interface CustomElements {
   *       'svg': SVGElement;     // typed as SVG element
   *       'untyped-tag': unknown; // accepts any props
   *     }
   *   }
   */
  export type IntrinsicElements =
    & HTMLElementAttributeMap
    & SVGElementAttributeMap
    & { [K in keyof CustomElements]: FlintProps<CustomElements[K]> };

  /**
   * How TypeScript derives props for `<UpperCase />` elements in JSX. By
   * default it uses the second type-arg (P) which TypeScript fills in for
   * function-components and React-style class components. We override for
   * **Flint component classes** — when `Tag` is a class with `input()`
   * fields, we extract a `FlintProps<InstanceType>` shape so `<MyCard
   * title={x} count={5}/>` validates the same way `<my-card>` does via the
   * kebab IntrinsicElements path.
   *
   * Function-components (Show, For, user functions) fall through to `P`
   * — TypeScript already takes their props from the function signature.
   *
   *     class MyCard extends FlintElement {
   *       title = input<string>('hi');
   *       count = input.required<number>();
   *     }
   *     <MyCard title="ok" count={5} />     // ✓
   *     <MyCard title={42}/>                // TS error: title expects string
   *     <MyCard count={5} />                // ✓
   *     <MyCard title="ok" />               // TS error: count is required
   */
  export type LibraryManagedAttributes<C, P> =
    C extends abstract new (...args: never[]) => infer Inst
      ? FlintProps<Inst>
      : P;
}
