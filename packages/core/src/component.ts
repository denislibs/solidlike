import { INPUT, OUTPUT, type TemplateResult } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { effect } from './signal.js';
import { disposePart } from './parts.js';
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';
import { camelToKebab } from './utils.js';
import { getComponentConfig } from './decorator.js';
import { Injector, parseProviders, setCurrentInjector, getCurrentInjector, getRootInjector } from './injector.js';
import type { ProviderEntry } from './injector.js';
import type { InputSignalImpl } from './input.js';
import type { OutputEmitterImpl } from './output.js';

export interface OnMount   { onMount(): void; }
export interface OnUnmount { onUnmount(): void; }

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

      // Late-bind output emitters: assign host and kebab-case event name.
      for (const key of Object.keys(this)) {
        const value = (this as unknown as Record<string, unknown>)[key];
        if (value && typeof value === 'object' && (value as Record<symbol, unknown>)[OUTPUT] === true) {
          (value as OutputEmitterImpl<unknown>).__bind(this, camelToKebab(key));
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
        this.mounted = mount(root, this.render());
      } finally {
        setCurrentInjector(prev);
      }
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
      for (const p of this.mounted.parts) disposePart(p);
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

  abstract render(): TemplateResult;

  protected effect(fn: () => void): void {
    const owner = this._injector;
    this.disposers.push(effect(() => {
      const prev = setCurrentInjector(owner);
      try { fn(); } finally { setCurrentInjector(prev); }
    }));
  }
}
