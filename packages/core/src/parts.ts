import { isSignal } from './utils.js';
import { effect } from './signal.js';
import { isTemplateResult, parseTemplate, createPartFromMeta } from './template.js';
import type { TemplateResult } from './types.js';
import { reconcile } from './reconciler.js';
import type { MountedItem, Renderable } from './reconciler.js';
import { getCurrentInjector, setCurrentInjector } from './injector.js';
import { JSX_NODE } from './jsx-types.js';
import { isDevMode } from './dev.js';

function isJSXNodeShape(value: unknown): boolean {
  return value !== null && typeof value === 'object'
    && (value as { [key: symbol]: unknown })[JSX_NODE] === true;
}

function isRenderable(value: unknown): boolean {
  return isTemplateResult(value) || isJSXNodeShape(value);
}

/** Optional materializer registered by the JSX runtime (see jsx-mount.ts).
 *  When non-null, ChildPart.writeChild calls it for any value that looks like
 *  a JSX node; the materializer renders to a DocumentFragment and returns the
 *  resulting nodes/parts so they participate in the same dispose lifecycle as
 *  TemplateResult subtrees. Kept here as a back-channel so parts.ts has zero
 *  hard dependency on JSX — if no one imports the JSX runtime, this stays
 *  null and the cost is one undefined-check per writeChild call. */
let jsxMaterializer:
  | ((raw: unknown, parentNs?: string | null) => { fragment: DocumentFragment; nodes: Node[]; parts: Part[] } | null)
  | null = null;

export function _setJSXMaterializer(
  fn: ((raw: unknown, parentNs?: string | null) => { fragment: DocumentFragment; nodes: Node[]; parts: Part[] } | null) | null,
): void {
  jsxMaterializer = fn;
}

export type Part = ChildPart | AttributePart | BooleanPart | PropertyPart | EventPart;

export interface ChildPart {
  kind: 'child';
  node: Comment | Text;
  holeIndex: number;
  current: unknown;
  mounted: Node[];
  cleanup?: () => void;
  subParts?: Part[];   // child parts created when mounting a nested TemplateResult; disposed before next write
  items?: MountedItem[];
}
export interface AttributePart {
  kind: 'attribute';
  node: Element;
  name: string;
  holeIndex: number;
  /** Multi-hole pattern: literal segments interleaved with hole indices. */
  pattern?: (string | number)[];
  current: unknown;
  cleanup?: () => void;
}
export interface BooleanPart   { kind: 'boolean';   node: Element; name: string; holeIndex: number; current: unknown; cleanup?: () => void; }
export interface PropertyPart  { kind: 'property';  node: Element; name: string; holeIndex: number; current: unknown; cleanup?: () => void; }
export interface EventPart     { kind: 'event';     node: Element; name: string; holeIndex: number; current: unknown; }

/** Commit a single-hole part with the given value. Used by tests and by
 *  `commitFromValues` for non-pattern parts. */
export function commitPart(part: Part, value: unknown): void {
  switch (part.kind) {
    case 'child':     return commitChild(part, value);
    case 'attribute': return commitAttribute(part, value);
    case 'boolean':   return commitBoolean(part, value);
    case 'property':  return commitProperty(part, value);
    case 'event':     return commitEvent(part, value);
  }
}

/** Commit a part by resolving its `holeIndex` (or `pattern`) against the
 *  template's full `values` array. Used internally by mount/reconcile. */
export function commitFromValues(part: Part, values: readonly unknown[]): void {
  if (part.kind === 'attribute' && part.pattern) {
    return commitMultiAttribute(part, values);
  }
  commitPart(part, values[part.holeIndex]);
}

function commitChild(part: ChildPart, value: unknown): void {
  // Effect lifecycle: this part's cleanup is disposed by Component on unmount via disposePart, or by the next commit.
  // owned:false — registering with the injector would accumulate stale cleanup
  // entries on every reconcile pass; parts already manage their own disposal.
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  if (isSignal(value)) {
    part.cleanup = effect(() => {
      try { writeChild(part, (value as { value: unknown }).value); }
      catch (e) { writeRenderError(part, e); }
    }, { owned: false });
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => {
      try { writeChild(part, (value as () => unknown)()); }
      catch (e) { writeRenderError(part, e); }
    }, { owned: false });
    return;
  }
  writeChild(part, value);
}

