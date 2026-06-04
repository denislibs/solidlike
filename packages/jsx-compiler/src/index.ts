/**
 * @flint/jsx-compiler — JSX → @flint/dom-runtime imperative calls.
 *
 * Architecture: parse via @swc/core (Rust, fast), walk JSX subtrees, emit
 * span-based edits. Replace in reverse order so spans stay valid.
 *
 * Compiles ONLY lowercase / kebab-case JSX tags. PascalCase tags are wrapped
 * as `_$createComponent(Tag, props)`. Fragments compile to arrays.
 *
 * Out of scope for v0:
 *   - SVG namespace (TODO)
 *   - {...spread}        (TODO)
 *   - JSX inside non-compilable parents (left as a single hole) — same
 *     pragma as our existing jsx-template-precompile
 *
 * The compiler is a pure function: `compile(source, options) → { code, transformed }`.
 * No build-tool dependencies. Wrap from a vite plugin / babel plugin as needed.
 */
import { parseSync } from '@swc/core';
import MagicString from 'magic-string';

const HELPER_IMPORT = '@flint/dom-runtime';
const LOCAL = {
  template: '_$t',
  insert: '_$i',
  effect: '_$e',
  className: '_$c',
  setAttr: '_$a',
  setAttrNS: '_$ans',
  setProp: '_$p',
  setBool: '_$b',
  style: '_$s',
  styleProp: '_$sp',
  classList: '_$cl',
  on: '_$on',
  ref: '_$ref',
  use: '_$use',
  spread: '_$spread',
  mapArray: '_$ma',
  createComponent: '_$cc',
  delegateEvents: '_$de',
  mergeProps: '_$mp',
};

const NATIVE_DOM_EVENTS = new Set([
  'click', 'dblclick', 'mousedown', 'mouseup', 'mousemove', 'mouseenter', 'mouseleave',
  'mouseover', 'mouseout', 'contextmenu', 'wheel',
  'keydown', 'keyup', 'keypress',
  'input', 'change', 'submit', 'reset', 'invalid',
  'focus', 'blur', 'focusin', 'focusout',
  'pointerdown', 'pointerup', 'pointermove', 'pointerenter', 'pointerleave',
  'pointerover', 'pointerout', 'pointercancel',
  'touchstart', 'touchend', 'touchmove', 'touchcancel',
  'drag', 'dragstart', 'dragend', 'dragenter', 'dragleave', 'dragover', 'drop',
  'scroll', 'load', 'error',
  'animationstart', 'animationend', 'animationiteration',
  'transitionstart', 'transitionend',
  'play', 'pause', 'ended',
  'copy', 'cut', 'paste',
]);

/**
 * Events delegated to the document via `_$delegateEvents`. ONE listener at
 * the document root walks up from `e.target` looking for `$$<event>` props
 * on ancestors — N item-level handlers become 1 actual addEventListener,
 * which is a meaningful win on hot lists.
 *
 * Mirrors Solid's DelegatedEvents set. Events absent here go through the
 * normal `addEventListener` path:
 *   - `focus`, `blur` don't bubble (would need capture phase + retarget)
 *   - `scroll`, `wheel`, animation/transition events don't reliably bubble
 *   - Anything we'd want to listen for on `window` or `document` directly
 */
const DELEGATED_EVENTS = new Set([
  'beforeinput', 'click', 'dblclick', 'contextmenu', 'focusin', 'focusout',
  'input', 'change', 'keydown', 'keyup', 'mousedown', 'mousemove', 'mouseout',
  'mouseover', 'mouseup', 'pointerdown', 'pointermove', 'pointerout',
  'pointerover', 'pointerup', 'touchend', 'touchmove', 'touchstart',
]);

const HTML_VOID = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const BOOLEAN_ATTRS = new Set([
  'disabled', 'checked', 'readonly', 'required', 'multiple', 'selected', 'open',
  'hidden', 'autofocus', 'autoplay', 'controls', 'loop', 'muted', 'reversed',
  'allowfullscreen', 'default', 'defer', 'async', 'novalidate', 'formnovalidate',
  'inert', 'ismap', 'itemscope', 'nomodule',
]);

// Property-only DOM attributes (must use `el.X = …`, not setAttribute)
const PROPERTY_ATTRS = new Set([
  'value', 'checked', 'selected', 'innerHTML', 'textContent',
]);

/**
 * React-style aliases. Authors writing JSX from React/Preact background expect
 * these names; we map them to standard HTML at compile time so authors don't
 * need to learn Flint-specific conventions. Subset of dom-expressions Aliases.
 */
const PROP_ALIASES = new Map<string, string>([
  ['className', 'class'],
  ['htmlFor', 'for'],
]);

/**
 * Lowercase HTML attribute → camelCase property name mapping, scoped to
 * specific tag names (uppercase). For these attributes, writing as an HTML
 * attribute does NOT reflect to the JS property the user actually wants —
 * `<input readonly={true}/>` setAttribute would only round-trip via the
 * "readonly" attribute, while `el.readOnly` (the property) is what page
 * scripts read. Solid ships an identical table (`PropAliases` in
 * dom-expressions/constants.js) — we mirror it line for line.
 *
 * Format: `lowercaseAttrName → { property: camelCaseName, tags: Set<TAGNAME> }`.
 * Tags-set restricts the rewrite — `formnovalidate` only triggers on BUTTON
 * and INPUT (not random elements). Without the scope check, we'd
 * mis-route e.g. a custom element's `readonly` attribute as a property.
 */
