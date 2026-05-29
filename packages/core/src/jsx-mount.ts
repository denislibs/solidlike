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

function mountJSXNode(node: JSXNode, container: Node): MountedJSX {
  // Fragment: render children straight into the container without a wrapper.
  if (node.type === (Fragment as unknown as symbol)) {
    return mountChildren(node.children, container);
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
  const el = document.createElement(tag);

  const parts: Part[] = [];

  // Apply props. classifyProp tells us whether the prop is an event listener,
  // ref, attribute, boolean attribute, or property — and what name to use.
  for (const [propName, value] of Object.entries(node.props)) {
    const part = applyProp(el, propName, value, tag);
    if (part) parts.push(part);
  }

  // Children: mount into the element itself, not the outer container.
  const childResult = mountChildren(node.children, el);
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
  }
}

function mountChildren(children: unknown, container: Node): MountedJSX {
  const out: MountedJSX = { nodes: [], parts: [] };
  for (const child of normalizeChildren(children)) {
    const sub = mountChild(child, container);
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

function mountChild(value: unknown, container: Node): MountedJSX {
  // Static JSX element — recurse directly, no reactive plumbing needed.
  if (isJSXNode(value)) {
    return mountJSXNode(value, container);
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
_setJSXMaterializer((raw) => {
  if (!isJSXNode(raw)) return null;
  const fragment = document.createDocumentFragment();
  const mounted = mountJSXNode(raw, fragment);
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
_setJSXMountForReconciler((node, container) => {
  const mounted = mountJSXNode(node, container);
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
  const childResult = mountChildren(node.children, target);
  parts.push(...childResult.parts);
  return parts;
}

_setJSXPatchForReconciler(patchJSXOnElement);