function writeRenderError(part: ChildPart, err: unknown): void {
  console.error('Flint: reactive render threw — replaced subtree with error placeholder', err);
  // In production we keep silent on the DOM side — surfacing an inline,
  // styled "render error" span exposes implementation details to end users
  // and looks like a Flint bug. The error is still logged. Dev mode renders
  // a visible placeholder so failures don't disappear during development.
  if (!isDevMode()) {
    writeChild(part, null);
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  const wrapper = document.createElement('span');
  wrapper.style.cssText = 'display:inline-block;padding:2px 6px;background:#fee;color:#900;border:1px solid #f88;border-radius:4px;font:12px ui-monospace,monospace';
  wrapper.textContent = `⚠️ render error: ${message}`;
  writeChild(part, wrapper);
}

function writeChild(part: ChildPart, raw: unknown): void {
  // Array branch: reconcile against existing items.
  if (Array.isArray(raw)) {
    // detach any prior single-mounted (non-array) state
    if (part.subParts) {
      for (const sub of part.subParts) disposePart(sub);
      delete part.subParts;
    }
    if (!part.items) {
      for (const n of part.mounted) (n as ChildNode).remove?.();
      part.mounted = [];
      part.items = [];
    }
    // Accept both TemplateResult and JSX nodes — reconciler handles both,
    // including keyed reordering across mixed arrays.
    const results = raw.filter(isRenderable) as Renderable[];
    part.items = reconcile(part.node.parentNode!, part.node, part.items, results);
    return;
  }

  // Leaving array mode: dispose all items if we had them
  if (part.items && part.items.length) {
    for (const item of part.items) {
      for (const sub of item.parts) disposePart(sub);
      for (const n of item.nodes) (n as ChildNode).remove?.();
    }
    delete part.items;
  } else if (part.items) {
    delete part.items;
  }

  // Existing tear-down
  if (part.subParts) {
    for (const sub of part.subParts) disposePart(sub);
    delete part.subParts;
  }
  for (const n of part.mounted) (n as ChildNode).remove?.();
  part.mounted = [];

  if (raw == null || raw === false || raw === true) {
    return;
  }
  if (raw instanceof Node) {
    insertBefore(part, raw);
    part.mounted = [raw];
    return;
  }
  if (isTemplateResult(raw)) {
    const sub = renderToFragment(raw);
    insertBefore(part, sub.fragment);
    part.mounted = sub.nodes;
    part.subParts = sub.parts;
    return;
  }
  // JSX node? Materializer is null unless the JSX runtime is imported somewhere
  // in the bundle — keeps parts.ts free of a hard JSX dependency.
  if (jsxMaterializer) {
    // Inherit parent's namespace so reactive JSX inside <svg>/<math> mounts in
    // the right namespace (e.g. <svg><g>${() => jsx('circle', ...)}</g></svg>).
    const parentNs = (part.node.parentNode as Element | null)?.namespaceURI ?? null;
    const sub = jsxMaterializer(raw, parentNs);
    if (sub) {
      insertBefore(part, sub.fragment);
      part.mounted = sub.nodes;
      part.subParts = sub.parts;
      return;
    }
  }
  const text = String(raw);
  const t = document.createTextNode(text);
  insertBefore(part, t);
  part.mounted = [t];
}

function insertBefore(part: ChildPart, what: Node): void {
  part.node.parentNode!.insertBefore(what, part.node);
}

function renderToFragment(result: TemplateResult): { fragment: DocumentFragment; nodes: Node[]; parts: Part[] } {
  const parsed = parseTemplate(result);
  // importNode (instead of cloneNode) crosses from the <template>'s inert
  // document into the main one and upgrades registered custom elements as a
  // side effect — see template.ts mount() for the full reasoning.
  const fragment = document.importNode(parsed.fragment, true) as DocumentFragment;
  const nodes = [...fragment.childNodes];
  const parts = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  for (const part of parts) commitFromValues(part, result.values);
  return { fragment, nodes, parts };
}

export function disposePart(part: Part): void {
  if ('cleanup' in part && part.cleanup) {
    part.cleanup();
    delete part.cleanup;
  }
  if (part.kind === 'child') {
    if (part.subParts) {
      for (const sub of part.subParts) disposePart(sub);
      delete part.subParts;
    }
    if (part.items) {
      for (const item of part.items) {
        for (const sub of item.parts) disposePart(sub);
      }
      delete part.items;
    }
  }
  if (part.kind === 'event' && part.current) {
    part.node.removeEventListener(part.name, part.current as EventListener);
    part.current = undefined;
  }
  if (part.kind === 'attribute' && part.name === 'ref') {
    const cur = part.current;
    if (cur && typeof cur === 'object' && 'current' in (cur as object)) {
      (cur as { current: unknown }).current = null;
    } else if (typeof cur === 'function') {
      (cur as (el: Element | null) => void)(null);
    }
    part.current = undefined;
  }
}

function reactive(part: { current: unknown; cleanup?: () => void }, value: unknown, write: (raw: unknown) => void): void {
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  const owner = getCurrentInjector(); // captured once at part-commit time
  if (isSignal(value)) {
    part.cleanup = effect(() => {
      const prev = setCurrentInjector(owner);
      try { write((value as { value: unknown }).value); } finally { setCurrentInjector(prev); }
    }, { owned: false });
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => {
      const prev = setCurrentInjector(owner);
      try { write((value as () => unknown)()); } finally { setCurrentInjector(prev); }
    }, { owned: false });
    return;
  }
  write(value);
}