interface PropertyAliasEntry {
  property: string;        // camelCase property name (el[property] = value)
  tags?: Set<string>;      // uppercase tag names; undefined = ALL tags
}
const PROPERTY_ALIASES: Record<string, PropertyAliasEntry> = {
  // Global — apply on any element.
  'class': { property: 'className' },                        // <div class={x}/> → el.className = x

  // Form-scoped boolean / camelCase properties.
  novalidate:        { property: 'noValidate',        tags: new Set(['FORM']) },
  formnovalidate:    { property: 'formNoValidate',    tags: new Set(['BUTTON', 'INPUT']) },
  readonly:          { property: 'readOnly',          tags: new Set(['INPUT', 'TEXTAREA']) },
  defaultchecked:    { property: 'defaultChecked',    tags: new Set(['INPUT']) },
  defaultselected:   { property: 'defaultSelected',   tags: new Set(['OPTION']) },
  defaultmuted:      { property: 'defaultMuted',      tags: new Set(['AUDIO', 'VIDEO']) },
  defaultplaybackrate: { property: 'defaultPlaybackRate', tags: new Set(['AUDIO', 'VIDEO']) },
  formenctype:       { property: 'formEnctype',       tags: new Set(['BUTTON', 'INPUT']) },
  formmethod:        { property: 'formMethod',        tags: new Set(['BUTTON', 'INPUT']) },
  formaction:        { property: 'formAction',        tags: new Set(['BUTTON', 'INPUT']) },
  formtarget:        { property: 'formTarget',        tags: new Set(['BUTTON', 'INPUT']) },
  acceptcharset:     { property: 'acceptCharset',     tags: new Set(['FORM']) },
  accesskey:         { property: 'accessKey' },              // any focusable
  autocapitalize:    { property: 'autocapitalize' },
  autocomplete:      { property: 'autocomplete' },

  // Media / embedded content.
  playsinline:       { property: 'playsInline',       tags: new Set(['VIDEO']) },
  ismap:             { property: 'isMap',             tags: new Set(['IMG']) },
  usemap:            { property: 'useMap',            tags: new Set(['IMG', 'OBJECT']) },
  crossorigin:       { property: 'crossOrigin',       tags: new Set(['IMG', 'AUDIO', 'VIDEO', 'LINK', 'SCRIPT']) },
  referrerpolicy:    { property: 'referrerPolicy',    tags: new Set(['A', 'AREA', 'IFRAME', 'IMG', 'LINK', 'SCRIPT']) },
  preservesaspectratio: { property: 'preserveAspectRatio', tags: new Set(['IMG']) },
  imagesizes:        { property: 'imageSizes',        tags: new Set(['LINK']) },
  imagesrcset:       { property: 'imageSrcset',       tags: new Set(['LINK']) },
  hreflang:          { property: 'hreflang',          tags: new Set(['A', 'AREA', 'LINK']) },

  // Iframe / embed.
  adauctionheaders:  { property: 'adAuctionHeaders',  tags: new Set(['IFRAME']) },
  allowfullscreen:   { property: 'allowFullscreen',   tags: new Set(['IFRAME']) },
  allowpaymentrequest: { property: 'allowPaymentRequest', tags: new Set(['IFRAME']) },
  browsingtopics:    { property: 'browsingTopics',    tags: new Set(['IMG']) },

  // Script / module.
  nomodule:          { property: 'noModule',          tags: new Set(['SCRIPT']) },

  // Tabular.
  colspan:           { property: 'colSpan',           tags: new Set(['TD', 'TH']) },
  rowspan:           { property: 'rowSpan',           tags: new Set(['TD', 'TH']) },

  // Editing / input.
  contenteditable:   { property: 'contentEditable' },
  enterkeyhint:      { property: 'enterKeyHint' },
  inputmode:         { property: 'inputMode' },
  spellcheck:        { property: 'spellcheck' },
  tabindex:          { property: 'tabIndex' },

  // Maxlength/minlength variants (already work via attribute, but property form
  // takes a number and rejects invalid strings — more strict).
  maxlength:         { property: 'maxLength',         tags: new Set(['INPUT', 'TEXTAREA']) },
  minlength:         { property: 'minLength',         tags: new Set(['INPUT', 'TEXTAREA']) },

  // Frame / scroll behaviour.
  srcdoc:            { property: 'srcdoc',            tags: new Set(['IFRAME']) },
  srclang:           { property: 'srclang',           tags: new Set(['TRACK']) },
};

/** Check if `attrName` should rewrite to a property on `tagName` (uppercased). */
function getPropertyAlias(attrName: string, tagName: string): string | undefined {
  const entry = PROPERTY_ALIASES[attrName];
  if (!entry) return undefined;
  if (!entry.tags) return entry.property;      // global alias
  return entry.tags.has(tagName.toUpperCase()) ? entry.property : undefined;
}

/**
 * SVG tag names — mixed case included (`linearGradient`, `foreignObject`,
 * `feGaussianBlur`...). Used to opt out of PascalCase = component check
 * when inside an SVG context.
 */
const SVG_ELEMENTS = new Set([
  'svg', 'animate', 'animateMotion', 'animateTransform', 'circle', 'clipPath',
  'defs', 'desc', 'ellipse', 'feBlend', 'feColorMatrix', 'feComponentTransfer',
  'feComposite', 'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap',
  'feDistantLight', 'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG',
  'feFuncR', 'feGaussianBlur', 'feImage', 'feMerge', 'feMergeNode',
  'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting',
  'feSpotLight', 'feTile', 'feTurbulence', 'filter', 'foreignObject', 'g',
  'image', 'line', 'linearGradient', 'marker', 'mask', 'metadata', 'mpath',
  'path', 'pattern', 'polygon', 'polyline', 'radialGradient', 'rect', 'set',
  'stop', 'switch', 'symbol', 'text', 'textPath', 'tspan', 'use', 'view',
]);

/** SVG attributes that need `setAttributeNS` with xlink namespace. */
const XLINK_NS = 'http://www.w3.org/1999/xlink';
function isXlinkAttr(name: string): boolean {
  return name.startsWith('xlink:');
}

export interface CompileOptions {
  module?: string;     // default '@flint/dom-runtime'
  filename?: string;   // for error messages and source maps later
}

export interface CompileResult {
  code: string;
  transformed: boolean;
  /** v3 source map. Only present when `transformed === true` AND `filename`
   *  was supplied. Bytes-to-chars mapping is done internally — positions
   *  reported are JS char positions in the original source. */
  map?: string;
}

interface Edit {
  start: number;
  end: number;
  replacement: string;
}

interface CompileCtx {
  source: string;
  edits: Edit[];
  /** key = isSvgFlag + '\0' + html. Maps to generated tmpl variable name. */
  templates: Map<string, string>;
  /** tmplName → metadata for the emit phase. */
  templateMeta: Map<string, { html: string; isSvg: boolean }>;
  helpersUsed: Set<keyof typeof LOCAL>;
  /** Event names attached via delegation in this module — accumulated to
   *  emit one hoisted `_$delegateEvents(['click', ...])` call at module top. */
  delegatedEvents: Set<string>;
  freshId: number;
  module: string;
  /**
   * SWC accumulates byte positions across parseSync calls in a single
   * process. Subtract this base from any SWC span to get a byte-relative
   * offset within this source.
   */
  spanBase: number;
  /**
   * Map from UTF-8 byte index → JavaScript char index. SWC reports
   * positions in bytes; we need to slice strings by chars. The map covers
   * `[0 .. Buffer.byteLength(source)]` inclusive so end-positions work too.
   */
  byteToChar: Uint32Array;
}

/** Convert an SWC byte-position (after subtracting spanBase) to a char index. */
function b2c(ctx: CompileCtx, swcPos: number): number {
  return ctx.byteToChar[swcPos - ctx.spanBase] ?? 0;
}

function utf8ByteLength(source: string): number {
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xD800 && code <= 0xDBFF) { bytes += 4; i++; /* skip low surrogate */ }
    else bytes += 3;
  }
  return bytes;
}

function buildByteToCharMap(source: string): Uint32Array {
  const map = new Uint32Array(utf8ByteLength(source) + 1);
  let bytePos = 0;
  for (let i = 0; i < source.length; i++) {
    map[bytePos] = i;
    const code = source.charCodeAt(i);
    if (code < 0x80) {
      bytePos += 1;
    } else if (code < 0x800) {
      bytePos += 2;
    } else if (code >= 0xD800 && code <= 0xDBFF) {
      // High surrogate — pair encodes as 4 UTF-8 bytes; map the intermediate
      // byte indices to the second JS code unit so end-spans land sensibly.
      bytePos += 4;
      if (i + 1 < source.length) {
        map[bytePos - 1] = i + 1;
      }
      i++; // skip low surrogate, advanced both code units
    } else {
      bytePos += 3;
    }
  }
  map[bytePos] = source.length;
  return map;
}

