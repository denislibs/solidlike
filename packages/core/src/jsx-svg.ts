/**
 * SVG element types for JSX.
 *
 * Mirrors the design of `jsx-html.ts`:
 *  - every prop is `Bindable<T>` so `<circle r={radiusSignal} />` typechecks;
 *  - shared presentation/core/event attributes live in interfaces that
 *    individual element types extend;
 *  - the final `SVGElementAttributeMap` maps tag names → typed attrs and is
 *    union'd into `JSX.IntrinsicElements` in jsx-runtime.ts.
 *
 * Runtime side (jsx-mount.ts) opens the SVG namespace whenever it sees the
 * `<svg>` (or `<math>`) tag, so children automatically mount via
 * `createElementNS` — no per-tag opt-in needed.
 *
 * Coverage is "what real apps actually use": shapes, text, gradients, filters,
 * declarative SMIL animation, and the structural containers. Uncommon legacy
 * elements (font-face, glyph, etc.) and the long tail of CSS-equivalent
 * presentation attributes are intentionally not modelled — pass them through
 * `attr:foo=...` if you need them.
 */

import type { Bindable, AriaAttributes, DOMEventHandlers, RefHandler } from './jsx-html.js';

// ─── Shared groups ──────────────────────────────────────────────────────────

/** Core attributes valid on every SVG element. */
export interface SVGCoreAttributes<E extends Element = SVGElement>
  extends AriaAttributes,
          DOMEventHandlers<E> {
  id?: Bindable<string>;
  class?: Bindable<string>;
  className?: Bindable<string>;
  style?: Bindable<string>;
  lang?: Bindable<string>;
  tabIndex?: Bindable<number>;
  'xml:base'?: Bindable<string>;
  'xml:lang'?: Bindable<string>;
  'xml:space'?: Bindable<'default' | 'preserve'>;

  // Flint-specific
  ref?: RefHandler<E>;
  key?: string | number;
  children?: unknown;

  // Escape hatches
  [dataAttr: `data-${string}`]: Bindable<string | number | boolean> | undefined;
  [attrOverride: `attr:${string}`]: unknown;
  [propOverride: `prop:${string}`]: unknown;
}

/** Conditional processing attributes (test attributes on <switch>). */
export interface SVGConditionalProcessingAttributes {
  requiredExtensions?: Bindable<string>;
  systemLanguage?: Bindable<string>;
}

/** Common length/coordinate type — SVG accepts numbers (user units) and
 *  strings with units like `'12px'`, `'50%'`. */
export type SVGLength = Bindable<number | string>;

/** `paint` server value: a colour, `none`, `currentColor`, or a `url(#id)` ref. */
export type SVGPaint = Bindable<string | 'none' | 'currentColor'>;

/** Presentation attributes — these are valid on most graphics elements and
 *  also work as CSS properties. Modelled as attribute names (kebab-case) since
 *  the SVG spec uses kebab-case attribute names. */
export interface SVGPresentationAttributes {
  // Fill
  fill?: SVGPaint;
  'fill-opacity'?: Bindable<number | string>;
  'fill-rule'?: Bindable<'nonzero' | 'evenodd' | 'inherit'>;

  // Stroke
  stroke?: SVGPaint;
  'stroke-width'?: SVGLength;
  'stroke-opacity'?: Bindable<number | string>;
  'stroke-linecap'?: Bindable<'butt' | 'round' | 'square' | 'inherit'>;
  'stroke-linejoin'?: Bindable<'miter' | 'round' | 'bevel' | 'arcs' | 'miter-clip' | 'inherit'>;
  'stroke-miterlimit'?: Bindable<number | string>;
  'stroke-dasharray'?: Bindable<string | number>;
  'stroke-dashoffset'?: Bindable<string | number>;

  // Opacity / visibility
  opacity?: Bindable<number | string>;
  visibility?: Bindable<'visible' | 'hidden' | 'collapse' | 'inherit'>;
  display?: Bindable<string>;
  'pointer-events'?: Bindable<
    'bounding-box' | 'visiblePainted' | 'visibleFill' | 'visibleStroke' | 'visible'
    | 'painted' | 'fill' | 'stroke' | 'all' | 'none' | 'inherit'
  >;