function commitAttribute(part: AttributePart, value: unknown): void {
  if (part.name === 'key') { part.current = value; return; }
  if (part.name === 'ref') { commitRef(part, value); return; }
  reactive(part, value, (raw) => {
    const str = raw == null || raw === false ? null : String(raw);
    if (str === null) part.node.removeAttribute(part.name);
    else part.node.setAttribute(part.name, str);
    part.current = raw;
  });
}

function attrSegToString(v: unknown): string {
  if (v == null || v === false || v === true) return '';
  return String(v);
}

function commitMultiAttribute(part: AttributePart, values: readonly unknown[]): void {
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  const owner = getCurrentInjector();
  const pattern = part.pattern!;

  // Single combined effect: reading every signal/function inside subscribes
  // them all in one go. Whenever any updates, the whole attribute is rewritten.
  part.cleanup = effect(() => {
    const prev = setCurrentInjector(owner);
    try {
      let out = '';
      for (const seg of pattern) {
        if (typeof seg === 'string') { out += seg; continue; }
        const v = values[seg];
        if (isSignal(v))                  out += attrSegToString((v as { value: unknown }).value);
        else if (typeof v === 'function') out += attrSegToString((v as () => unknown)());
        else                              out += attrSegToString(v);
      }
      part.node.setAttribute(part.name, out);
      part.current = out;
    } finally {
      setCurrentInjector(prev);
    }
  }, { owned: false });
}

function commitBoolean(part: BooleanPart, value: unknown): void {
  reactive(part, value, (raw) => {
    part.node.toggleAttribute(part.name, !!raw);
    part.current = raw;
  });
}

// commitProperty has a special rule for cross-component reactivity:
// if the target child element already has a Signal at this property
// (e.g. a child Component that declared `text = signal('')`), we write
// into its `.value` rather than overwriting the field. This preserves
// the child's own reactive subscriptions; the child's render keeps reading
// from its own Signal, and parent updates flow through transparently.
// Without this rule, `<child .text=${this.text}>` would replace the child's
// signal field with a plain value and break its reactivity.
function commitProperty(part: PropertyPart, value: unknown): void {
  reactive(part, value, (raw) => {
    const target = part.node as unknown as Record<string, unknown>;
    // If the target property is itself a signal, write into its .value so
    // the child component's reactive render stays subscribed to its own signal.
    // For input() signals, .value is a throwing setter; route through the
    // internal __setFromAttr trusted-write path instead.
    const sig = target[part.name];
    if (isSignal(sig)) {
      const trusted = sig as { value: unknown; __setFromAttr?: (v: unknown) => void };
      if (typeof trusted.__setFromAttr === 'function') {
        trusted.__setFromAttr(raw);
      } else {
        trusted.value = raw;
      }
    } else {
      target[part.name] = raw;
    }
    part.current = raw;
  });
}

function commitRef(part: AttributePart, value: unknown): void {
  // Refs accept three shapes:
  //   - RefObject `{ current: null }` — we write the element into `.current`
  //   - callback `(el) => void` — we call it with the element
  //   - Signal of either — we subscribe and re-attach on change
  //
  // Note that we DON'T treat plain functions as thunks here (unlike other
  // commits): a function passed to `ref=` is a callback ref by convention.
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  if (isSignal(value)) {
    const owner = getCurrentInjector();
    part.cleanup = effect(() => {
      const prev = setCurrentInjector(owner);
      try { attachRef(part, (value as { value: unknown }).value); }
      finally { setCurrentInjector(prev); }
    }, { owned: false });
    return;
  }
  attachRef(part, value);
}

function attachRef(part: AttributePart, value: unknown): void {
  const prev = part.current;
  if (prev && typeof prev === 'object' && 'current' in (prev as object)) {
    (prev as { current: unknown }).current = null;
  } else if (typeof prev === 'function') {
    (prev as (el: Element | null) => void)(null);
  }
  if (value && typeof value === 'object' && 'current' in (value as object)) {
    (value as { current: Element }).current = part.node;
  } else if (typeof value === 'function') {
    (value as (el: Element) => void)(part.node);
  }
  part.current = value;
}

function commitEvent(part: EventPart, value: unknown): void {
  // Listener lifecycle: removed at unmount by Component via disposePart, or replaced on the next commit.
  if (part.current) part.node.removeEventListener(part.name, part.current as EventListener);
  if (value == null) {
    part.current = undefined;
    return;
  }
  if (typeof value !== 'function') {
    throw new TypeError(`Flint: @${part.name} expects a function listener; got ${typeof value}. ` +
      `If you have a reactive value, use a regular function that reads it: @${part.name}=\${() => doSomething(signal.value)}.`);
  }
  part.node.addEventListener(part.name, value as EventListener);
  part.current = value;
}
