import { TEMPLATE, type TemplateResult } from './types.js';
import { commitFromValues, type Part } from './parts.js';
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
  /** Index into the template's `values` array consumed by this part. For
   *  multi-hole attribute patterns this is the FIRST hole of the pattern. */
  holeIndex: number;
  /** For attribute parts mixing literal text with one or more interpolations.
   *  Strings are literal segments; numbers are hole indices into `values`. */
  pattern?: (string | number)[];
}

export interface ParsedTemplate {
  fragment: DocumentFragment;
  parts: PartMeta[];
  /** Index into `values` of the root-level `key=` attribute, if present. */
  keyIndex: number | undefined;
}

const MARKER_PREFIX = 'flint$';
// `$` in MARKER_PREFIX is a regex metacharacter — escape it explicitly
const ATTR_MARKER_RE = /flint\$(\d+)/;
const ATTR_MARKER_RE_G = /flint\$(\d+)/g;
const CHILD_MARKER_RE = /^flint\$(\d+)$/;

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
      // Numbered child markers let walk() recover the hole index without
      // assuming positional ordering across attribute multi-holes.
      raw += isInsideOpenTag(raw)
        ? `${MARKER_PREFIX}${i}`
        : `<!--${MARKER_PREFIX}${i}-->`;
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
  for (const meta of parts) {
    if (meta.kind === 'attribute' && meta.name === 'key' && meta.path.length === 1) {
      keyIndex = meta.holeIndex;
      break;
    }
  }
  return { fragment, parts, keyIndex };
}

function isInsideOpenTag(s: string): boolean {
  return s.lastIndexOf('<') > s.lastIndexOf('>');
}

function walk(node: Node, path: number[], parts: PartMeta[], strings: TemplateStringsArray): void {
  if (node.nodeType === 8) {
    const m = CHILD_MARKER_RE.exec((node as Comment).data);
    if (m) { parts.push({ kind: 'child', path: [...path], holeIndex: +m[1]! }); return; }
  }
  if (node.nodeType === 1) {
    const el = node as Element;
    const toRemove: string[] = [];
    for (const attr of [...el.attributes]) {
      const markerOnName = ATTR_MARKER_RE.exec(attr.name);
      const markerOnVal = ATTR_MARKER_RE.exec(attr.value);
      if (!markerOnName && !markerOnVal) continue;

      // Marker-on-name covers cases where the entire attribute is interpolated
      // (e.g. `${spread}` after the tag name). The original prefix is recovered
      // from the source strings via guessAttrName(). Single-hole only.
      if (markerOnName) {
        const holeIndex = +markerOnName[1]!;
        const rawName = guessAttrName(strings, holeIndex);
        const { kind, name } = parseAttrPrefix(rawName);
        parts.push({ kind, path: [...path], name, holeIndex });
        toRemove.push(attr.name);
        continue;
      }

      // Marker(s) in attr value: attr.name carries the original prefix verbatim.
      const rawName = attr.name;
      const { kind, name } = parseAttrPrefix(rawName);

      // Collect all hole positions inside the value to detect multi/mixed.
      ATTR_MARKER_RE_G.lastIndex = 0;
      const matches: Array<{ index: number; holeIndex: number; length: number }> = [];
      let mm: RegExpExecArray | null;
      while ((mm = ATTR_MARKER_RE_G.exec(attr.value))) {
        matches.push({ index: mm.index, holeIndex: +mm[1]!, length: mm[0].length });
      }

      const isPureSingle = matches.length === 1
        && matches[0]!.index === 0
        && matches[0]!.length === attr.value.length;

      if (isPureSingle) {
        parts.push({ kind, path: [...path], name, holeIndex: matches[0]!.holeIndex });
      } else {
        if (kind !== 'attribute') {
          throw new Error(
            `Flint: ${kind} binding "${rawName}" cannot mix literal text with interpolation. ` +
            `Use a single ${kind === 'event' ? 'function' : 'expression'} value.`,
          );
        }
        const pattern: (string | number)[] = [];
        let cursor = 0;
        for (const hit of matches) {
          if (hit.index > cursor) pattern.push(attr.value.slice(cursor, hit.index));
          pattern.push(hit.holeIndex);
          cursor = hit.index + hit.length;
        }
        if (cursor < attr.value.length) pattern.push(attr.value.slice(cursor));
        parts.push({ kind, path: [...path], name, holeIndex: matches[0]!.holeIndex, pattern });
      }
      toRemove.push(attr.name);
    }
    for (const n of toRemove) el.removeAttribute(n);
    let i = 0;
    for (const child of [...el.childNodes]) walk(child, [...path, i++], parts, strings);
    return;
  }
  let i = 0;
  for (const child of [...node.childNodes]) walk(child, [...path, i++], parts, strings);
}

