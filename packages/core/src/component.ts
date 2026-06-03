import { INPUT, OUTPUT, TEMPLATE, type TemplateResult } from './types.js';
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';
import { getComponentConfig, getComponentSelector, ensureRegisteredDeep, collectImportSelectors } from './decorator.js';
import { validateRegisteredTags } from './dev.js';
import { Injector, parseProviders, setCurrentInjector, getCurrentInjector, getRootInjector } from './injector.js';
import type { ProviderEntry } from './injector.js';
import type { InputSignalImpl } from './input.js';
import type { OutputEmitterImpl } from './output.js';
import { JSX_NODE } from './jsx-types.js';
import type { JSXNode } from './jsx-types.js';

/**
 * Minimal mounted-template shape. Used as the "memory" of what a Component
 * mounted, so disconnectedCallback can clean it up. Concrete fields are
 * filled in by whichever runtime did the mount: @flint/template, the JSX
 * runtime, or the dom-runtime live-DOM path (which leaves them empty).
 */
export interface MountedTemplate {
  parts: Array<{ kind: string }>;
  values: unknown[];
  customTags: ReadonlySet<string>;
}

/** Hook: register the tagged-template mounter from @flint/template. */
type TemplateMounter = (root: Element | ShadowRoot, result: TemplateResult) => MountedTemplate;
type PartDisposer = (part: unknown) => void;
let templateMounter: TemplateMounter | null = null;
let partDisposer: PartDisposer | null = null;

export function _setTemplateRuntime(mounter: TemplateMounter, disposer: PartDisposer): void {
  templateMounter = mounter;
  partDisposer = disposer;
}

function isTemplateResult(value: unknown): value is TemplateResult {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[TEMPLATE] === true;
}

/** Hook: alternate renderer for non-TemplateResult `render()` returns.
 *  Registered by jsx-mount.ts so render() can return a JSXNode without
 *  forcing JSX into the bundle of pure-template projects. */
let jsxRenderer:
  | ((value: unknown, root: Element | ShadowRoot) => MountedTemplate | null)
  | null = null;

export function _setJSXRenderer(
  fn: ((value: unknown, root: Element | ShadowRoot) => MountedTemplate | null) | null,
): void {
  jsxRenderer = fn;
}

function isLiveDomReturn(value: unknown): value is Node | Node[] {
  if (value instanceof Node) return true;
  if (Array.isArray(value)) {
    return value.length === 0 || value[0] instanceof Node;
  }
  return false;
}

function isJSXNode(value: unknown): value is JSXNode {
  return value !== null && typeof value === 'object'
    && (value as { [JSX_NODE]?: boolean })[JSX_NODE] === true;
}

export interface OnMount   { onMount(): void; }
export interface OnUnmount { onUnmount(): void; }
/** Optional override: turn a thrown error from `render()` into a fallback
 *  template. Defaults to a small inline diagnostic block. */
export interface OnRenderError { onRenderError(error: unknown): TemplateResult; }

export abstract class Component extends HTMLElement {
  protected mounted: MountedTemplate | null = null;
  protected disposers: Array<() => void> = [];
  private _reflectingAttr = false;
  private _reflectFields: ReflectedField[] = [];
  public readonly _injector!: Injector;

  constructor() {
    super();
    // Each component owns an Injector. Parent = whatever currentInjector was at
    // construction time — that's the parent component's injector when this
    // element is created from a parent's template, or root for top-level.
    const parent = getCurrentInjector() ?? getRootInjector();
    const cfg = getComponentConfig(this.constructor);
    const providers: Map<unknown, ProviderEntry> = cfg?.providers ? parseProviders(cfg.providers) : new Map();
    (this as { _injector: Injector })._injector = new Injector(parent, providers);

    try {
      this._reflectFields = discoverReflected(this.constructor as unknown as typeof HTMLElement);
    } catch {
      this._reflectFields = [];
    }

    // Set as current AFTER discoverReflected — its probe-class instantiation may
    // leave currentInjector pointing at the probe's own injector. Subclass field
    // initializers run immediately after super() returns, so we must guarantee
    // currentInjector === this._injector here. Caller (mount/connectedCallback)
    // is responsible for restoration via try/finally.
    setCurrentInjector(this._injector);
  }

  static get observedAttributes(): string[] {
    // Save and restore currentInjector: discoverReflected creates a probe element
    // whose constructor calls setCurrentInjector(probe._injector). Without this
    // save/restore, happy-dom accessing observedAttributes during
    // customElements.define() would leave currentInjector pointing at the probe's
    // injector, corrupting the parent-injector chain for subsequently created elements.
    const prevInjector = getCurrentInjector();
    try {
      const fields = discoverReflected(this as unknown as typeof HTMLElement);
      return fields.map(f => f.attr);
    } catch {
      return [];
    } finally {
      setCurrentInjector(prevInjector);
    }
  }

