/**
 * JSX → DOM mount path. Recursive — creates real DOM nodes, applies props
 * with smart routing, and attaches reactive bindings (Signal/thunk children
 * and prop values flow through the same `parts.ts` machinery used by tagged
 * templates).
 *
 * Side effect on import: registers a materializer with `parts.ts` so JSX
 * nodes embedded inside template `${}` slots (or other JSX trees) render
 * correctly. Tree-shaken away if JSX is never imported.
 */

import { isSignal } from './utils.js';
import { isJSXNode, Fragment } from './jsx-runtime.js';
import type { JSXNode } from './jsx-types.js';
import { classifyProp } from './jsx-prop-routing.js';
import { isControlFlow } from './control-flow.js';
import { effect } from './signal.js';
import type { Signal } from './types.js';
import type {
  Part, ChildPart, AttributePart, BooleanPart, PropertyPart, EventPart,
} from './parts.js';
import { commitPart, disposePart, _setJSXMaterializer } from './parts.js';
import { _setJSXRenderer } from './component.js';
import { _setJSXMountForReconciler, _setJSXPatchForReconciler } from './reconciler.js';
import { mount, isTemplateResult, type MountedTemplate } from './template.js';

/** Result of mounting a JSX subtree: realised top-level nodes and the
 *  reactive parts that need disposal. */
export interface MountedJSX {
  /** Top-level nodes inserted into the container (one for a single element,
   *  many for a Fragment). */
  nodes: Node[];
  /** Reactive parts to dispose on unmount. */
  parts: Part[];
}

/** Mount a JSX node tree into `container`. Returns the inserted nodes + the
 *  reactive parts that need cleanup later. */