  // Color
  color?: Bindable<string>;
  'color-interpolation'?: Bindable<'auto' | 'sRGB' | 'linearRGB' | 'inherit'>;
  'color-interpolation-filters'?: Bindable<'auto' | 'sRGB' | 'linearRGB' | 'inherit'>;
  'color-rendering'?: Bindable<'auto' | 'optimizeSpeed' | 'optimizeQuality' | 'inherit'>;

  // Text
  'font-family'?: Bindable<string>;
  'font-size'?: SVGLength;
  'font-size-adjust'?: Bindable<number | string>;
  'font-stretch'?: Bindable<string>;
  'font-style'?: Bindable<'normal' | 'italic' | 'oblique' | 'inherit'>;
  'font-variant'?: Bindable<string>;
  'font-weight'?: Bindable<number | string>;
  'text-anchor'?: Bindable<'start' | 'middle' | 'end' | 'inherit'>;
  'text-decoration'?: Bindable<string>;
  'text-rendering'?: Bindable<'auto' | 'optimizeSpeed' | 'optimizeLegibility' | 'geometricPrecision' | 'inherit'>;
  'dominant-baseline'?: Bindable<string>;
  'alignment-baseline'?: Bindable<string>;
  'baseline-shift'?: Bindable<string>;
  'letter-spacing'?: SVGLength;
  'word-spacing'?: SVGLength;
  direction?: Bindable<'ltr' | 'rtl' | 'inherit'>;
  'unicode-bidi'?: Bindable<string>;
  'writing-mode'?: Bindable<string>;
  kerning?: Bindable<string>;

  // Painting / shape rendering
  'shape-rendering'?: Bindable<'auto' | 'optimizeSpeed' | 'crispEdges' | 'geometricPrecision' | 'inherit'>;
  'image-rendering'?: Bindable<'auto' | 'optimizeSpeed' | 'optimizeQuality' | 'inherit'>;
  'paint-order'?: Bindable<string>;
  'vector-effect'?: Bindable<'none' | 'non-scaling-stroke' | 'non-scaling-size' | 'non-rotation' | 'fixed-position'>;

  // Marker references
  'marker-start'?: Bindable<string>;
  'marker-mid'?: Bindable<string>;
  'marker-end'?: Bindable<string>;

  // Masking / clipping / filtering
  mask?: Bindable<string>;
  'clip-path'?: Bindable<string>;
  'clip-rule'?: Bindable<'nonzero' | 'evenodd' | 'inherit'>;
  filter?: Bindable<string>;

  // Stops & lighting
  'stop-color'?: Bindable<string>;
  'stop-opacity'?: Bindable<number | string>;
  'flood-color'?: Bindable<string>;
  'flood-opacity'?: Bindable<number | string>;
  'lighting-color'?: Bindable<string>;

  // Cursor / overflow
  cursor?: Bindable<string>;
  overflow?: Bindable<'visible' | 'hidden' | 'scroll' | 'auto' | 'inherit'>;
}

/** Base for any SVG element — combines core + presentation. */
export interface SVGAttributes<E extends Element = SVGElement>
  extends SVGCoreAttributes<E>,
          SVGPresentationAttributes {
  // Transforms apply to nearly every element.
  transform?: Bindable<string>;
  'transform-origin'?: Bindable<string>;
}

// ─── Containers ─────────────────────────────────────────────────────────────

export interface SVGSVGAttributes extends SVGAttributes<SVGSVGElement> {
  // Viewport
  width?: SVGLength;
  height?: SVGLength;
  x?: SVGLength;
  y?: SVGLength;
  viewBox?: Bindable<string>;
  preserveAspectRatio?: Bindable<string>;
  xmlns?: Bindable<string>;
  'xmlns:xlink'?: Bindable<string>;
  version?: Bindable<string>;
  zoomAndPan?: Bindable<'disable' | 'magnify'>;
}

export interface SVGGAttributes extends SVGAttributes<SVGGElement> {}

