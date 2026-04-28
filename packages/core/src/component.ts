import { CTX_SIGNAL, type TemplateResult, type Signal } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { signal, effect } from './signal.js';
import { disposePart } from './parts.js';
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';
import { type ContextToken } from './context.js';

export abstract class Component extends HTMLElement {
  static tagName: string;
  static styles?: CSSStyleSheet | CSSStyleSheet[];

  protected mounted: MountedTemplate | null = null;
  protected disposers: Array<() => void> = [];
  private _reflectingAttr = false;
  private _reflectFields: ReflectedField[] = [];
  private _ctxPendingConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; }>;

  constructor() {
    super();
    try {
      this._reflectFields = discoverReflected(this.constructor as unknown as typeof HTMLElement);
    } catch {
      this._reflectFields = [];
    }
  }

  connectedCallback(): void {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      const styles = (this.constructor as typeof Component).styles;
      if (styles) {
        this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
      }
    }
    if (!this.mounted) {
      // wire signal -> attribute reflections
      for (const f of this._reflectFields) {
        const sig = (this as unknown as Record<string, { value: unknown; subscribe: (cb: (v: unknown) => void) => () => void }>)[f.prop]!;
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
      this.mounted = mount(this.shadowRoot!, this.render());
    }
    this.onMount();
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (this._reflectingAttr) return;
    const f = this._reflectFields.find(f => f.attr === name);
    if (!f) return;
    this._reflectingAttr = true;
    try {
      const sig = (this as unknown as Record<string, { value: unknown }>)[f.prop]!;
      sig.value = parseAttr(value, f.type);
    } finally { this._reflectingAttr = false; }
  }

  disconnectedCallback(): void {
    for (const d of this.disposers.splice(0)) d();
    if (this.mounted) {
      for (const p of this.mounted.parts) disposePart(p);
      this.mounted = null;
    }
    if (this.shadowRoot) this.shadowRoot.replaceChildren();
    this.onUnmount();
  }

  protected abstract render(): TemplateResult;
  protected onMount(): void {}
  protected onUnmount(): void {}

  protected useContext<T>(token: ContextToken<T>): Signal<T> {
    const initial = (token._hasDefault ? token._default : undefined) as T;
    const sig = signal<T>(initial);
    (sig as unknown as Record<symbol, boolean>)[CTX_SIGNAL] = true;
    (this._ctxPendingConsumers ??= []).push({
      token: token as ContextToken<unknown>,
      signal: sig as Signal<unknown>
    });
    return sig;
  }

  protected effect(fn: () => void): void {
    this.disposers.push(effect(fn));
  }
}