export function mountJSX(node: JSXNode, container: Node): MountedJSX {
  return mountJSXNode(node, container);
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

/** Get the XML namespace a child should inherit from this parent context.
 *  - `<svg>` opens the SVG namespace for the whole subtree
 *  - `<math>` opens the MathML namespace
 *  - `<foreignObject>` inside SVG switches back to HTML for its children
 *  - everything else propagates the parent's namespace
 */
function childNamespace(tag: string, current: string | null): string | null {
  if (tag === 'svg') return SVG_NS;
  if (tag === 'math') return MATHML_NS;
  if (tag === 'foreignObject') return null;
  return current;
}

function mountJSXNode(node: JSXNode, container: Node, namespace: string | null = null): MountedJSX {
  // Fragment: render children straight into the container without a wrapper.
  if (node.type === (Fragment as unknown as symbol)) {
    return mountChildren(node.children, container, namespace);
  }

  // Control-flow components (`<Show>`, `<For>`, `<Switch>` …) are branded
  // functions. Invoke with props + materialised children, then mount the
  // returned value via the normal child mounter — typically a thunk so
  // the result is reactive without a JSX-level lazy mechanism.
  if (isControlFlow(node.type)) {
    const children = materialiseChildrenForControlFlow(node.children);
    const result = node.type({ ...node.props, children });
    return mountChild(result, container, namespace);
  }

  if (typeof node.type !== 'string') {
    throw new TypeError(
      `Flint JSX: element type must be a string tag (lowercase Custom Element ` +
      `name or HTML tag); got ${String(node.type)}. Function/class components ` +
      `aren't supported — Flint components are Custom Elements, referenced by ` +
      `their @Component selector.`,
    );
  }

  const tag = node.type;
  // The element's OWN namespace is what its parent context inherits down to
  // it, with the special case that <svg> / <math> open their own namespace
  // (whether they appear at the top level or nested in HTML).
  const elementNs = tag === 'svg' ? SVG_NS
                  : tag === 'math' ? MATHML_NS
                  : namespace;
  const el = elementNs
    ? document.createElementNS(elementNs, tag)
    : document.createElement(tag);

  const parts: Part[] = [];

  // Apply props. classifyProp tells us whether the prop is an event listener,
  // ref, attribute, boolean attribute, or property — and what name to use.
  for (const [propName, value] of Object.entries(node.props)) {
    const part = applyProp(el, propName, value, tag);
    if (part) parts.push(part);
  }

  // Children inherit the namespace context this element established.
  const childNs = childNamespace(tag, elementNs);
  const childResult = mountChildren(node.children, el, childNs);
  parts.push(...childResult.parts);

  container.appendChild(el);
  return { nodes: [el], parts };
}

function applyProp(el: Element, propName: string, value: unknown, tag: string): Part | null {
  const route = classifyProp(propName, tag);

  switch (route.kind) {
    case 'ignored':
      return null;

    case 'ref': {
      // Reuse the AttributePart 'ref' code path — commitPart handles
      // function refs and RefObject identically to tagged templates.
      const part: AttributePart = {
        kind: 'attribute', node: el, name: 'ref', holeIndex: 0, current: undefined,
      };
      commitPart(part, value);
      return part;
    }

    case 'event': {
      const part: EventPart = {
        kind: 'event', node: el, name: route.name, holeIndex: 0, current: undefined,
      };
      commitPart(part, value);
      return part;
    }

    case 'attribute': {
      const part: AttributePart = {
        kind: 'attribute', node: el, name: route.name, holeIndex: 0, current: undefined,
      };
      commitPart(part, value);
      return part;
    }

    case 'boolean': {
      const part: BooleanPart = {
        kind: 'boolean', node: el, name: route.name, holeIndex: 0, current: undefined,
      };
      commitPart(part, value);
      return part;
    }

    case 'property': {
      const part: PropertyPart = {
        kind: 'property', node: el, name: route.name, holeIndex: 0, current: undefined,
      };
      commitPart(part, value);
      return part;
    }

    case 'bind': {
      // Two-way input binding. Requires a Signal so we can write back on
      // every `input` event. The signal-to-element direction is wired
      // through commitProperty (so existing routing for `value`/`checked`
      // etc. applies); the element-to-signal direction is a single
      // listener on the 'input' event.
      if (!isSignal(value)) {
        throw new TypeError(
          `Flint: bind:${route.name} expects a Signal; got ${typeof value}. ` +
          `Two-way binding requires a writable Signal so the runtime can ` +
          `write back on user input.`,
        );
      }
      const sig = value as Signal<unknown> & { value: unknown };
      const propName = route.name;
      const part: PropertyPart = {
        kind: 'property', node: el, name: propName, holeIndex: 0, current: undefined,
      };
      // Signal → element via the standard property commit path.
      commitPart(part, sig);
      // Element → signal on input. 'input' fires synchronously for
      // text-likes, checkboxes, radios and selects in modern browsers.
      const listener = (ev: Event): void => {
        const target = ev.target as unknown as Record<string, unknown>;
        sig.value = target[propName];
      };
      el.addEventListener('input', listener);
      // Chain the listener removal into the part's cleanup so unmount
      // (disposePart) detaches both the signal effect and the listener.
      const previous = part.cleanup;
      part.cleanup = () => {
        if (previous) previous();
        el.removeEventListener('input', listener);
      };
      return part;
    }

    case 'style-var': {
      // Reactive CSS property/variable. `route.name` is verbatim from the
      // source: `style:--hue` → '--hue', `style:color` → 'color'.
      const style = (el as HTMLElement).style;
      const apply = (raw: unknown): void => {
        if (raw == null || raw === false) style.removeProperty(route.name);
        else style.setProperty(route.name, String(raw));
      };
      const part: AttributePart = {
        kind: 'attribute', node: el, name: route.name, holeIndex: 0, current: undefined,
      };
      if (isSignal(value)) {
        part.cleanup = effect(() => apply((value as { value: unknown }).value));
      } else if (typeof value === 'function') {
        part.cleanup = effect(() => apply((value as () => unknown)()));
      } else {
        apply(value);
      }
      return part;
    }
  }
}

function mountChildren(children: unknown, container: Node, namespace: string | null = null): MountedJSX {
  const out: MountedJSX = { nodes: [], parts: [] };
  for (const child of normalizeChildren(children)) {
    const sub = mountChild(child, container, namespace);
    out.nodes.push(...sub.nodes);
    out.parts.push(...sub.parts);
  }
  return out;
}

function normalizeChildren(children: unknown): unknown[] {
  if (children == null || children === false || children === true) return [];
  if (Array.isArray(children)) {
    // Flatten one level — JSX often produces nested arrays via `.map`.
    const flat: unknown[] = [];
    for (const c of children) {
      if (c == null || c === false || c === true) continue;
      if (Array.isArray(c)) flat.push(...c.filter(notEmpty));
      else flat.push(c);
    }
    return flat;
  }
  return [children];
}

function notEmpty(x: unknown): boolean {
  return x != null && x !== false && x !== true;
}

/** Children of a control-flow component need to reach the function as
 *  callable values, not as JSX nodes. We invoke any nested control-flow
 *  JSXNode (e.g. `<Match>` inside `<Switch>`) up-front so the parent
 *  function sees the brand markers, not the raw nodes. Other children
 *  (thunks, primitives, regular JSX) pass through unchanged. */
function materialiseChildrenForControlFlow(children: unknown): unknown {
  if (Array.isArray(children)) {
    return children.map(c => materialiseChildrenForControlFlow(c));
  }
  if (isJSXNode(children) && isControlFlow(children.type)) {
    const inner = materialiseChildrenForControlFlow(children.children);
    return children.type({ ...children.props, children: inner });
  }
  return children;
}

function mountChild(value: unknown, container: Node, namespace: string | null = null): MountedJSX {
  // Static JSX element — recurse directly, no reactive plumbing needed.
  if (isJSXNode(value)) {
    return mountJSXNode(value, container, namespace);
  }

  // Tagged-template result embedded in JSX — delegate to the template mounter.
  if (isTemplateResult(value)) {
    const m = mount(container as Element, value);
    return { nodes: [], parts: m.parts };
  }

  // Signal or thunk → wire through the existing ChildPart machinery so
  // dependency changes re-render the slot (reusing all the work that goes
  // into reactive teardown / re-mount for tagged templates).
  if (isSignal(value) || typeof value === 'function') {
    const marker = document.createComment('jsx');
    container.appendChild(marker);
    const part: ChildPart = {
      kind: 'child', node: marker, holeIndex: 0, current: undefined, mounted: [],
    };
    commitPart(part, value);
    return { nodes: [marker, ...part.mounted], parts: [part] };
  }

  // Primitive — straight text node.
  const text = document.createTextNode(String(value));
  container.appendChild(text);
  return { nodes: [text], parts: [] };
}

/** Dispose a previously-mounted JSX subtree: tears down reactive parts and
 *  removes nodes from the DOM. Symmetric with `mountJSX`. */
export function disposeJSX(mounted: MountedJSX): void {
  for (const part of mounted.parts) disposePart(part);
  for (const node of mounted.nodes) {
    (node as ChildNode).remove?.();
  }
}

// Register with parts.ts so JSX nodes embedded inside tagged-template `${}`
// slots (or signal/thunk children) render correctly. Tree-shaken away
// alongside the rest of this file if JSX isn't imported anywhere.
_setJSXMaterializer((raw, parentNs) => {
  if (!isJSXNode(raw)) return null;
  const fragment = document.createDocumentFragment();
  // Normalise XHTML → null so plain HTML still hits createElement (faster path
  // and consistent with the explicit-null contract used internally).
  const ns = parentNs === 'http://www.w3.org/1999/xhtml' ? null : parentNs ?? null;
  const mounted = mountJSXNode(raw, fragment, ns);
  return { fragment, nodes: mounted.nodes, parts: mounted.parts };
});

// Register with component.ts so `render()` can return a JSXNode directly.
// We synthesise a MountedTemplate-shaped object so Component.disconnect can
// dispose its parts through the same code path as template-rendered components.
// `customTags` is left empty — dev validation of <imports> against JSX is a
// later sprint (would need a walker over the JSXNode tree before mount).
_setJSXRenderer((value, root): MountedTemplate | null => {
  if (!isJSXNode(value)) return null;
  const mounted = mountJSXNode(value, root);
  // `values` is empty: MountedTemplate carries the source template's hole
  // values for tagged literals — JSX doesn't have that array (props/children
  // flow inline). Set required fields with empty defaults.
  return {
    parts: mounted.parts,
    values: [] as unknown[],
    customTags: new Set<string>(),
  };
});

// Register with the reconciler so it can keyed-reorder JSX nodes alongside
// (and mixed with) tagged-template items in arrays passed to ChildPart.
_setJSXMountForReconciler((node, container, parentNs) => {
  // Prefer the explicit `parentNs` passed by the reconciler (the actual list
  // container, which may differ from `container` — the reconciler stages JSX
  // into a DocumentFragment first). Fall back to the container's namespace
  // for non-reconciler callers.
  const candidate = parentNs ?? (container as Element).namespaceURI ?? null;
  const initialNs = candidate === 'http://www.w3.org/1999/xhtml' ? null : candidate;
  const mounted = mountJSXNode(node, container, initialNs);
  return { nodes: mounted.nodes, parts: mounted.parts };
});

/**
 * Re-apply a JSX node onto an existing root Element. The caller has already:
 *   - disposed any prior parts attached to this element
 *   - cleared the element's children
 *
 * We use the new node's tag for routing (props/events/etc) but never recreate
 * the element itself — that's the whole point: DOM identity preserved across
 * keyed-reorder updates.
 *
 * Children inherit the namespace of the existing target — if it was an SVG
 * element, children mount in the SVG namespace.
 */
function patchJSXOnElement(node: JSXNode, target: Element): Part[] {
  if (typeof node.type !== 'string') {
    throw new TypeError(
      `Flint JSX patch: cannot patch onto an element using a non-string type (got ${String(node.type)}). ` +
      `Fragments and component-class roots aren't supported for in-place patch.`,
    );
  }
  const tag = node.type;
  const parts: Part[] = [];
  for (const [propName, value] of Object.entries(node.props)) {
    const part = applyProp(target, propName, value, tag);
    if (part) parts.push(part);
  }
  // Custom Elements manage their own light/shadow DOM content via render() —
  // children passed in JSX have already been routed to property bindings on
  // the host above (`children` is the one ignored prop in classifyProp), and
  // the component's reactive render handles any updates. Don't mount JSX
  // children onto the host again.
  if (!tag.includes('-')) {
    const childNs = childNamespace(tag, namespaceOf(target));
    const childResult = mountChildren(node.children, target, childNs);
    parts.push(...childResult.parts);
  }
  return parts;
}

/** Read the XML namespace URI of an existing element. Returns `null` for
 *  the default HTML namespace so we can pass it through the same APIs that
 *  treat `null` as "use createElement, not createElementNS". */
function namespaceOf(el: Element): string | null {
  const ns = el.namespaceURI;
  // HTML namespace is the default — return null so downstream code goes
  // through createElement() instead of createElementNS(HTML_NS, ...).
  if (ns === 'http://www.w3.org/1999/xhtml' || ns === null) return null;
  return ns;
}

_setJSXPatchForReconciler(patchJSXOnElement);