export interface SVGDefsAttributes extends SVGAttributes<SVGDefsElement> {}

export interface SVGSymbolAttributes extends SVGAttributes<SVGSymbolElement> {
  viewBox?: Bindable<string>;
  preserveAspectRatio?: Bindable<string>;
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  refX?: SVGLength;
  refY?: SVGLength;
}

export interface SVGUseAttributes extends SVGAttributes<SVGUseElement> {
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
}

export interface SVGSwitchAttributes
  extends SVGAttributes<SVGSwitchElement>, SVGConditionalProcessingAttributes {}

export interface SVGForeignObjectAttributes extends SVGAttributes<SVGForeignObjectElement> {
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
}

export interface SVGViewAttributes extends SVGAttributes<SVGViewElement> {
  viewBox?: Bindable<string>;
  preserveAspectRatio?: Bindable<string>;
  zoomAndPan?: Bindable<'disable' | 'magnify'>;
}

// ─── Shapes ─────────────────────────────────────────────────────────────────

export interface SVGCircleAttributes extends SVGAttributes<SVGCircleElement> {
  cx?: SVGLength;
  cy?: SVGLength;
  r?: SVGLength;
  pathLength?: Bindable<number>;
}

export interface SVGEllipseAttributes extends SVGAttributes<SVGEllipseElement> {
  cx?: SVGLength;
  cy?: SVGLength;
  rx?: SVGLength;
  ry?: SVGLength;
  pathLength?: Bindable<number>;
}

export interface SVGRectAttributes extends SVGAttributes<SVGRectElement> {
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  rx?: SVGLength;
  ry?: SVGLength;
  pathLength?: Bindable<number>;
}

export interface SVGLineAttributes extends SVGAttributes<SVGLineElement> {
  x1?: SVGLength;
  y1?: SVGLength;
  x2?: SVGLength;
  y2?: SVGLength;
  pathLength?: Bindable<number>;
}

export interface SVGPolylineAttributes extends SVGAttributes<SVGPolylineElement> {
  points?: Bindable<string>;
  pathLength?: Bindable<number>;
}

export interface SVGPolygonAttributes extends SVGAttributes<SVGPolygonElement> {
  points?: Bindable<string>;
  pathLength?: Bindable<number>;
}

export interface SVGPathAttributes extends SVGAttributes<SVGPathElement> {
  d?: Bindable<string>;
  pathLength?: Bindable<number>;
}

// ─── Text ───────────────────────────────────────────────────────────────────

export interface SVGTextAttributes extends SVGAttributes<SVGTextElement> {
  x?: Bindable<string | number>;
  y?: Bindable<string | number>;
  dx?: Bindable<string | number>;
  dy?: Bindable<string | number>;
  rotate?: Bindable<string | number>;
  textLength?: SVGLength;
  lengthAdjust?: Bindable<'spacing' | 'spacingAndGlyphs'>;
}

export interface SVGTSpanAttributes extends SVGAttributes<SVGTSpanElement> {
  x?: Bindable<string | number>;
  y?: Bindable<string | number>;
  dx?: Bindable<string | number>;
  dy?: Bindable<string | number>;
  rotate?: Bindable<string | number>;
  textLength?: SVGLength;
  lengthAdjust?: Bindable<'spacing' | 'spacingAndGlyphs'>;
}

export interface SVGTextPathAttributes extends SVGAttributes<SVGTextPathElement> {
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  startOffset?: SVGLength;
  method?: Bindable<'align' | 'stretch'>;
  spacing?: Bindable<'auto' | 'exact'>;
  side?: Bindable<'left' | 'right'>;
  textLength?: SVGLength;
  lengthAdjust?: Bindable<'spacing' | 'spacingAndGlyphs'>;
}

// ─── Metadata / non-rendered ────────────────────────────────────────────────

export interface SVGTitleAttributes extends SVGAttributes<SVGTitleElement> {}
export interface SVGDescAttributes extends SVGAttributes<SVGDescElement> {}
export interface SVGMetadataAttributes extends SVGAttributes<SVGMetadataElement> {}