export function compile(source: string, options: CompileOptions = {}): CompileResult {
  if (source.indexOf('<') < 0) return { code: source, transformed: false };

  const ast = parseSync(source, {
    syntax: 'typescript',
    tsx: true,
    decorators: true,
  });

  const ctx: CompileCtx = {
    source,
    edits: [],
    templates: new Map(),
    templateMeta: new Map(),
    helpersUsed: new Set(),
    delegatedEvents: new Set(),
    freshId: 0,
    module: options.module ?? HELPER_IMPORT,
    spanBase: computeSpanBase(source, ast),
    byteToChar: buildByteToCharMap(source),
  };

  walk(ast, (node) => {
    if (!node || typeof node !== 'object') return;
    if (
      node.type === 'JSXElement' ||
      node.type === 'JSXFragment' ||
      node.type === 'JSXEmptyExpression'
    ) {
      const compiled = tryCompileJsxRoot(node, ctx);
      if (compiled) {
        ctx.edits.push({ start: b2c(ctx, node.span.start), end: b2c(ctx, node.span.end), replacement: compiled });
        return 'skip';  // don't descend; we've handled this subtree
      }
    }
  });

  if (ctx.edits.length === 0 && ctx.templates.size === 0) {
    return { code: source, transformed: false };
  }

  const { code, map } = applyEdits(ctx, options.filename);
  const out: CompileResult = { code, transformed: true };
  if (map) out.map = map;
  return out;
}

/**
 * SWC uses a global byte counter that accumulates across `parseSync` calls
 * within one process. To turn a SWC span into a source-relative byte offset
 * we need the "base" — the SWC byte position that maps to byte 0 of the
 * current source.
 *
 * `ast.span.start` is NOT the base; it's the byte position of the program's
 * first non-trivia character (after whitespace AND comments). We recover the
 * base by scanning `source` for leading trivia (whitespace, // line
 * comments, /* block comments *\/) — everything that SWC discards before
 * `body[0]` — measured in BYTES, then subtracting that count from
 * `ast.body[0].span.start`.
 *
 * Counting only whitespace (as we did initially) breaks any file whose
 * first content is a JSDoc comment — the IIFE replacements land at offsets
 * shifted by the comment length, corrupting unrelated syntax.
 */
function computeSpanBase(source: string, ast: any): number {
  if (!ast.body || ast.body.length === 0) return ast.span?.start ?? 1;
  // Scan leading trivia: whitespace + // line comments + /* block comments */.
  let i = 0;
  while (i < source.length) {
    const c = source.charCodeAt(i);
    if (c === 0x20 || c === 0x09 || c === 0x0A || c === 0x0D) { i++; continue; }
    if (c === 0x2F /* '/' */ && i + 1 < source.length) {
      const next = source.charCodeAt(i + 1);
      if (next === 0x2F /* '/' */) {
        i += 2;
        while (i < source.length && source.charCodeAt(i) !== 0x0A) i++;
        continue;
      }
      if (next === 0x2A /* '*' */) {
        i += 2;
        while (
          i + 1 < source.length
          && !(source.charCodeAt(i) === 0x2A && source.charCodeAt(i + 1) === 0x2F)
        ) i++;
        i += 2;
        continue;
      }
    }
    break;
  }
  // Convert char-count → byte-count (only matters if source has non-ASCII
  // characters in its leading trivia, which is rare but possible in JSDoc).
  const leadingBytes = utf8ByteLength(source.slice(0, i));
  return ast.body[0].span.start - leadingBytes;
}

// ── AST walker ────────────────────────────────────────────────────────────

type WalkVisitor = (node: any, parent: any | null) => 'skip' | void;

function walk(node: any, visitor: WalkVisitor, parent: any = null): void {
  if (!node || typeof node !== 'object') return;
  if (node.type) {
    if (visitor(node, parent) === 'skip') return;
  }
  for (const key of Object.keys(node)) {
    if (key === 'span' || key === 'parent' || key === 'ctxt') continue;
    const v = (node as any)[key];
    if (Array.isArray(v)) {
      for (const item of v) walk(item, visitor, node);
    } else if (v && typeof v === 'object') {
      // Descend into any object — even those without `.type` (e.g. SWC's
      // `function` wrapper on ClassMethod). visitor only fires on typed nodes.
      walk(v, visitor, node);
    }
  }
}

// ── compilation ───────────────────────────────────────────────────────────

/**
 * For a JSX root node, build a setup expression (an IIFE) that creates the
 * DOM tree and attaches reactivity. Returns null if uncompilable (PascalCase
 * with spread, etc. — we still try PascalCase as createComponent call).
 */
function tryCompileJsxRoot(node: any, ctx: CompileCtx): string | null {
  if (node.type === 'JSXFragment') {
    // Fragment at root → array of compiled children
    const parts: string[] = [];
    for (const child of node.children || []) {
      const c = compileChildToExpr(child, ctx);
      if (c == null) return null;
      if (c.kind === 'expr') parts.push(c.value);
      else if (c.kind === 'string') parts.push(JSON.stringify(c.value));
    }
    return `[${parts.join(', ')}]`;
  }

  if (node.type === 'JSXElement') {
    const tagName = getJsxTagName(node.opening?.name);
    if (!tagName) return null;
    // SVG elements use mixed case (linearGradient, foreignObject) — opt out
    // of the PascalCase = function-component interpretation for them.
    const isSvg = SVG_ELEMENTS.has(tagName);
    if (isPascalCase(tagName) && !isSvg) {
      return compilePascalCaseElement(node, tagName, ctx);
    }
    return compileIntrinsicElement(node, tagName, ctx, isSvg);
  }

  return null;
}

function compileIntrinsicElement(node: any, tagName: string, ctx: CompileCtx, isSvg = false): string | null {
  // Phase 1: serialise the static skeleton + collect dynamic ops
  const skeleton = new SkeletonBuilder();
  const ops: Op[] = [];
  if (!serializeIntrinsicInto(node, tagName, skeleton, ops, ctx, [], isSvg)) return null;

  // Phase 2: build template at module level. Key by `<isSVG> <html>`
  // so an HTML `<svg>...</svg>` and an SVG-rooted template don't collide.
  const html = skeleton.toString();
  const key = (isSvg ? '1' : '0') + ' ' + html;
  const tmplName = ctx.templates.get(key) ?? (() => {
    const name = `_$tmpl${ctx.templates.size}`;
    ctx.templates.set(key, name);
    ctx.templateMeta.set(name, { html, isSvg });
    return name;
  })();
  ctx.helpersUsed.add('template');

  // Phase 3: build the IIFE
  return buildIIFE(tmplName, ops, ctx);
}

function compilePascalCaseElement(node: any, tagName: string, ctx: CompileCtx): string | null {
  ctx.helpersUsed.add('createComponent');
  const propsExpr = buildPropsObject(node, ctx);
  if (propsExpr === null) return null;
  return `${LOCAL.createComponent}(${tagName}, ${propsExpr})`;
}