  connectedCallback(): void {
    const config = getComponentConfig(this.constructor) ?? { selector: this.tagName.toLowerCase() };
    const useShadow = config.shadow !== 'none';

    if (useShadow && !this.shadowRoot) {
      const mode = config.shadow === 'closed' ? 'closed' : 'open';
      this.attachShadow({ mode });
      const styles = config.styles;
      if (styles) {
        this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
      }
    }

    if (!this.mounted) {
      // Force-register every component listed in `imports` (recursively).
      // This is the explicit alternative to side-effect imports — by the time
      // mount() runs and creates child custom-element tags, they're guaranteed
      // to be in the registry, so they upgrade synchronously and connectedCallback
      // fires immediately on construction.
      if (config.imports) {
        for (const imported of config.imports) ensureRegisteredDeep(imported);
      }

      // Capture light-DOM children BEFORE mount appends the rendered template,
      // so we can project them into <slot> elements after rendering. Native
      // <slot> only works in real Shadow DOM; this polyfill makes the same
      // syntax work for `shadow:'none'` components too. We hold references
      // and let `mount()` append the template alongside (NodeList live-updates
      // are not relied on — Array.from snapshots the current children).
      const lightChildren: Node[] | null = useShadow ? null : Array.from(this.childNodes);

      // Wire input signal -> attribute reflections.
      for (const f of this._reflectFields) {
        const sig = (this as unknown as Record<string, InputSignalImpl<unknown>>)[f.prop]!;
        // Sync any attribute set during/before upgrade into the input signal.
        // Browser fires attributeChangedCallback for pre-existing attributes
        // during upgrade, but field initializers may run after the upgrade
        // reaction queue resolves the callback against an undefined this[prop].
        // Re-reading here guarantees the input has the correct value before
        // render() runs.
        const attrVal = this.getAttribute(f.attr);
        if (attrVal !== null) {
          const parsed = parseAttr(attrVal, f.type);
          if (!Object.is(sig.peek(), parsed)) sig.__setFromAttr(parsed);
        }
        const dispose = sig.subscribe((v) => {
          if (this._reflectingAttr) return;
          this._reflectingAttr = true;
          try {
            const s = serializeAttr(v, f.type);
            if (s === null) this.removeAttribute(f.attr);
            else this.setAttribute(f.attr, s);
          } finally { this._reflectingAttr = false; }
        });
        this.disposers.push(dispose);
      }

      // Late-bind output emitters: event name == field name verbatim, no
      // case conversion. A field `itemAdded = output()` dispatches an event
      // called `itemAdded`, listened to as `@itemAdded=${...}` in templates
      // and `onItemAdded={...}` in JSX. Keeps the mental model trivial:
      // field name → event name, with no special rules for multi-word
      // natives like `mousedown` vs custom events.
      for (const key of Object.keys(this)) {
        const value = (this as unknown as Record<string, unknown>)[key];
        if (value && typeof value === 'object' && (value as Record<symbol, unknown>)[OUTPUT] === true) {
          (value as OutputEmitterImpl<unknown>).__bind(this, key);
        }
      }

      // Validate required inputs. We walk the instance's own keys because
      // required inputs may have an undefined initial value, in which case
      // discoverReflected() can't infer an attribute type and silently drops
      // the field — the required check still must fire.
      for (const key of Object.keys(this)) {
        const value = (this as unknown as Record<string, unknown>)[key];
        if (!value || typeof value !== 'object') continue;
        if ((value as Record<symbol, unknown>)[INPUT] !== true) continue;
        const sig = value as InputSignalImpl<unknown>;
        if ((sig as unknown as { __required?: boolean }).__required && sig.peek() === undefined) {
          throw new Error(`Flint: input "${key}" is required on <${config.selector}>`);
        }
      }

      const root: ShadowRoot | HTMLElement = useShadow ? this.shadowRoot! : this;

      // Mount with this injector active so child elements created during
      // render() resolve their inject() calls through this component.
      const prev = setCurrentInjector(this._injector);
      try {
        let rendered: TemplateResult | JSXNode | Node | Node[];
        try {
          rendered = this.render();
        } catch (err) {
          // Dispatch a cancelable `flint:error` event before falling back —
          // an ancestor `<error-boundary>` can listen for it, call
          // `preventDefault()` to claim the error, and swap the visible
          // subtree to a fallback. If nobody handles it, we render the
          // local error placeholder as before.
          const event = new CustomEvent('flint:error', {
            detail: { error: err, source: this },
            bubbles: true,
            composed: true,
            cancelable: true,
          });
          this.dispatchEvent(event);
          rendered = event.defaultPrevented
            // Boundary took over — render nothing locally; it will swap our
            // subtree out on the next microtask.
            ? this._buildEmptyFallback()
            : this._buildErrorFallback(err);
        }
        if (isTemplateResult(rendered)) {
          if (!templateMounter) {
            throw new Error(
              `Flint: render() returned an html\`\` template but @flint/template ` +
              `isn't loaded. Add 'import "@flint/template"' to your entry, or ` +
              `install @flint/template if your project uses tagged templates.`,
            );
          }
          this.mounted = templateMounter(root, rendered);
        } else if (isJSXNode(rendered)) {
          if (!jsxRenderer) {
            throw new Error(
              `Flint: render() returned a JSX node but the JSX runtime isn't ` +
              `loaded. Import @flint/core/jsx-mount somewhere in your entry ` +
              `(usually automatic when tsconfig has jsxImportSource: "@flint/core").`,
            );
          }
          const m = jsxRenderer(rendered, root);
          if (!m) {
            throw new Error('Flint: JSX renderer returned null for a JSX node');
          }
          this.mounted = m;
        } else if (isLiveDomReturn(rendered)) {
          // @flint/dom-runtime path: render() returned live DOM nodes with
          // reactivity already wired through effect closures (no Parts).
          // Just append the nodes; cleanup happens via the injector chain
          // when the component disconnects (effects are owned by us via
          // setCurrentInjector above).
          if (Array.isArray(rendered)) {
            for (const n of rendered as Node[]) root.appendChild(n);
          } else {
            root.appendChild(rendered as Node);
          }
          // Synthesise a MountedTemplate-shape so disconnect/dispose still
          // works. parts are empty (effects self-dispose via injector
          // cleanup), customTags is empty (dev validator skips this path —
          // dom-runtime templates have their own validation pre-mount).
          this.mounted = {
            parts: [],
            values: [],
            customTags: new Set<string>(),
          };
        } else {
          throw new TypeError(
            `Flint: render() must return an html\`\` template, a JSX element, ` +
            `or a DOM Node (or array of Nodes) from @flint/dom-runtime; ` +
            `got ${typeof rendered}`,
          );
        }
      } finally {
        setCurrentInjector(prev);
      }

      if (lightChildren !== null) projectLightDomSlots(this, lightChildren);

      // Dev-only: every custom-element tag in our template literal must be
      // declared in `imports`. Static analysis from the parsed fragment —
      // tags rendered by child components are NOT in our fragment, so we
      // never blame ourselves for their internals. Slot-content tags are
      // in our fragment (we wrote them), so they correctly attribute here.
      const allowedSelectors = collectImportSelectors(this.constructor);
      validateRegisteredTags(this.mounted.customTags, config.selector, allowedSelectors);
    }

    if (typeof (this as unknown as Partial<OnMount>).onMount === 'function') {
      (this as unknown as OnMount).onMount();
    }
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (this._reflectingAttr) return;
    const f = this._reflectFields.find(f => f.attr === name);
    if (!f) return;
    this._reflectingAttr = true;
    try {
      const sig = (this as unknown as Record<string, InputSignalImpl<unknown>>)[f.prop]!;
      sig.__setFromAttr(parseAttr(value, f.type));
    } finally { this._reflectingAttr = false; }
  }