// ─── Image / anchor ─────────────────────────────────────────────────────────

export interface SVGImageAttributes extends SVGAttributes<SVGImageElement> {
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  preserveAspectRatio?: Bindable<string>;
  crossorigin?: Bindable<'anonymous' | 'use-credentials'>;
}

export interface SVGAnchorAttributes extends SVGAttributes<SVGAElement> {
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  target?: Bindable<'_self' | '_blank' | '_parent' | '_top' | string>;
  download?: Bindable<string | boolean>;
  rel?: Bindable<string>;
  hreflang?: Bindable<string>;
  type?: Bindable<string>;
  referrerpolicy?: Bindable<string>;
}

// ─── Gradients & paint servers ──────────────────────────────────────────────

export interface SVGLinearGradientAttributes extends SVGAttributes<SVGLinearGradientElement> {
  x1?: SVGLength;
  y1?: SVGLength;
  x2?: SVGLength;
  y2?: SVGLength;
  gradientUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  gradientTransform?: Bindable<string>;
  spreadMethod?: Bindable<'pad' | 'reflect' | 'repeat'>;
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
}

export interface SVGRadialGradientAttributes extends SVGAttributes<SVGRadialGradientElement> {
  cx?: SVGLength;
  cy?: SVGLength;
  r?: SVGLength;
  fx?: SVGLength;
  fy?: SVGLength;
  fr?: SVGLength;
  gradientUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  gradientTransform?: Bindable<string>;
  spreadMethod?: Bindable<'pad' | 'reflect' | 'repeat'>;
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
}

export interface SVGStopAttributes extends SVGAttributes<SVGStopElement> {
  offset?: Bindable<number | string>;
}

export interface SVGPatternAttributes extends SVGAttributes<SVGPatternElement> {
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  patternUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  patternContentUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  patternTransform?: Bindable<string>;
  viewBox?: Bindable<string>;
  preserveAspectRatio?: Bindable<string>;
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
}

// ─── Clip / mask / marker ───────────────────────────────────────────────────

export interface SVGClipPathAttributes extends SVGAttributes<SVGClipPathElement> {
  clipPathUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
}

export interface SVGMaskAttributes extends SVGAttributes<SVGMaskElement> {
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  maskUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  maskContentUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
}

export interface SVGMarkerAttributes extends SVGAttributes<SVGMarkerElement> {
  markerUnits?: Bindable<'userSpaceOnUse' | 'strokeWidth'>;
  refX?: SVGLength;
  refY?: SVGLength;
  markerWidth?: SVGLength;
  markerHeight?: SVGLength;
  orient?: Bindable<'auto' | 'auto-start-reverse' | string | number>;
  viewBox?: Bindable<string>;
  preserveAspectRatio?: Bindable<string>;
}

// ─── Filter container ───────────────────────────────────────────────────────

export interface SVGFilterAttributes extends SVGAttributes<SVGFilterElement> {
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  filterUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  primitiveUnits?: Bindable<'userSpaceOnUse' | 'objectBoundingBox'>;
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  'color-interpolation-filters'?: Bindable<'auto' | 'sRGB' | 'linearRGB' | 'inherit'>;
}

/** Shared attributes for any filter primitive (`fe*`). */
export interface SVGFilterPrimitiveAttributes<E extends Element = SVGElement>
  extends SVGCoreAttributes<E> {
  x?: SVGLength;
  y?: SVGLength;
  width?: SVGLength;
  height?: SVGLength;
  result?: Bindable<string>;
  in?: Bindable<
    | 'SourceGraphic' | 'SourceAlpha' | 'BackgroundImage' | 'BackgroundAlpha'
    | 'FillPaint' | 'StrokePaint' | string
  >;
}

// ─── Filter primitives ──────────────────────────────────────────────────────

export interface SVGFEGaussianBlurAttributes extends SVGFilterPrimitiveAttributes<SVGFEGaussianBlurElement> {
  stdDeviation?: Bindable<string | number>;
  edgeMode?: Bindable<'duplicate' | 'wrap' | 'none'>;
}