function buildPropsObject(node: any, ctx: CompileCtx): string | null {
  // Segment attrs into spread groups + interleaved explicit blocks, then
  // emit `_$mergeProps(spreadA, {explicitA}, spreadB, {explicitB}, ...)`
  // when at least one spread exists. Without spread we just emit the
  // explicit object — saves the Proxy allocation in the common case.
  //
  // Why segmented: reactive getters defined on a spread source (e.g. by an
  // upstream component passing through props) must SURVIVE the spread —
  // `{...obj}` materialises every property at the call site and freezes
  // values. `_$mergeProps` delegates reads through a Proxy so getters keep
  // firing on every access.
  type Segment = { kind: 'spread'; src: string } | { kind: 'explicit'; entries: string[] };
  const segments: Segment[] = [];
  let currentExplicit: string[] | null = null;
  const pushExplicit = (entry: string): void => {
    if (!currentExplicit) {
      currentExplicit = [];
      segments.push({ kind: 'explicit', entries: currentExplicit });
    }
    currentExplicit.push(entry);
  };
  const flushExplicit = (): void => { currentExplicit = null; };

  const attrs = node.opening?.attributes ?? [];
  for (const a of attrs) {
    if (a.type === 'JSXSpreadAttribute' || a.type === 'SpreadElement') {
      const arg = a.argument ?? a.arguments;
      if (!arg) return null;
      const exprSrc = compileEmbeddedJsx(arg, ctx);
      flushExplicit();
      // Wrap the spread source in `() => (expr)` so _$mergeProps' Proxy
// re-evaluates it on every property access. This keeps reactivity
// flowing through `<Comp {...obj}/>` when `obj` is itself a computed
// reference (`derived().value`, `props.foo`, `getProps()`, …) —
// without this wrap, the spread freezes the snapshot at JSX
// evaluation time, breaking reactivity silently.
segments.push({ kind: 'spread', src: `() => (${exprSrc})` });
      continue;
    }
    const name = getJsxAttrName(a.name);
    if (!name) return null;
    // `key` is universally accepted at the JSX type level
    // (JSX.IntrinsicAttributes) but is NOT a real prop the component sees.
    // Used by reconcilers (<For>/<Index>) — drop it here so TodoItemProps
    // etc. don't need to declare a `key` field they never read.
    if (name === 'key') continue;
    const val = getJsxAttrValue(a, ctx);
    if (val.kind === 'boolean') pushExplicit(`${jsKey(name)}: true`);
    else if (val.kind === 'string') pushExplicit(`${jsKey(name)}: ${JSON.stringify(val.value)}`);
    // Function literal: pass through as-is. Wrapping it in another wrapper
    // would break callback-shaped props like `<For>{(item) => ...}</For>` —
    // the inner caller would invoke a zero-arity wrapper that ignores its
    // args and returns the inner arrow instead of the rendered output.
    else if (val.isFunction) pushExplicit(`${jsKey(name)}: ${val.value}`);
    // Dynamic prop: emit a GETTER so `props.foo` reads the latest value on
    // every access (re-running the expression). Inside an effect or
    // `_$insert` thunk this gives Solid-style reactivity: each read
    // resubscribes to whatever signals the expression touches.
    else pushExplicit(`get ${jsKey(name)}() { return ${val.value}; }`);
  }

  // children — always last, attached to the trailing explicit segment.
  const children = (node.children ?? []).map((c: any) => compileChildToExpr(c, ctx)).filter(Boolean);
  if (children.length === 1) {
    const c = children[0]!;
    if (c.kind === 'expr' && c.isFunction) {
      // Function-valued children (render fn for <For>, <Show>) — pass as-is.
      pushExplicit(`children: ${c.value}`);
    } else if (c.kind === 'string') {
      pushExplicit(`children: ${JSON.stringify(c.value)}`);
    } else {
      // Compiled JSX child → getter so the IIFE runs on each access (and
      // re-runs reactively if accessed inside a tracking scope).
      pushExplicit(`get children() { return ${c.value}; }`);
    }
  } else if (children.length > 1) {
    const parts = children.map((c: any) =>
      c.kind === 'expr' ? c.value : JSON.stringify(c.value),
    );
    pushExplicit(`get children() { return [${parts.join(', ')}]; }`);
  }

  const hasSpread = segments.some((s) => s.kind === 'spread');
  if (!hasSpread) {
    // Fast path: just an object literal.
    const entries = segments.length > 0 ? (segments[0]! as { entries: string[] }).entries : [];
    return `{ ${entries.join(', ')} }`;
  }

  // Mixed path: wrap in mergeProps so spread getters stay live.
  ctx.helpersUsed.add('mergeProps');
  const args = segments.map((s) => s.kind === 'spread'
    ? s.src
    : `{ ${s.entries.join(', ')} }`,
  );
  return `${LOCAL.mergeProps}(${args.join(', ')})`;
}

/**
 * Compile any JSX nested **inside** an expression node — typically the body of
 * `arr.map(item => <Foo/>)`, conditional ternaries, IIFE callbacks. Returns
 * the expression source with each nested JSX subtree replaced by its
 * compiled IIFE. Spans inside the expression are local-to-exprSrc.
 *
 * Without this, code like `<div>{items.map(it => <Item/>)}</div>` would
 * compile the outer `<div>` but leave the inner `<Item/>` as raw JSX
 * literal in the captured source — SWC's downstream pass would either
 * choke or pass it through to the default jsx() factory (which we've
 * removed from @flint/core in the architectural split).
 */
function compileEmbeddedJsx(expr: any, ctx: CompileCtx): string {
  const baseCharStart = b2c(ctx, expr.span.start);
  const baseCharEnd = b2c(ctx, expr.span.end);
  const rawSrc = ctx.source.slice(baseCharStart, baseCharEnd);

  const localEdits: Edit[] = [];
  walk(expr, (node) => {
    if (node === expr) return;  // don't try to compile the wrapper expr itself
    if (
      node.type === 'JSXElement' ||
      node.type === 'JSXFragment' ||
      node.type === 'JSXSelfClosingElement'
    ) {
      const compiled = tryCompileJsxRoot(node, ctx);
      if (compiled) {
        localEdits.push({
          start: b2c(ctx, node.span.start) - baseCharStart,
          end: b2c(ctx, node.span.end) - baseCharStart,
          replacement: compiled,
        });
        return 'skip';
      }
    }
  });

  if (localEdits.length === 0) return rawSrc;
  // Apply in reverse order so spans stay valid
  localEdits.sort((a, b) => b.start - a.start);
  let out = rawSrc;
  for (const e of localEdits) {
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
  }
  return out;
}

// ── intrinsic element serialisation: builds the template HTML + ops list ──

interface Op {
  // a reference into the cloned tree, e.g. ['firstChild', 'nextSibling']
  path: string[];
  /**
   * Emit an expression/statement. `ref` is a JS expression (typically a
   * captured variable like `_$el3`) that resolves to the node at `path`;
   * `parentRef` resolves to its DOM parent. Both are pre-captured BEFORE
   * the ops run so they survive sibling inserts that shift the live
   * walk results.
   */
  emit: (ref: string, parentRef: string) => string;
  /** True if this op needs to be wrapped in `_$effect(...)` */
  reactive: boolean;
}

