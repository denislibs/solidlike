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

const HELPER_IMPORT = '@flint/dom-runtime';
const LOCAL = {
  template: '_$t',
  insert: '_$i',
  effect: '_$e',
  className: '_$c',
  setAttr: '_$a',
  setProp: '_$p',
  setBool: '_$b',
  style: '_$s',
  styleProp: '_$sp',
  classList: '_$cl',
  on: '_$on',
  ref: '_$ref',
  mapArray: '_$ma',
  createComponent: '_$cc',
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

export interface CompileOptions {
  module?: string;     // default '@flint/dom-runtime'
  filename?: string;   // for error messages and source maps later
}

export interface CompileResult {
  code: string;
  transformed: boolean;
}

interface Edit {
  start: number;
  end: number;
  replacement: string;
}

interface CompileCtx {
  source: string;
  edits: Edit[];
  templates: Map<string, string>;       // html → tmplName
  helpersUsed: Set<keyof typeof LOCAL>;
  freshId: number;
  module: string;
  /**
   * SWC accumulates byte positions across parseSync calls in a single
   * process. Subtract this base from any SWC span to get a source-relative
   * offset. It's the program's own `span.start`.
   */
  spanBase: number;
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
    helpersUsed: new Set(),
    freshId: 0,
    module: options.module ?? HELPER_IMPORT,
    spanBase: computeSpanBase(source, ast),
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
        ctx.edits.push({ start: node.span.start - ctx.spanBase, end: node.span.end - ctx.spanBase, replacement: compiled });
        return 'skip';  // don't descend; we've handled this subtree
      }
    }
  });

  if (ctx.edits.length === 0 && ctx.templates.size === 0) {
    return { code: source, transformed: false };
  }

  return { code: applyEdits(ctx), transformed: true };
}

/**
 * SWC uses a global byte counter that accumulates across `parseSync` calls
 * within one process. To turn a SWC span into a source-relative offset we need
 * the "base" — the SWC position that maps to source[0].
 *
 * `ast.span.start` is NOT the base; it's the position of the program's first
 * non-trivia character. We recover base by matching the first body statement's
 * span.start to its actual position in `source` (after leading whitespace).
 */
function computeSpanBase(source: string, ast: any): number {
  if (!ast.body || ast.body.length === 0) return ast.span?.start ?? 1;
  // Find first non-whitespace char in source — that's where SWC's body[0] starts
  let i = 0;
  while (i < source.length) {
    const c = source.charCodeAt(i);
    if (c === 0x20 || c === 0x09 || c === 0x0A || c === 0x0D) { i++; continue; }
    break;
  }
  return ast.body[0].span.start - i;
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
    if (isPascalCase(tagName)) {
      return compilePascalCaseElement(node, tagName, ctx);
    }
    return compileIntrinsicElement(node, tagName, ctx);
  }

  return null;
}