export interface SVGFEOffsetAttributes extends SVGFilterPrimitiveAttributes<SVGFEOffsetElement> {
  dx?: Bindable<number | string>;
  dy?: Bindable<number | string>;
}

export interface SVGFEFloodAttributes extends SVGFilterPrimitiveAttributes<SVGFEFloodElement> {
  'flood-color'?: Bindable<string>;
  'flood-opacity'?: Bindable<number | string>;
}

export interface SVGFEBlendAttributes extends SVGFilterPrimitiveAttributes<SVGFEBlendElement> {
  in2?: Bindable<string>;
  mode?: Bindable<
    | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten'
    | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference'
    | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity'
  >;
}

export interface SVGFEColorMatrixAttributes extends SVGFilterPrimitiveAttributes<SVGFEColorMatrixElement> {
  type?: Bindable<'matrix' | 'saturate' | 'hueRotate' | 'luminanceToAlpha'>;
  values?: Bindable<string>;
}

export interface SVGFEComposeAttributes extends SVGFilterPrimitiveAttributes<SVGFECompositeElement> {
  in2?: Bindable<string>;
  operator?: Bindable<'over' | 'in' | 'out' | 'atop' | 'xor' | 'lighter' | 'arithmetic'>;
  k1?: Bindable<number | string>;
  k2?: Bindable<number | string>;
  k3?: Bindable<number | string>;
  k4?: Bindable<number | string>;
}

export interface SVGFEMorphologyAttributes extends SVGFilterPrimitiveAttributes<SVGFEMorphologyElement> {
  operator?: Bindable<'erode' | 'dilate'>;
  radius?: Bindable<number | string>;
}

export interface SVGFEMergeAttributes extends SVGFilterPrimitiveAttributes<SVGFEMergeElement> {}
export interface SVGFEMergeNodeAttributes extends SVGFilterPrimitiveAttributes<SVGFEMergeNodeElement> {}

export interface SVGFEDropShadowAttributes extends SVGFilterPrimitiveAttributes<SVGFEDropShadowElement> {
  dx?: Bindable<number | string>;
  dy?: Bindable<number | string>;
  stdDeviation?: Bindable<number | string>;
  'flood-color'?: Bindable<string>;
  'flood-opacity'?: Bindable<number | string>;
}

export interface SVGFETurbulenceAttributes extends SVGFilterPrimitiveAttributes<SVGFETurbulenceElement> {
  baseFrequency?: Bindable<number | string>;
  numOctaves?: Bindable<number>;
  seed?: Bindable<number>;
  stitchTiles?: Bindable<'stitch' | 'noStitch'>;
  type?: Bindable<'fractalNoise' | 'turbulence'>;
}

export interface SVGFEDisplacementMapAttributes extends SVGFilterPrimitiveAttributes<SVGFEDisplacementMapElement> {
  in2?: Bindable<string>;
  scale?: Bindable<number | string>;
  xChannelSelector?: Bindable<'R' | 'G' | 'B' | 'A'>;
  yChannelSelector?: Bindable<'R' | 'G' | 'B' | 'A'>;
}

export interface SVGFEConvolveMatrixAttributes extends SVGFilterPrimitiveAttributes<SVGFEConvolveMatrixElement> {
  order?: Bindable<number | string>;
  kernelMatrix?: Bindable<string>;
  divisor?: Bindable<number>;
  bias?: Bindable<number>;
  targetX?: Bindable<number>;
  targetY?: Bindable<number>;
  edgeMode?: Bindable<'duplicate' | 'wrap' | 'none'>;
  preserveAlpha?: Bindable<boolean | 'true' | 'false'>;
}

export interface SVGFEComponentTransferAttributes
  extends SVGFilterPrimitiveAttributes<SVGFEComponentTransferElement> {}

/** Shared base for feFuncR/G/B/A. */
export interface SVGFEFuncAttributes<E extends Element>
  extends SVGCoreAttributes<E> {
  type?: Bindable<'identity' | 'table' | 'discrete' | 'linear' | 'gamma'>;
  tableValues?: Bindable<string>;
  slope?: Bindable<number | string>;
  intercept?: Bindable<number | string>;
  amplitude?: Bindable<number | string>;
  exponent?: Bindable<number | string>;
  offset?: Bindable<number | string>;
}