class SkeletonBuilder {
  parts: string[] = [];
  push(s: string) { this.parts.push(s); }
  toString() { return this.parts.join(''); }
}

function serializeIntrinsicInto(
  node: any,
  tagName: string,
  sk: SkeletonBuilder,
  ops: Op[],
  ctx: CompileCtx,
  path: string[],
  isSvg = false,
): boolean {
  const isCustomElement = tagName.includes('-');
  sk.push(`<${tagName}`);

  const attrs = node.opening?.attributes ?? node.attributes ?? [];
  // Pending spreads — emitted after all named attrs so explicit overrides come last
  const spreadExprs: string[] = [];
  for (const a of attrs) {
    // SWC types JSX spreads as `SpreadElement` with `arguments` field
    // (not `JSXSpreadAttribute` with `argument` like Babel)
    if (a.type === 'JSXSpreadAttribute' || a.type === 'SpreadElement') {
      const arg = a.argument ?? a.arguments;
      if (!arg) return false;
      const exprSrc = ctx.source.slice(
        b2c(ctx, arg.span.start),
        b2c(ctx, arg.span.end),
      );
      spreadExprs.push(exprSrc);
      continue;
    }
    if (!serializeAttribute(a, tagName, isCustomElement, isSvg, sk, ops, ctx, path)) return false;
  }
  // After named attrs are wired, push spread ops (one per spread, in source order)
  for (const exprSrc of spreadExprs) {
    ctx.helpersUsed.add('spread');
    ctx.helpersUsed.add('effect');
    ops.push({
      path: path.slice(),
      reactive: true,
      emit: (ref) => `${LOCAL.spread}(${ref}, ${exprSrc})`,
    });
  }
  sk.push('>');

  if (node.type === 'JSXSelfClosingElement' || node.opening?.selfClosing) {
    if (!HTML_VOID.has(tagName)) sk.push(`</${tagName}>`);
    return true;
  }

  const children = node.children ?? [];
  if (!serializeChildren(children, sk, ops, ctx, path, isSvg)) return false;
  if (!HTML_VOID.has(tagName)) sk.push(`</${tagName}>`);
  return true;
}

function serializeAttribute(
  a: any,
  tagName: string,
  isCustomElement: boolean,
  isSvg: boolean,
  sk: SkeletonBuilder,
  ops: Op[],
  ctx: CompileCtx,
  path: string[],
): boolean {
  let rawName = getJsxAttrName(a.name);
  if (!rawName) return false;
  // React-compat aliases (htmlFor → for, className → class)
  const aliased = PROP_ALIASES.get(rawName);
  if (aliased) rawName = aliased;

  const val = getJsxAttrValue(a, ctx);

  // Static value → bake into template, EXCEPT for property-only names
  // (innerHTML, textContent, value, checked, selected). Those don't have
  // an HTML-attribute equivalent — writing `innerHTML="<b>x</b>"` in the
  // template parses as a literal attribute that does nothing. Route them
  // through the property-set op like the dynamic path does.
  if (val.kind === 'string') {
    if (PROPERTY_ATTRS.has(rawName)) {
      ctx.helpersUsed.add('setProp');
      ops.push({
        path: path.slice(),
        reactive: false,
        emit: (ref) => `${LOCAL.setProp}(${ref}, ${JSON.stringify(rawName)}, ${JSON.stringify(val.value)});`,
      });
      return true;
    }
    // Static value but the attribute aliases to a camelCase property —
    // route through setProp at runtime so el.readOnly etc. matches what
    // page scripts see. The literal still ends up in the value, just
    // applied as property instead of stuck as a misnamed attribute.
    const propAliasStatic = getPropertyAlias(rawName, tagName);
    if (propAliasStatic) {
      ctx.helpersUsed.add('setProp');
      ops.push({
        path: path.slice(),
        reactive: false,
        emit: (ref) => `${LOCAL.setProp}(${ref}, ${JSON.stringify(propAliasStatic)}, ${JSON.stringify(val.value)});`,
      });
      return true;
    }
    sk.push(` ${rawName}="${escapeAttr(val.value)}"`);
    return true;
  }
  if (val.kind === 'boolean') {
    sk.push(` ${rawName}`);
    return true;
  }

  // /*@once*/ comment marker in source before the expression — skip reactive wrap
  const isOnce = val.isOnce === true;

  // Static-object detection for `style={{...}}` — emit into template's style attr
  if (val.kind === 'dyn' && rawName === 'style' && val.staticObject) {
    const css = serializeStyleObject(val.staticObject);
    if (css !== null) {
      sk.push(` style="${escapeAttr(css)}"`);
      return true;
    }
  }

  // Dynamic: choose right setter helper. The emitter receives a `ref` string
  // that resolves to the element in the cloned fragment.
  const dyn = val.value;
  const op = classifyAttrDynamic(rawName, tagName, isCustomElement, isSvg, dyn, ctx);
  if (!op) return false;
  ops.push({
    path: path.slice(),
    emit: op.emit,
    // /*@once*/ overrides reactivity — emit a single non-wrapped call
    reactive: isOnce ? false : op.reactive,
  });
  return true;
}

/** Try to serialise an object-literal style expression into a CSS string. */
function serializeStyleObject(props: { key: string; value: string }[]): string | null {
  // Hyphenate camelCase keys: backgroundColor → background-color
  const parts: string[] = [];
  for (const p of props) {
    const cssKey = p.key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
    parts.push(`${cssKey}:${p.value}`);
  }
  return parts.join(';');
}

interface AttrEmit { emit: (ref: string) => string; reactive: boolean }