function compileIntrinsicElement(node: any, tagName: string, ctx: CompileCtx): string | null {
  // Phase 1: serialise the static skeleton + collect dynamic ops
  const skeleton = new SkeletonBuilder();
  const ops: Op[] = [];
  if (!serializeIntrinsicInto(node, tagName, skeleton, ops, ctx, [])) return null;

  // Phase 2: build template at module level
  const html = skeleton.toString();
  const tmplName = ctx.templates.get(html) ?? (() => {
    const name = `_$tmpl${ctx.templates.size}`;
    ctx.templates.set(html, name);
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
  const entries: string[] = [];
  const attrs = node.opening?.attributes ?? [];
  for (const a of attrs) {
    if (a.type === 'JSXSpreadAttribute') {
      // For PascalCase only, we let spread go through Object.assign
      const exprSrc = ctx.source.slice(a.argument.span.start - ctx.spanBase, a.argument.span.end - ctx.spanBase);
      entries.push(`...${exprSrc}`);
      continue;
    }
    const name = getJsxAttrName(a.name);
    if (!name) return null;
    const val = getJsxAttrValue(a, ctx);
    if (val.kind === 'boolean') entries.push(`${jsKey(name)}: true`);
    else if (val.kind === 'string') entries.push(`${jsKey(name)}: ${JSON.stringify(val.value)}`);
    else entries.push(`get ${jsKey(name)}() { return ${val.value}; }`);
  }
  // children
  const children = (node.children ?? []).map((c: any) => compileChildToExpr(c, ctx)).filter(Boolean);
  if (children.length === 1) {
    const c = children[0]!;
    entries.push(`get children() { return ${c.kind === 'expr' ? c.value : JSON.stringify(c.value)}; }`);
  } else if (children.length > 1) {
    const parts = children.map((c: any) =>
      c.kind === 'expr' ? c.value : JSON.stringify(c.value),
    );
    entries.push(`get children() { return [${parts.join(', ')}]; }`);
  }
  return `{ ${entries.join(', ')} }`;
}

// ── intrinsic element serialisation: builds the template HTML + ops list ──

interface Op {
  // a reference into the cloned tree, e.g. ['firstChild', 'nextSibling']
  path: string[];
  emit: (ref: string) => string;     // expression evaluating to (statement;)*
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
): boolean {
  const isCustomElement = tagName.includes('-');
  sk.push(`<${tagName}`);

  const attrs = node.opening?.attributes ?? node.attributes ?? [];
  for (const a of attrs) {
    if (a.type === 'JSXSpreadAttribute') {
      // spread on intrinsic = not supported in v0
      return false;
    }
    if (!serializeAttribute(a, tagName, isCustomElement, sk, ops, ctx, path)) return false;
  }
  sk.push('>');

  if (node.type === 'JSXSelfClosingElement' || node.opening?.selfClosing) {
    if (!HTML_VOID.has(tagName)) sk.push(`</${tagName}>`);
    return true;
  }

  const children = node.children ?? [];
  if (!serializeChildren(children, sk, ops, ctx, path)) return false;
  if (!HTML_VOID.has(tagName)) sk.push(`</${tagName}>`);
  return true;
}

function serializeAttribute(
  a: any,
  tagName: string,
  isCustomElement: boolean,
  sk: SkeletonBuilder,
  ops: Op[],
  ctx: CompileCtx,
  path: string[],
): boolean {
  const rawName = getJsxAttrName(a.name);
  if (!rawName) return false;
  const val = getJsxAttrValue(a, ctx);

  // Static value → bake into template
  if (val.kind === 'string') {
    sk.push(` ${rawName}="${escapeAttr(val.value)}"`);
    return true;
  }
  if (val.kind === 'boolean') {
    sk.push(` ${rawName}`);
    return true;
  }

  // Dynamic: choose right setter helper. The emitter receives a `ref` string
  // that resolves to the element in the cloned fragment.
  const dyn = val.value;
  const op = classifyAttrDynamic(rawName, tagName, isCustomElement, dyn, ctx);
  if (!op) return false;
  ops.push({ path: path.slice(), emit: op.emit, reactive: op.reactive });
  return true;
}

interface AttrEmit { emit: (ref: string) => string; reactive: boolean }

function classifyAttrDynamic(
  rawName: string,
  tagName: string,
  isCustomElement: boolean,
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
  // onClick → on
  if (rawName.length > 2 && rawName.startsWith('on') && /[A-Z]/.test(rawName[2]!)) {
    const rest = rawName.slice(2);
    const lower = rest.toLowerCase();
    const evName = NATIVE_DOM_EVENTS.has(lower) ? lower : rest[0]!.toLowerCase() + rest.slice(1);
    ctx.helpersUsed.add('on');
    return { reactive: false, emit: (ref) => `${LOCAL.on}(${ref}, ${JSON.stringify(evName)}, ${expr});` };
  }
  // bind:value, style:--var, attr:foo, prop:foo, classList — not yet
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
      const exprSrc = ctx.source.slice(expr.span.start - ctx.spanBase, expr.span.end - ctx.spanBase);
      // Insert as reactive child — needs a marker placeholder
      sk.push('<!>');
      ctx.helpersUsed.add('insert');
      const markerPath = [...path, ...childPathToRef(childIdx)];
      ops.push({
        path: markerPath,
        reactive: false,
        emit: (ref) => `${LOCAL.insert}(${parentRef(markerPath)}, ${exprSrc}, ${ref});`,
      });
      childIdx++;
      continue;
    }
    if (c.type === 'JSXElement') {
      const tag = getJsxTagName(c.opening?.name);
      if (!tag) return false;
      if (isPascalCase(tag)) {
        // Insert as expression — `_$createComponent(...)`
        const expr = compilePascalCaseElement(c, tag, ctx);
        if (!expr) return false;
        sk.push('<!>');
        ctx.helpersUsed.add('insert');
        const markerPath = [...path, ...childPathToRef(childIdx)];
        ops.push({
          path: markerPath,
          reactive: false,
          emit: (ref) => `${LOCAL.insert}(${parentRef(markerPath)}, ${expr}, ${ref});`,
        });
        childIdx++;
        continue;
      }
      // Intrinsic child — inline serialise
      if (!serializeIntrinsicInto(c, tag, sk, ops, ctx, [...path, ...childPathToRef(childIdx)])) return false;
      childIdx++;
      continue;
    }
    if (c.type === 'JSXFragment') {
      // Inline fragment children at current position
      if (!serializeChildren(c.children ?? [], sk, ops, ctx, path)) return false;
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

function parentRef(path: string[]): string {
  // path resolves a node; parent ref is path without the last step
  if (path.length <= 1) return '_$el';
  const parent = path.slice(0, -1);
  return '_$el' + parent.map((s) => '.' + s).join('');
}

interface Compiled {
  kind: 'expr' | 'string';
  value: string;
}

function compileChildToExpr(c: any, ctx: CompileCtx): Compiled | null {
  if (c.type === 'JSXText') {
    const text = normaliseJsxText(c.value ?? c.raw ?? '');
    return text ? { kind: 'string', value: text } : null;
  }
  if (c.type === 'JSXExpressionContainer') {
    const expr = c.expression;
    if (!expr || expr.type === 'JSXEmptyExpression') return null;
    return { kind: 'expr', value: ctx.source.slice(expr.span.start - ctx.spanBase, expr.span.end - ctx.spanBase) };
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

  // Pre-compute element refs for ops at non-trivial paths
  const refs = new Map<string, string>(); // path-as-string → varname
  refs.set('', '_$el');
  let nextRefId = 1;
  for (const op of ops) {
    if (op.path.length === 0) continue;
    const key = op.path.join('.');
    if (refs.has(key)) continue;
    const name = `_$el${nextRefId++}`;
    refs.set(key, name);
    const access = '_$el' + op.path.map((s) => '.' + s).join('');
    lines.push(`const ${name} = ${access};`);
  }

  for (const op of ops) {
    const ref = refs.get(op.path.join('')) ?? refs.get(op.path.join('.')) ?? '_$el';
    if (op.reactive) {
      ctx.helpersUsed.add('effect');
      lines.push(`${LOCAL.effect}(() => ${op.emit(ref)});`);
    } else {
      const stmt = op.emit(ref);
      if (stmt) lines.push(stmt);
    }
  }
  lines.push(`return _$el;`);
  return `(() => {\n  ${lines.join('\n  ')}\n})()`;
}

// ── final code assembly ───────────────────────────────────────────────────

function applyEdits(ctx: CompileCtx): string {
  // Apply edits in reverse so spans stay valid
  const sorted = ctx.edits.slice().sort((a, b) => b.start - a.start);
  let out = ctx.source;
  for (const e of sorted) {
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
  }

  // Inject import + template hoists at top
  const importStmt = buildImportStatement(ctx);
  const templateDecls = Array.from(ctx.templates.entries())
    .map(([html, name]) => `const ${name} = /* @__PURE__ */ ${LOCAL.template}(${JSON.stringify(html)});`)
    .join('\n');

  return `${importStmt}\n${templateDecls}\n${out}`;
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
    case 'setProp':         return '_$setProp';
    case 'setBool':         return '_$setBool';
    case 'style':           return '_$style';
    case 'styleProp':       return '_$styleProp';
    case 'classList':       return '_$classList';
    case 'on':              return '_$on';
    case 'ref':             return '_$ref';
    case 'mapArray':        return '_$mapArray';
    case 'createComponent': return '_$createComponent';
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
    return { kind: 'dyn', value: ctx.source.slice(e.span.start - ctx.spanBase, e.span.end - ctx.spanBase) };
  }
  return { kind: 'dyn', value: '' };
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
