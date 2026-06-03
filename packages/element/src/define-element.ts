/**
 * `defineElement(tag, FnComponent, opts)` — register a Flint function
 * component as a real Custom Element.
 *
 * The author writes a plain function component (no `@Component`, no
 * `extends FlintElement`) and gets a CE that can be embedded in HTML,
 * React, Vue — anywhere `<custom-tag>` makes sense.
 *
 * ```ts
 * const MyCard = (props: { text: string; count: number }) => (
 *   <div>{() => props.text}: {() => props.count}</div>
 * );
 *
 * defineElement('my-card', MyCard, {
 *   props: { text: '', count: 0 },   // defaults drive attribute typing
 *   shadow: 'open',                  // 'open' | 'closed' | 'none'
 *   styles: myStylesheet,            // adopted into shadow root
 * });
 *
 * // anywhere now:
 * // <my-card text="hi" count="3"></my-card>
 * ```
 *
 * Modelled after `solid-element`'s `customElement(tag, props, fn)`. Each
 * declared prop becomes:
 *   - a writable signal stored on the host element,
 *   - reflected to/from an attribute (camelCase ↔ kebab-case),
 *   - a getter on the `props` object passed to the function — so reading
 *     `props.count` re-subscribes to the underlying signal inside the
 *     consumer's effect.
 *
 * Lifecycle:
 *   - `connectedCallback` → `render(() => Fn(props), this.renderRoot, ...)`
 *   - `disconnectedCallback` → disposes the scope's injector (firing every
 *     `onCleanup` the component registered).
 *
 * Providers passed in opts are scoped to this element instance — every
 * `inject()` inside the function resolves against them.
 */
import {
  render,
  type Provider,
  type RenderOptions,
  camelToKebab,
} from '@flint/core';
import { SignalImpl } from '@flint/core';

export type PropDefaults<T> = { [K in keyof T]: T[K] };

export interface DefineElementOptions<T> {
  /** Declared props: each key becomes a reactive signal + reflected attr.
   *  Default values drive coerce-from-attribute typing (number/boolean/string). */
  props?: PropDefaults<T>;
  /** Shadow mode. Default 'open'. 'none' = light DOM, no shadow boundary. */
  shadow?: 'open' | 'closed' | 'none';
  /** Constructed stylesheet(s) adopted into the shadow root (no-op for 'none'). */
  styles?: CSSStyleSheet | CSSStyleSheet[];
  /** Providers scoped to this element's render. */
  providers?: Provider[];
}

type AttrType = typeof String | typeof Number | typeof Boolean | typeof Object;

function inferType(value: unknown): AttrType {
  if (typeof value === 'number') return Number;
  if (typeof value === 'boolean') return Boolean;
  if (value !== null && typeof value === 'object') return Object;
  return String;
}

function parseAttr(raw: string | null, type: AttrType): unknown {
  if (raw === null) return null;
  if (type === Number) return Number(raw);
  if (type === Boolean) return raw !== null;  // presence = true
  if (type === Object) { try { return JSON.parse(raw); } catch { return raw; } }
  return raw;
}

function serializeAttr(value: unknown, type: AttrType): string | null {
  if (value == null) return null;
  if (type === Boolean) return value ? '' : null;
  if (type === Object) return JSON.stringify(value);
  return String(value);
}

interface PropDescriptor {
  prop: string;        // camelCase JS property name
  attr: string;        // kebab-case attribute name
  type: AttrType;
  defaultValue: unknown;
}

/**
 * Define a Custom Element backed by a Flint function component.
 *
 * Returns the generated `HTMLElement` subclass. Calling defineElement
 * registers the class with `customElements.define(tag, …)` — calling twice
 * with the same tag is a no-op (matches solid-element's behavior).
 */