function classifyAttrDynamic(
  rawName: string,
  tagName: string,
  isCustomElement: boolean,
  isSvg: boolean,
  expr: string,
  ctx: CompileCtx,
): AttrEmit | null {
  // ref={...}
  if (rawName === 'ref') {
    ctx.helpersUsed.add('ref');
    return { reactive: false, emit: (ref) => `${LOCAL.ref}(${ref}, ${expr});` };
  }
  // key={...} on a list root — handled by mapArray, skip here
  if (rawName === 'key') {
    return { reactive: false, emit: () => '' };
  }
  // onClick → on. Lowercase-name events in DELEGATED_EVENTS go through the
  // document-level dispatcher (one listener for the whole page); everything
  // else falls back to direct addEventListener.
  if (rawName.length > 2 && rawName.startsWith('on') && /[A-Z]/.test(rawName[2]!)) {
    const rest = rawName.slice(2);
    const lower = rest.toLowerCase();
    const evName = NATIVE_DOM_EVENTS.has(lower) ? lower : rest[0]!.toLowerCase() + rest.slice(1);
    ctx.helpersUsed.add('on');
    if (DELEGATED_EVENTS.has(evName)) {
      ctx.delegatedEvents.add(evName);
      return {
        reactive: false,
        emit: (ref) => `${LOCAL.on}(${ref}, ${JSON.stringify(evName)}, ${expr}, true);`,
      };
    }
    return { reactive: false, emit: (ref) => `${LOCAL.on}(${ref}, ${JSON.stringify(evName)}, ${expr});` };
  }
  // xlink:href, xlink:title etc. — setAttributeNS with xlink namespace
  if (isXlinkAttr(rawName)) {
    const sub = rawName.slice(6);
    ctx.helpersUsed.add('setAttrNS');
    ctx.helpersUsed.add('effect');
    return {
      reactive: true,
      emit: (ref) => `${LOCAL.setAttrNS}(${ref}, ${JSON.stringify(XLINK_NS)}, ${JSON.stringify(sub)}, ${expr})`,
    };
  }
  // use:directive — `use:foo={arg}` → _$use(foo, el, () => arg)
  if (rawName.startsWith('use:')) {
    const directiveName = rawName.slice(4);
    ctx.helpersUsed.add('use');
    return {
      reactive: false,
      emit: (ref) => `${LOCAL.use}(${directiveName}, ${ref}, () => (${expr}));`,
    };
  }
  // Namespaced attrs:
  //   class:list / classList   — object diff via _$classList
  //   style:--var={x}          — single CSS property via _$styleProp
  //   attr:name={x}            — force HTML attribute via _$setAttr
  //   prop:name={x}            — force JS property via _$setProp
  //   bool:name={x}            — force boolean attribute (for non-standard
  //                              booleans not in BOOLEAN_ATTRS)
  //   on:event={fn}            — direct addEventListener (BYPASS delegation —
  //                              use for events outside DELEGATED_EVENTS, or
  //                              when you need a non-bubbling event or
  //                              { once: true }-style options at the
  //                              listener level)
  //   oncapture:event={fn}     — addEventListener with { capture: true }
  if (rawName.includes(':')) {
    if (rawName === 'class:list' || rawName === 'classList') {
      ctx.helpersUsed.add('classList');
      ctx.helpersUsed.add('effect');
      return { reactive: true, emit: (ref) => `${LOCAL.classList}(${ref}, ${expr})` };
    }
    if (rawName.startsWith('style:')) {
      const sub = rawName.slice(6);
      ctx.helpersUsed.add('styleProp');
      ctx.helpersUsed.add('effect');
      return { reactive: true, emit: (ref) => `${LOCAL.styleProp}(${ref}, ${JSON.stringify(sub)}, ${expr})` };
    }
    if (rawName.startsWith('attr:')) {
      const sub = rawName.slice(5);
      ctx.helpersUsed.add('setAttr');
      ctx.helpersUsed.add('effect');
      return { reactive: true, emit: (ref) => `${LOCAL.setAttr}(${ref}, ${JSON.stringify(sub)}, ${expr})` };
    }
    if (rawName.startsWith('prop:')) {
      const sub = rawName.slice(5);
      ctx.helpersUsed.add('setProp');
      ctx.helpersUsed.add('effect');
      return { reactive: true, emit: (ref) => `${LOCAL.setProp}(${ref}, ${JSON.stringify(sub)}, ${expr})` };
    }
    if (rawName.startsWith('bool:')) {
      const sub = rawName.slice(5);
      ctx.helpersUsed.add('setBool');
      ctx.helpersUsed.add('effect');
      return { reactive: true, emit: (ref) => `${LOCAL.setBool}(${ref}, ${JSON.stringify(sub)}, ${expr})` };
    }
    if (rawName.startsWith('oncapture:')) {
      const evName = rawName.slice('oncapture:'.length);
      ctx.helpersUsed.add('on');
      return {
        reactive: false,
        emit: (ref) => `${LOCAL.on}(${ref}, ${JSON.stringify(evName)}, ${expr}, { capture: true });`,
      };
    }
    if (rawName.startsWith('on:')) {
      // Direct addEventListener — never delegated even if event is in
      // DELEGATED_EVENTS. Useful for accessing capture options, passive
      // hints, or attaching to events the document-level dispatcher
      // doesn't cover.
      const evName = rawName.slice('on:'.length);
      ctx.helpersUsed.add('on');
      return {
        reactive: false,
        emit: (ref) => `${LOCAL.on}(${ref}, ${JSON.stringify(evName)}, ${expr});`,
      };
    }
    return null;
  }
  // class={...}
  if (rawName === 'class') {
    ctx.helpersUsed.add('className');
    ctx.helpersUsed.add('effect');
    return { reactive: true, emit: (ref) => `${LOCAL.className}(${ref}, ${expr})` };
  }
  // style={obj | string}
  if (rawName === 'style') {
    ctx.helpersUsed.add('style');
    ctx.helpersUsed.add('effect');
    return { reactive: true, emit: (ref) => `${LOCAL.style}(${ref}, ${expr})` };
  }
  // PROPERTY_ALIASES first: lowercase HTML attr names that should set the
  // camelCase JS property instead (formnovalidate→formNoValidate on
  // BUTTON/INPUT, readonly→readOnly on INPUT/TEXTAREA, etc.). Wins over
  // BOOLEAN_ATTRS for the standard boolean attrs that have a camelCase
  // counterpart — property access is always the canonical form.
  const propAlias = getPropertyAlias(rawName, tagName);
  if (propAlias) {
    ctx.helpersUsed.add('setProp');
    ctx.helpersUsed.add('effect');
    return { reactive: true, emit: (ref) => `${LOCAL.setProp}(${ref}, ${JSON.stringify(propAlias)}, ${expr})` };
  }
  // boolean attr
  if (BOOLEAN_ATTRS.has(rawName)) {
    ctx.helpersUsed.add('setBool');
    ctx.helpersUsed.add('effect');
    return { reactive: true, emit: (ref) => `${LOCAL.setBool}(${ref}, ${JSON.stringify(rawName)}, ${expr})` };
  }
  // property-only attrs (value, checked, etc.)
  if (PROPERTY_ATTRS.has(rawName)) {
    ctx.helpersUsed.add('setProp');
    ctx.helpersUsed.add('effect');
    return { reactive: true, emit: (ref) => `${LOCAL.setProp}(${ref}, ${JSON.stringify(rawName)}, ${expr})` };
  }
  // custom element dynamic attr → property routing (matches our JSX runtime smart-routing)
  if (isCustomElement) {
    ctx.helpersUsed.add('setProp');
    ctx.helpersUsed.add('effect');
    return { reactive: true, emit: (ref) => `${LOCAL.setProp}(${ref}, ${JSON.stringify(rawName)}, ${expr})` };
  }
  // generic attribute
  ctx.helpersUsed.add('setAttr');
  ctx.helpersUsed.add('effect');
  return { reactive: true, emit: (ref) => `${LOCAL.setAttr}(${ref}, ${JSON.stringify(rawName)}, ${expr})` };
}

