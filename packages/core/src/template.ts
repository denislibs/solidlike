import { TEMPLATE, type TemplateResult } from './types.js';
import { commitPart, type Part } from './parts.js';
import { getCurrentInjector, setCurrentInjector } from './injector.js';

/**
 * Tagged template literal that returns a {@link TemplateResult}. Auto-detects
 * reactive interpolations: signals subscribe, functions become reactive thunks,
 * primitives stay static. Supports Lit-style attribute prefixes:
 * `attr=`, `?bool=`, `.prop=`, `@event=`, plus magic `key=` and `ref=`.
 *
 * @example
 * ```ts
 * const count = signal(0);
 * html`<button @click=${() => count.value++}>${count}</button>`
 * ```
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): TemplateResult {
  return { strings, values, [TEMPLATE]: true } as unknown as TemplateResult;
}

export function isTemplateResult(value: unknown): value is TemplateResult {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[TEMPLATE] === true;
}

export type PartKind = 'child' | 'attribute' | 'boolean' | 'property' | 'event';

export interface PartMeta {
  kind: PartKind;
  path: number[];
  name?: string;
}

export interface ParsedTemplate {
  fragment: DocumentFragment;
  parts: PartMeta[];
  keyIndex: number | undefined;   // NEW: index in `values` of the root-level `key=` attribute, if present
}

const MARKER_PREFIX = 'flint$';
const CHILD_MARKER = `<!--${MARKER_PREFIX}-->`;
// `$` in MARKER_PREFIX is a regex metacharacter — escape it explicitly
const ATTR_MARKER_RE = /flint\$(\d+)/;

const cache = new WeakMap<TemplateStringsArray, ParsedTemplate>();

export function parseTemplate(result: TemplateResult): ParsedTemplate {
  const cached = cache.get(result.strings);
  if (cached) return cached;
  const parsed = compile(result.strings);
  cache.set(result.strings, parsed);
  return parsed;
}

function compile(strings: TemplateStringsArray): ParsedTemplate {
  let raw = '';
  for (let i = 0; i < strings.length; i++) {
    raw += strings[i];
    if (i < strings.length - 1) {
      raw += isInsideOpenTag(raw)
        ? `${MARKER_PREFIX}${i}`
        : CHILD_MARKER;
    }
  }
  const tpl = document.createElement('template');
  // Save/restore currentInjector: setting innerHTML causes happy-dom's XMLParser
  // to call document.createElementNS for each custom element, running their
  // constructors and leaving currentInjector pointing at the probe's injector.
  const prevInjector = getCurrentInjector();
  tpl.innerHTML = raw;
  setCurrentInjector(prevInjector);
  const fragment = tpl.content;
  const parts: PartMeta[] = [];
  walk(fragment, [], parts, strings);
  let keyIndex: number | undefined;
  for (let i = 0; i < parts.length; i++) {
    const meta = parts[i]!;
    if (meta.kind === 'attribute' && meta.name === 'key' && meta.path.length === 1) {
      keyIndex = i;
      break;
    }
  }
  return { fragment, parts, keyIndex };
}

function isInsideOpenTag(s: string): boolean {
  return s.lastIndexOf('<') > s.lastIndexOf('>');
}

function walk(node: Node, path: number[], parts: PartMeta[], strings: TemplateStringsArray): void {
  if (node.nodeType === 8 && (node as Comment).data === MARKER_PREFIX) {
    parts.push({ kind: 'child', path: [...path] });
    return;
  }
  if (node.nodeType === 1) {
    const el = node as Element;
    const toRemove: string[] = [];
    for (const attr of [...el.attributes]) {
      const markerOnName = ATTR_MARKER_RE.exec(attr.name);
      const markerOnVal = ATTR_MARKER_RE.exec(attr.value);
      const m = markerOnName ?? markerOnVal;
      if (m) {
        const holeIndex = +m[1]!;
        const rawName = guessAttrName(strings, holeIndex);
        const kind: PartKind =
          rawName.startsWith('@') ? 'event'
          : rawName.startsWith('.') ? 'property'
          : rawName.startsWith('?') ? 'boolean'
          : 'attribute';
        const name = (kind === 'attribute') ? rawName : rawName.slice(1);
        parts.push({ kind, path: [...path], name });
        toRemove.push(attr.name);
      }
    }
    for (const n of toRemove) el.removeAttribute(n);
    let i = 0;
    for (const child of [...el.childNodes]) walk(child, [...path, i++], parts, strings);
    return;
  }
  let i = 0;
  for (const child of [...node.childNodes]) walk(child, [...path, i++], parts, strings);
}

function guessAttrName(strings: TemplateStringsArray, holeIndex: number): string {
  const before = strings[holeIndex] ?? '';
  const attrRe = /([@.?]?[\w-]+)\s*=\s*$/;
  const m = attrRe.exec(before);
  if (!m) throw new Error(`Flint: cannot determine attribute name for hole ${holeIndex}`);
  return m[1]!;
}

export function resolvePath(root: Node, path: number[]): Node {
  let n: Node = root;
  for (const i of path) n = n.childNodes[i]!;
  return n;
}

export interface MountedTemplate {
  parts: Part[];
  values: unknown[];
}

export function mount(host: Node, result: TemplateResult): MountedTemplate {
  const parsed = parseTemplate(result);
  // Save/restore currentInjector: cloneNode(true) causes happy-dom's NodeFactory
  // to call constructors for each cloned custom element, leaving currentInjector
  // pointing at the clone's injector instead of the rendering component's injector.
  const prevInjectorMount = getCurrentInjector();
  // Use importNode (not cloneNode) to copy the parsed fragment into the main
  // document. cloneNode keeps the clone in the <template>'s separate inert
  // document where custom elements are NOT upgraded; importNode crosses the
  // document boundary and upgrades any registered custom elements as a side
  // effect. Without this, .prop=${...} bindings would write into pre-upgrade
  // plain properties that get clobbered when fields initialise on first
  // connection.
  const fragment = document.importNode(parsed.fragment, true) as DocumentFragment;
  setCurrentInjector(prevInjectorMount);
  const parts: Part[] = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  host.appendChild(fragment);
  for (let i = 0; i < parts.length; i++) commitPart(parts[i]!, result.values[i]);
  return { parts, values: [...result.values] };
}

export function getKey(result: TemplateResult): unknown | undefined {
  const parsed = parseTemplate(result);
  return parsed.keyIndex !== undefined ? result.values[parsed.keyIndex] : undefined;
}

export function createPartFromMeta(fragment: Node, meta: PartMeta): Part {
  const node = resolvePath(fragment, meta.path);
  switch (meta.kind) {
    case 'child':     return { kind: 'child', node: node as Comment, current: undefined, mounted: [] };
    case 'attribute': return { kind: 'attribute', node: node as Element, name: meta.name!, current: undefined };
    case 'boolean':   return { kind: 'boolean',   node: node as Element, name: meta.name!, current: undefined };
    case 'property':  return { kind: 'property',  node: node as Element, name: meta.name!, current: undefined };
    case 'event':     return { kind: 'event',     node: node as Element, name: meta.name!, current: undefined };
  }
}