export interface SVGFEDiffuseLightingAttributes
  extends SVGFilterPrimitiveAttributes<SVGFEDiffuseLightingElement> {
  surfaceScale?: Bindable<number | string>;
  diffuseConstant?: Bindable<number | string>;
  'lighting-color'?: Bindable<string>;
  kernelUnitLength?: Bindable<number | string>;
}

export interface SVGFESpecularLightingAttributes
  extends SVGFilterPrimitiveAttributes<SVGFESpecularLightingElement> {
  surfaceScale?: Bindable<number | string>;
  specularConstant?: Bindable<number | string>;
  specularExponent?: Bindable<number | string>;
  'lighting-color'?: Bindable<string>;
  kernelUnitLength?: Bindable<number | string>;
}

export interface SVGFEDistantLightAttributes extends SVGCoreAttributes<SVGFEDistantLightElement> {
  azimuth?: Bindable<number | string>;
  elevation?: Bindable<number | string>;
}

export interface SVGFEPointLightAttributes extends SVGCoreAttributes<SVGFEPointLightElement> {
  x?: Bindable<number | string>;
  y?: Bindable<number | string>;
  z?: Bindable<number | string>;
}

export interface SVGFESpotLightAttributes extends SVGCoreAttributes<SVGFESpotLightElement> {
  x?: Bindable<number | string>;
  y?: Bindable<number | string>;
  z?: Bindable<number | string>;
  pointsAtX?: Bindable<number | string>;
  pointsAtY?: Bindable<number | string>;
  pointsAtZ?: Bindable<number | string>;
  specularExponent?: Bindable<number | string>;
  limitingConeAngle?: Bindable<number | string>;
}

export interface SVGFEImageAttributes extends SVGFilterPrimitiveAttributes<SVGFEImageElement> {
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  preserveAspectRatio?: Bindable<string>;
  crossorigin?: Bindable<'anonymous' | 'use-credentials'>;
}

export interface SVGFETileAttributes extends SVGFilterPrimitiveAttributes<SVGFETileElement> {}

// ─── Animation (SMIL) ───────────────────────────────────────────────────────

/** Shared attributes for SMIL animation elements. */
export interface SVGAnimationAttributes<E extends Element = SVGElement>
  extends SVGCoreAttributes<E> {
  // Target
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
  attributeName?: Bindable<string>;
  attributeType?: Bindable<'CSS' | 'XML' | 'auto'>;

  // Timing
  begin?: Bindable<string>;
  end?: Bindable<string>;
  dur?: Bindable<string>;
  min?: Bindable<string>;
  max?: Bindable<string>;
  restart?: Bindable<'always' | 'whenNotActive' | 'never'>;
  repeatCount?: Bindable<number | 'indefinite'>;
  repeatDur?: Bindable<string>;
  fill?: Bindable<'freeze' | 'remove'>;

  // Value animation
  calcMode?: Bindable<'discrete' | 'linear' | 'paced' | 'spline'>;
  values?: Bindable<string>;
  keyTimes?: Bindable<string>;
  keySplines?: Bindable<string>;
  from?: Bindable<string | number>;
  to?: Bindable<string | number>;
  by?: Bindable<string | number>;

  // Composite
  additive?: Bindable<'replace' | 'sum'>;
  accumulate?: Bindable<'none' | 'sum'>;
}

export interface SVGAnimateAttributes extends SVGAnimationAttributes<SVGAnimateElement> {}

export interface SVGAnimateTransformAttributes extends SVGAnimationAttributes<SVGAnimateTransformElement> {
  type?: Bindable<'translate' | 'scale' | 'rotate' | 'skewX' | 'skewY'>;
}

export interface SVGAnimateMotionAttributes extends SVGAnimationAttributes<SVGAnimateMotionElement> {
  path?: Bindable<string>;
  keyPoints?: Bindable<string>;
  rotate?: Bindable<'auto' | 'auto-reverse' | number | string>;
  origin?: Bindable<'default'>;
}

