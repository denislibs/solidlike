/**
 * `render(componentFn, host)` — programmatic mount for the function-component
 * model (no Custom Element required).
 *
 * Creates a fresh reactive scope (an `Injector`) and runs `componentFn` inside
 * it. The function is expected to return a `Node`, `Node[]`, or anything
 * `host.appendChild` accepts — typically the result of a JSX expression
 * compiled by `@flint/jsx-compiler`.
 *
 * The returned disposer:
 *   - removes the inserted DOM nodes from `host`,
 *   - disposes the scope's injector (firing all `onCleanup` handlers, all
 *     `effect()` disposers, and any `resource()` cleanups registered via
 *     the scope during render).
 *
 * Mental model: this is the replacement for `bootstrap(ComponentClass)`.
 * `bootstrap` was tied to Custom Elements (it created a CE host element and
 * appended it); `render` skips that layer — the host is just a plain
 * Element, and the rendered DOM lives directly inside it.
 */
import { Injector } from './injector.js';
import { setCurrentInjector, getRootInjector } from './injector.js';
import { parseProviders, type Provider } from './injector.js';

export interface RenderOptions {
  /** Providers visible to the component (and any DI consumers in its subtree).
   *  Parent of these is the root injector. */
  providers?: Provider[];
}

/**
 * Mount a component function into `host` and return a disposer.
 *
 * The component function runs once. Reactive updates after that flow through
 * effects that the function registered (directly or via the compiled JSX).
 *
 * ```ts
 * const dispose = render(() => <App />, document.body);
 * // later:
 * dispose();
 * ```
 */
export function render(
  componentFn: () => unknown,
  host: Element,
  options: RenderOptions = {},
): () => void {
  const providers = options.providers ? parseProviders(options.providers) : new Map();
  const injector = new Injector(getRootInjector(), providers);
  const prev = setCurrentInjector(injector);

  let mounted: Node | Node[] | null = null;
  try {
    const out = componentFn();
    mounted = normaliseToNodes(out);
    if (mounted) {
      if (Array.isArray(mounted)) for (const n of mounted) host.appendChild(n);
      else host.appendChild(mounted);
    }
  } finally {
    setCurrentInjector(prev);
  }

  let disposed = false;
  return function dispose() {
    if (disposed) return;
    disposed = true;
    if (mounted) {
      if (Array.isArray(mounted)) for (const n of mounted) (n as ChildNode).remove?.();
      else (mounted as ChildNode).remove?.();
      mounted = null;
    }
    injector.dispose();
  };
}

function normaliseToNodes(value: unknown): Node | Node[] | null {
  if (value == null || value === false || value === true) return null;
  if (value instanceof Node) return value;
  if (Array.isArray(value)) {
    const nodes: Node[] = [];
    for (const v of value) {
      if (v == null || v === false || v === true) continue;
      if (v instanceof Node) nodes.push(v);
      else nodes.push(document.createTextNode(String(v)));
    }
    return nodes;
  }
  // Primitive — render as text
  return document.createTextNode(String(value));
}