function serializeChildren(
  children: any[],
  sk: SkeletonBuilder,
  ops: Op[],
  ctx: CompileCtx,
  path: string[],
  isSvg = false,
): boolean {
  let childIdx = 0;
  for (const c of children) {
    if (c.type === 'JSXText') {
      const text = normaliseJsxText(c.value ?? c.raw ?? '');
      if (text) sk.push(escapeText(text));
      // JSXText doesn't increment child index for purposes of pathing (it's
      // either dropped as whitespace or merged inline)
      continue;
    }
    if (c.type === 'JSXExpressionContainer') {
      const expr = c.expression;
      if (!expr || expr.type === 'JSXEmptyExpression') continue;
      // Recursively compile any JSX nested inside this expression (callback
      // bodies like `items.map(it => <Item/>)`) so we don't leave raw JSX
      // syntax to confuse SWC further down the pipeline.
      const exprSrc = compileEmbeddedJsx(expr, ctx);
      // Insert as reactive child — needs a marker placeholder
      sk.push('<!>');
      ctx.helpersUsed.add('insert');
      const markerPath = [...path, ...childPathToRef(childIdx)];
      ops.push({
        path: markerPath,
        reactive: false,
        emit: (ref, parentRef) => `${LOCAL.insert}(${parentRef}, ${exprSrc}, ${ref});`,
      });
      childIdx++;
      continue;
    }
    if (c.type === 'JSXElement') {
      const tag = getJsxTagName(c.opening?.name);
      if (!tag) return false;
      const childIsSvg = isSvg || SVG_ELEMENTS.has(tag);
      // Function-component only outside SVG context (linearGradient etc. are SVG)
      if (isPascalCase(tag) && !childIsSvg) {
        // Insert as expression — `_$createComponent(...)`
        const expr = compilePascalCaseElement(c, tag, ctx);
        if (!expr) return false;
        sk.push('<!>');
        ctx.helpersUsed.add('insert');
        const markerPath = [...path, ...childPathToRef(childIdx)];
        ops.push({
          path: markerPath,
          reactive: false,
          emit: (ref, parentRef) => `${LOCAL.insert}(${parentRef}, ${expr}, ${ref});`,
        });
        childIdx++;
        continue;
      }
      // Intrinsic child — inline serialise
      if (!serializeIntrinsicInto(c, tag, sk, ops, ctx, [...path, ...childPathToRef(childIdx)], childIsSvg)) return false;
      childIdx++;
      continue;
    }
    if (c.type === 'JSXFragment') {
      // Inline fragment children at current position
      if (!serializeChildren(c.children ?? [], sk, ops, ctx, path, isSvg)) return false;
      continue;
    }
    return false;
  }
  return true;
}

function childPathToRef(childIdx: number): string[] {
  // Stand-in: assume child position = sequential nextSibling from firstChild
  if (childIdx === 0) return ['firstChild'];
  const path = ['firstChild'];
  for (let i = 0; i < childIdx; i++) path.push('nextSibling');
  return path;
}

/** Return the path (relative to `_$el`) of the DOM parent of the node at
 *  `path`. The path is a sequence of `firstChild` (descend) + `nextSibling`
 *  (sideways) walks; the parent is the position BEFORE the last
 *  `firstChild` step. Returns `[]` for top-level siblings. */
function parentPath(path: string[]): string[] {
  let lastDescend = -1;
  for (let i = path.length - 1; i >= 0; i--) {
    if (path[i] === 'firstChild') { lastDescend = i; break; }
  }
  if (lastDescend <= 0) return [];
  return path.slice(0, lastDescend);
}

interface Compiled {
  kind: 'expr' | 'string';
  value: string;
  /** Set when expression is a function literal — caller can skip thunk-wrap. */
  isFunction?: boolean;
}

function compileChildToExpr(c: any, ctx: CompileCtx): Compiled | null {
  if (c.type === 'JSXText') {
    const text = normaliseJsxText(c.value ?? c.raw ?? '');
    return text ? { kind: 'string', value: text } : null;
  }
  if (c.type === 'JSXExpressionContainer') {
    const expr = c.expression;
    if (!expr || expr.type === 'JSXEmptyExpression') return null;
    const value = compileEmbeddedJsx(expr, ctx);
    const isFunction = expr.type === 'ArrowFunctionExpression' || expr.type === 'FunctionExpression';
    const out: Compiled = { kind: 'expr', value };
    if (isFunction) out.isFunction = true;
    return out;
  }
  if (c.type === 'JSXElement' || c.type === 'JSXFragment') {
    const sub = tryCompileJsxRoot(c, ctx);
    if (!sub) return null;
    return { kind: 'expr', value: sub };
  }
  return null;
}

function buildIIFE(tmplName: string, ops: Op[], ctx: CompileCtx): string {
  if (ops.length === 0) return `${tmplName}()`;
  const lines: string[] = [`const _$el = ${tmplName}();`];

  // Pre-compute element refs for ops AND their parents. We must cache the
  // parent before any ops run — otherwise an inline walk like
  // `_$el.firstChild.nextSibling.nextSibling.nextSibling.nextSibling` runs
  // against the LIVE DOM, which has already shifted from earlier
  // _$insert(parent, value, markerBefore) calls inserting new siblings
  // ahead of the marker. The walk then lands on a comment marker instead
  // of the original sibling — and insertBefore on a Comment throws
  // HierarchyRequestError.
  //
  // Walks here all read the post-clone, pre-mutation DOM, so every
  // captured ref stays correct for the lifetime of the IIFE.
  const refs = new Map<string, string>(); // path-as-string → varname
  refs.set('', '_$el');

  // Collect every path we need to capture (op paths + their parents),
  // then declare them shortest-first so each `const` references already-
  // declared variables (or `_$el`) without re-walking from the root.
  const wanted = new Set<string>();
  const pathsForKey = new Map<string, string[]>();
  for (const op of ops) {
    if (op.path.length > 0) {
      const k = op.path.join('.');
      wanted.add(k);
      pathsForKey.set(k, op.path);
    }
    const parent = parentPath(op.path);
    if (parent.length > 0) {
      const k = parent.join('.');
      wanted.add(k);
      pathsForKey.set(k, parent);
    }
  }
  const sortedKeys = [...wanted].sort((a, b) => {
    const da = pathsForKey.get(a)!.length;
    const db = pathsForKey.get(b)!.length;
    return da - db;
  });
  let nextRefId = 1;
  for (const key of sortedKeys) {
    if (refs.has(key)) continue;
    const name = `_$el${nextRefId++}`;
    refs.set(key, name);
    const access = '_$el' + pathsForKey.get(key)!.map((s) => '.' + s).join('');
    lines.push(`const ${name} = ${access};`);
  }

  for (const op of ops) {
    const ref = refs.get(op.path.join('.')) ?? '_$el';
    const parent = refs.get(parentPath(op.path).join('.')) ?? '_$el';
    if (op.reactive) {
      ctx.helpersUsed.add('effect');
      lines.push(`${LOCAL.effect}(() => ${op.emit(ref, parent)});`);
    } else {
      const stmt = op.emit(ref, parent);
      if (stmt) lines.push(stmt);
    }
  }
  lines.push(`return _$el;`);
  return `(() => {\n  ${lines.join('\n  ')}\n})()`;
}

// ── final code assembly ───────────────────────────────────────────────────