  disconnectedCallback(): void {
    for (const d of this.disposers.splice(0)) d();
    if (this.mounted) {
      if (partDisposer) {
        for (const p of this.mounted.parts) partDisposer(p);
      }
      this.mounted = null;
    }
    if (this.shadowRoot) {
      this.shadowRoot.replaceChildren();
    } else {
      this.replaceChildren();
    }
    if (typeof (this as unknown as Partial<OnUnmount>).onUnmount === 'function') {
      (this as unknown as OnUnmount).onUnmount();
    }
    this._injector.dispose();
  }

  abstract render(): TemplateResult | JSXNode | Node | Node[];

  private _buildErrorFallback(err: unknown): TemplateResult | Node {
    const tag = this.tagName.toLowerCase();
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Flint: render() threw in <${tag}>`, err);
    const maybeHook = (this as unknown as Partial<OnRenderError>).onRenderError;
    if (typeof maybeHook === 'function') {
      try {
        return maybeHook.call(this, err);
      } catch (innerErr) {
        console.error(`Flint: onRenderError() also threw in <${tag}>`, innerErr);
        // fall through to default
      }
    }
    // Build a vanilla DOM fallback — no `html\`\`` dependency, so projects
    // using only dom-runtime can still surface render errors without
    // pulling in @flint/template.
    const div = document.createElement('div');
    div.setAttribute(
      'style',
      'padding:8px;border:1px solid #f88;background:#fee;color:#900;font:12px ui-monospace,monospace;border-radius:6px',
    );
    div.textContent = `⚠️ Render error in <${tag}>: ${message}`;
    return div;
  }