function parseAttrPrefix(rawName: string): { kind: PartKind; name: string } {
  if (rawName.startsWith('@')) return { kind: 'event',    name: rawName.slice(1) };
  if (rawName.startsWith('.')) return { kind: 'property', name: rawName.slice(1) };
  if (rawName.startsWith('?')) return { kind: 'boolean',  name: rawName.slice(1) };
  return { kind: 'attribute', name: rawName };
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
  /** Custom-element-named tags (containing a dash) found in the static
   *  template. Used by the dev validator to attribute tags to the component
   *  whose render() actually produced them — independently of where they
   *  end up after slot projection or composition. */
  customTags: ReadonlySet<string>;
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
  // Snapshot custom-element tags BEFORE appendChild — once appended the
  // fragment is empty and child custom-elements may have started their own
  // lifecycle, complicating the walk.
  const customTags = collectCustomTags(fragment);
  setCurrentInjector(prevInjectorMount);
  const parts: Part[] = parsed.parts.map((meta) => createPartFromMeta(fragment, meta));
  host.appendChild(fragment);
  for (const part of parts) commitFromValues(part, result.values);
  return { parts, values: [...result.values], customTags };
}

/** Collect every custom-element-named tag (contains `-`) in the fragment.
 *  Returns a Set of lowercase tag names — these are the components this
 *  template literal statically references. */
function collectCustomTags(fragment: DocumentFragment): Set<string> {
  const tags = new Set<string>();
  const walker = (fragment.ownerDocument ?? document).createTreeWalker(
    fragment,
    1, // NodeFilter.SHOW_ELEMENT
  );
  let node = walker.nextNode() as Element | null;
  while (node) {
    const tag = node.tagName.toLowerCase();
    if (tag.includes('-')) tags.add(tag);
    node = walker.nextNode() as Element | null;
  }
  return tags;
}

export function getKey(result: TemplateResult): unknown | undefined {
  const parsed = parseTemplate(result);
  return parsed.keyIndex !== undefined ? result.values[parsed.keyIndex] : undefined;
}

export function createPartFromMeta(fragment: Node, meta: PartMeta): Part {
  const node = resolvePath(fragment, meta.path);
  const holeIndex = meta.holeIndex;
  switch (meta.kind) {
    case 'child':     return { kind: 'child',     node: node as Comment, holeIndex, current: undefined, mounted: [] };
    case 'attribute': return meta.pattern
      ? { kind: 'attribute', node: node as Element, name: meta.name!, holeIndex, pattern: meta.pattern, current: undefined }
      : { kind: 'attribute', node: node as Element, name: meta.name!, holeIndex, current: undefined };
    case 'boolean':   return { kind: 'boolean',   node: node as Element, name: meta.name!, holeIndex, current: undefined };
    case 'property':  return { kind: 'property',  node: node as Element, name: meta.name!, holeIndex, current: undefined };
    case 'event':     return { kind: 'event',     node: node as Element, name: meta.name!, holeIndex, current: undefined };
  }
}