function applyEdits(ctx: CompileCtx, filename?: string): { code: string; map?: string } {
  // MagicString preserves original-source positions for every byte we leave
  // untouched, so the generated v3 map points back to the user's JSX even
  // through `overwrite()` replacements. Sort by start ascending — MagicString
  // tolerates any order of non-overlapping edits.
  const ms = new MagicString(ctx.source);
  const sorted = ctx.edits.slice().sort((a, b) => a.start - b.start);
  for (const e of sorted) {
    if (e.start === e.end) ms.appendLeft(e.start, e.replacement);
    else ms.overwrite(e.start, e.end, e.replacement);
  }

  // Inject import + template hoists + (optional) one-shot event-delegation
  // registration at top — `prepend` keeps original positions stable in the
  // map (these lines appear before line 1 of the source, so debugger steps
  // over them and lands on user code).
  if (ctx.delegatedEvents.size > 0) {
    ctx.helpersUsed.add('delegateEvents');
  }
  const importStmt = buildImportStatement(ctx);
  const templateDecls: string[] = [];
  for (const [name, meta] of ctx.templateMeta) {
    const args = meta.isSvg
      ? `${JSON.stringify(meta.html)}, true`
      : JSON.stringify(meta.html);
    templateDecls.push(
      `const ${name} = /* @__PURE__ */ ${LOCAL.template}(${args});`,
    );
  }
  const eventReg = ctx.delegatedEvents.size > 0
    ? `${LOCAL.delegateEvents}([${
        [...ctx.delegatedEvents].map((e) => JSON.stringify(e)).join(', ')
      }]);`
    : '';
  ms.prepend(
    `${importStmt}\n${templateDecls.join('\n')}${eventReg ? '\n' + eventReg : ''}\n`,
  );

  const code = ms.toString();
  if (!filename) return { code };
  const map = ms.generateMap({
    source: filename,
    file: filename + '.map',
    includeContent: true,
    hires: true,
  });
  return { code, map: map.toString() };
}

function buildImportStatement(ctx: CompileCtx): string {
  const used = Array.from(ctx.helpersUsed)
    .map((k) => `${humanName(k)} as ${LOCAL[k]}`)
    .join(', ');
  return `import { ${used} } from ${JSON.stringify(ctx.module)};`;
}

function humanName(k: keyof typeof LOCAL): string {
  switch (k) {
    case 'template':        return '_$template';
    case 'insert':          return '_$insert';
    case 'effect':          return '_$effect';
    case 'className':       return '_$className';
    case 'setAttr':         return '_$setAttr';
    case 'setAttrNS':       return '_$setAttrNS';
    case 'setProp':         return '_$setProp';
    case 'setBool':         return '_$setBool';
    case 'style':           return '_$style';
    case 'styleProp':       return '_$styleProp';
    case 'classList':       return '_$classList';
    case 'on':              return '_$on';
    case 'ref':             return '_$ref';
    case 'use':             return '_$use';
    case 'spread':          return '_$spread';
    case 'mapArray':        return '_$mapArray';
    case 'createComponent': return '_$createComponent';
    case 'delegateEvents':  return '_$delegateEvents';
    case 'mergeProps':      return '_$mergeProps';
  }
}

// ── small utilities ───────────────────────────────────────────────────────

function getJsxTagName(name: any): string | null {
  if (!name) return null;
  if (name.type === 'Identifier') return name.value;
  return null;
}

function getJsxAttrName(name: any): string | null {
  if (!name) return null;
  if (name.type === 'Identifier') return name.value;
  if (name.type === 'JSXNamespacedName') {
    return `${name.namespace?.value}:${name.name?.value}`;
  }
  return null;
}

interface AttrVal {
  kind: 'boolean' | 'string' | 'dyn';
  value: string;
  /** Set when /*@once*\/ comment leads the expression — skip reactive wrap. */
  isOnce?: boolean;
  /** Set when expression is a static object literal — for `style={{...}}`. */
  staticObject?: { key: string; value: string }[];
  /** True when the expression IS a function literal (arrow / fn-expr). The
   *  caller can pass it through as-is for PascalCase component props instead
   *  of wrapping it in another `() => (...)` thunk — that double-wrap breaks
   *  `<For>`'s `props.children` callback contract. */
  isFunction?: boolean;
}

function getJsxAttrValue(a: any, ctx: CompileCtx): AttrVal {
  if (!a.value) return { kind: 'boolean', value: '' };
  if (a.value.type === 'StringLiteral') return { kind: 'string', value: a.value.value };
  if (a.value.type === 'JSXExpressionContainer') {
    const e = a.value.expression;
    if (!e) return { kind: 'boolean', value: '' };
    // inline string/number literal → static
    if (e.type === 'StringLiteral') return { kind: 'string', value: e.value };
    if (e.type === 'NumericLiteral') return { kind: 'string', value: String(e.value) };
    // Recursively compile any JSX inside the expression (e.g.
    // `fallback={() => <Empty/>}`) so nested JSX doesn't leak past the
    // compiler as raw syntax.
    const exprSrc = compileEmbeddedJsx(e, ctx);
    // /*@once*/ leading comment — check raw source just before the expression
    const isOnce = hasOnceMarker(ctx.source, b2c(ctx, a.value.span.start), b2c(ctx, e.span.start));
    // Static object literal (used for `style={{color:'red'}}` inline-into-template)
    const staticObject = e.type === 'ObjectExpression' ? readStaticObjectLiteral(e) : undefined;
    const isFunction = e.type === 'ArrowFunctionExpression' || e.type === 'FunctionExpression';
    const out: AttrVal = { kind: 'dyn', value: exprSrc };
    if (isOnce) out.isOnce = true;
    if (staticObject) out.staticObject = staticObject;
    if (isFunction) out.isFunction = true;
    return out;
  }
  return { kind: 'dyn', value: '' };
}

/** Look for /*@once*\/ between the `{` and the expression. */
function hasOnceMarker(source: string, containerStart: number, exprStart: number): boolean {
  const between = source.slice(containerStart + 1, exprStart);
  return /\/\*\s*@once\s*\*\//.test(between);
}

/**
 * Return [{key, value}] if every property is a literal {string|number|boolean}.
 * Else null — fall back to runtime style/object setter.
 */
function readStaticObjectLiteral(node: any): { key: string; value: string }[] | undefined {
  const out: { key: string; value: string }[] = [];
  for (const p of node.properties ?? []) {
    if (p.type !== 'KeyValueProperty') return undefined;
    if (p.key.type !== 'Identifier' && p.key.type !== 'StringLiteral') return undefined;
    const key = p.key.value;
    const v = p.value;
    if (v.type === 'StringLiteral') out.push({ key, value: v.value });
    else if (v.type === 'NumericLiteral') out.push({ key, value: String(v.value) });
    else return undefined;
  }
  return out;
}

function isPascalCase(s: string): boolean {
  const c = s.charCodeAt(0);
  return c >= 0x41 && c <= 0x5a;
}

function jsKey(name: string): string {
  return /^[a-zA-Z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

function normaliseJsxText(raw: string): string {
  const lines = raw.split('\n');
  const cleaned: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    if (i > 0) line = line.replace(/^[ \t]+/, '');
    if (i < lines.length - 1) line = line.replace(/[ \t]+$/, '');
    if (line.length > 0) cleaned.push(line);
  }
  return cleaned.join(' ');
}

function escapeAttr(s: string): string {
  return s.replace(/"/g, '&quot;');
}

function escapeText(s: string): string {
  return s.replace(/</g, '&lt;');
}