export function defineElement<T extends object>(
  tag: string,
  Component: (props: T) => Node | Node[],
  options: DefineElementOptions<T> = {},
): typeof HTMLElement {
  if (!tag.includes('-')) {
    throw new Error(
      `Flint: defineElement("${tag}", ...) — tag must contain a dash ` +
      `(Custom Elements spec requires kebab-case names).`,
    );
  }
  if (customElements.get(tag)) {
    return customElements.get(tag)!;
  }

  // Build prop descriptors once at registration. `null`/`undefined`
  // defaults fall back to String typing — author can pass `Number` etc.
  // explicitly via a non-zero/non-empty default to drive inference.
  const descriptors: PropDescriptor[] = [];
  if (options.props) {
    for (const key of Object.keys(options.props) as (keyof T)[]) {
      const dflt = options.props[key];
      descriptors.push({
        prop: String(key),
        attr: camelToKebab(String(key)),
        type: inferType(dflt),
        defaultValue: dflt,
      });
    }
  }
  const observedAttrs = descriptors.map((d) => d.attr);
  const shadowMode = options.shadow ?? 'open';
  const useShadow = shadowMode !== 'none';
  const styles = options.styles;
  const providers = options.providers;

  class FlintCustomElement extends HTMLElement {
    /** One signal per declared prop. */
    private _signals: Map<string, SignalImpl<unknown>> = new Map();
    /** Disposer returned by render() — call on disconnect. */
    private _dispose: (() => void) | null = null;
    /** Set while writing back to an attribute from a signal update — guards
     *  against attributeChangedCallback echoing the write right back. */
    private _reflecting = false;

    static get observedAttributes(): string[] {
      return observedAttrs;
    }

    constructor() {
      super();
      for (const d of descriptors) {
        this._signals.set(d.prop, new SignalImpl(d.defaultValue));
      }
    }

    connectedCallback(): void {
      if (this._dispose) return;  // re-connect (move within DOM) — keep state

      // Mount target: shadow root or self.
      let root: Element | ShadowRoot;
      if (useShadow) {
        if (!this.shadowRoot) {
          this.attachShadow({ mode: shadowMode === 'closed' ? 'closed' : 'open' });
          if (styles) {
            this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
          }
        }
        root = this.shadowRoot!;
      } else {
        root = this;
      }

      // Sync any attributes already set during/before upgrade into signals.
      for (const d of descriptors) {
        const raw = this.getAttribute(d.attr);
        if (raw !== null) {
          const parsed = parseAttr(raw, d.type);
          const sig = this._signals.get(d.prop)!;
          (sig as unknown as { current: unknown }).current = parsed;
        }
      }

      // Build the props proxy: getter reads the signal, setter writes it
      // (which also reflects to the attribute via the `subscribe` below).
      const props = {} as T;
      for (const d of descriptors) {
        const sig = this._signals.get(d.prop)!;
        Object.defineProperty(props, d.prop, {
          enumerable: true,
          configurable: true,
          get: () => sig.value,
          set: (v: unknown) => { (sig as unknown as { value: unknown }).value = v; },
        });

        // Reflect signal → attribute. Toggle `_reflecting` so the resulting
        // attributeChangedCallback doesn't write the same value back into
        // the signal again (which would notify all subscribers redundantly).
        const off = sig.subscribe((v) => {
          if (this._reflecting) return;
          this._reflecting = true;
          try {
            const s = serializeAttr(v, d.type);
            if (s === null) this.removeAttribute(d.attr);
            else this.setAttribute(d.attr, s);
          } finally {
            this._reflecting = false;
          }
        });
        // Stash disposer on the host so disconnect tears it down too.
        (this._attrSubs ??= [] as Array<() => void>).push(off);
      }

      // Render the function component into the root with our providers.
      const renderOpts: RenderOptions = {};
      if (providers) renderOpts.providers = providers;
      this._dispose = render(() => Component(props), root as Element, renderOpts);
    }

    /** Bound disposers for signal → attribute subscriptions. */
    private _attrSubs: Array<() => void> | null = null;

    disconnectedCallback(): void {
      this._dispose?.();
      this._dispose = null;
      for (const off of this._attrSubs ?? []) off();
      this._attrSubs = null;
      if (this.shadowRoot) this.shadowRoot.replaceChildren();
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      if (this._reflecting) return;
      const d = descriptors.find((x) => x.attr === name);
      if (!d) return;
      const sig = this._signals.get(d.prop)!;
      this._reflecting = true;
      try {
        (sig as unknown as { value: unknown }).value = parseAttr(value, d.type);
      } finally {
        this._reflecting = false;
      }
    }
  }

  customElements.define(tag, FlintCustomElement);
  return FlintCustomElement;
}