export interface SVGSetAttributes extends SVGAnimationAttributes<SVGSetElement> {
  to?: Bindable<string | number>;
}

export interface SVGMPathAttributes extends SVGCoreAttributes<SVGMPathElement> {
  href?: Bindable<string>;
  'xlink:href'?: Bindable<string>;
}

// ─── Final element map ──────────────────────────────────────────────────────

export interface SVGElementAttributeMap {
  // Container / structure
  svg: SVGSVGAttributes;
  g: SVGGAttributes;
  defs: SVGDefsAttributes;
  symbol: SVGSymbolAttributes;
  use: SVGUseAttributes;
  switch: SVGSwitchAttributes;
  foreignObject: SVGForeignObjectAttributes;
  view: SVGViewAttributes;

  // Shapes
  circle: SVGCircleAttributes;
  ellipse: SVGEllipseAttributes;
  rect: SVGRectAttributes;
  line: SVGLineAttributes;
  polyline: SVGPolylineAttributes;
  polygon: SVGPolygonAttributes;
  path: SVGPathAttributes;

  // Text
  text: SVGTextAttributes;
  tspan: SVGTSpanAttributes;
  textPath: SVGTextPathAttributes;

  // Metadata
  // NB: `title` is also an HTML tag. SVG's `<title>` lives inside `<svg>`,
  // and our runtime opens the SVG namespace for everything inside; the type
  // here intersects with the HTML one in jsx-html.ts when union'd — that's
  // intentional and gives both attribute sets to autocomplete.
  desc: SVGDescAttributes;
  metadata: SVGMetadataAttributes;

  // Painting / paint servers
  linearGradient: SVGLinearGradientAttributes;
  radialGradient: SVGRadialGradientAttributes;
  stop: SVGStopAttributes;
  pattern: SVGPatternAttributes;

  // Clip / mask / marker
  clipPath: SVGClipPathAttributes;
  mask: SVGMaskAttributes;
  marker: SVGMarkerAttributes;

  // Image
  image: SVGImageAttributes;

  // Filter container
  filter: SVGFilterAttributes;

  // Filter primitives
  feGaussianBlur: SVGFEGaussianBlurAttributes;
  feOffset: SVGFEOffsetAttributes;
  feFlood: SVGFEFloodAttributes;
  feBlend: SVGFEBlendAttributes;
  feColorMatrix: SVGFEColorMatrixAttributes;
  feComposite: SVGFEComposeAttributes;
  feMorphology: SVGFEMorphologyAttributes;
  feMerge: SVGFEMergeAttributes;
  feMergeNode: SVGFEMergeNodeAttributes;
  feDropShadow: SVGFEDropShadowAttributes;
  feTurbulence: SVGFETurbulenceAttributes;
  feDisplacementMap: SVGFEDisplacementMapAttributes;
  feConvolveMatrix: SVGFEConvolveMatrixAttributes;
  feComponentTransfer: SVGFEComponentTransferAttributes;
  feFuncR: SVGFEFuncAttributes<SVGFEFuncRElement>;
  feFuncG: SVGFEFuncAttributes<SVGFEFuncGElement>;
  feFuncB: SVGFEFuncAttributes<SVGFEFuncBElement>;
  feFuncA: SVGFEFuncAttributes<SVGFEFuncAElement>;
  feDiffuseLighting: SVGFEDiffuseLightingAttributes;
  feSpecularLighting: SVGFESpecularLightingAttributes;
  feDistantLight: SVGFEDistantLightAttributes;
  fePointLight: SVGFEPointLightAttributes;
  feSpotLight: SVGFESpotLightAttributes;
  feImage: SVGFEImageAttributes;
  feTile: SVGFETileAttributes;

  // Animation (SMIL)
  animate: SVGAnimateAttributes;
  animateTransform: SVGAnimateTransformAttributes;
  animateMotion: SVGAnimateMotionAttributes;
  set: SVGSetAttributes;
  mpath: SVGMPathAttributes;
}