  /** When an ancestor `<error-boundary>` claims a render error via
   *  `preventDefault()`, we still need to mount *something* locally — the
   *  boundary will swap our subtree out on the next microtask. An empty
   *  text node is the cleanest placeholder (no template dependency). */
  private _buildEmptyFallback(): Node {
    return document.createTextNode('');
  }
}

/**
 * Light-DOM slot projection for `shadow:'none'` components.
 *
 * Native `<slot>` only works inside Shadow DOM. To keep one consistent
 * composition syntax across both shadow modes, we polyfill it: after the
 * template has rendered (and is sitting alongside the original light-DOM
 * children inside the host), find every `<slot>` element in the rendered
 * subtree and replace it with the matching captured children.
 *
 * Matching rules mirror the native algorithm:
 * - `<slot name="x">` collects children with `slot="x"`
 * - `<slot>` (no name) collects everything else
 * - If no children match, the slot's own children are used as fallback
 *
 * Children are moved via DOM move semantics (`replaceWith` on a connected
 * node), so child custom elements never see a connect/disconnect pair —
 * their lifecycle stays clean.
 *
 * Unmatched captured children are removed from the host so they don't
 * remain visible alongside the rendered template. This is a single
 * disconnect, matching their single connect on initial parsing.
 */
function projectLightDomSlots(host: HTMLElement, captured: readonly Node[]): void {
  // Group captured nodes by slot name. '' = default slot (no `slot` attribute).
  const groups = new Map<string, Node[]>();
  for (const node of captured) {
    const name = (node instanceof Element ? node.getAttribute('slot') : null) ?? '';
    let bucket = groups.get(name);
    if (!bucket) { bucket = []; groups.set(name, bucket); }
    bucket.push(node);
  }

  // Process every <slot> in the rendered subtree, in document order.
  // querySelectorAll returns a static snapshot — safe to mutate during iteration.
  const slots = host.querySelectorAll('slot');
  const matched = new Set<Node>();
  for (const slot of Array.from(slots)) {
    const name = slot.getAttribute('name') ?? '';
    const bucket = groups.get(name);
    if (bucket && bucket.length > 0) {
      // Move matched nodes into the slot's position (replaces the <slot>
      // element itself). Move semantics — no connect/disconnect.
      slot.replaceWith(...bucket);
      for (const n of bucket) matched.add(n);
      groups.set(name, []);   // consumed; second slot with same name gets nothing
    } else {
      // Unwrap to the slot's own fallback content (or remove if empty).
      slot.replaceWith(...Array.from(slot.childNodes));
    }
  }

  // Remove any captured children that didn't end up in a slot — otherwise
  // they'd visually sit alongside the rendered template.
  for (const node of captured) {
    if (matched.has(node)) continue;
    if (node.parentNode === host) host.removeChild(node);
  }
}

/**
 * Mount a Flint component as the root of an app. Force-registers the class
 * and every component in its transitive `imports` graph, then creates the
 * element and appends it to `host` (default `document.body`).
 *
 * This is the explicit replacement for the implicit "import = registered"
 * side-effect — every Flint app calls `bootstrap()` exactly once at startup
 * to anchor its component tree.
 *
 * @example
 * ```ts
 * import { createRouter } from '@flint/router';
 * import { bootstrap } from '@flint/core';
 * import { AppRoot } from './app-root.js';
 *
 * createRouter([...]);
 * bootstrap(AppRoot);                    // → appends to document.body
 * bootstrap(MyWidget, '#widget-host');   // → CSS-selector target
 * bootstrap(MyWidget, someElement);      // → Element target
 * ```
 */
export function bootstrap<E extends HTMLElement>(
  RootClass: typeof Component,
  host: Element | string = 'body',
): E {
  ensureRegisteredDeep(RootClass);

  const selector = getComponentSelector(RootClass);
  if (!selector) {
    throw new Error(
      'Flint: bootstrap() requires a class decorated with @Component({ selector: ... })',
    );
  }

  const target =
    typeof host === 'string'
      ? (document.querySelector(host) ?? null)
      : host;
  if (!target) {
    throw new Error(
      `Flint: bootstrap() target ${typeof host === 'string' ? `"${host}"` : 'element'} not found`,
    );
  }

  const el = document.createElement(selector) as E;
  target.appendChild(el);
  return el;
}
