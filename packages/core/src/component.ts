import { CTX_SIGNAL, type TemplateResult, type Signal } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { signal, effect } from './signal.js';
import { disposePart } from './parts.js';
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';
import {
  CONTEXT_REQUEST_EVENT,
  CONTEXT_PROVIDER_ADDED_EVENT,
  type ContextToken,
  type ContextRequestDetail,
  type ContextProviderAddedDetail
} from './context.js';
import { isSignal } from './utils.js';

export abstract class Component extends HTMLElement {
  static tagName: string;
  static styles?: CSSStyleSheet | CSSStyleSheet[];

  protected mounted: MountedTemplate | null = null;
  protected disposers: Array<() => void> = [];
  private _reflectingAttr = false;
  private _reflectFields: ReflectedField[] = [];
  private _ctxPendingConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; }>;
  private _ctxProviders?: Map<ContextToken<unknown>, Signal<unknown>>;
  private _ctxRequestHandler?: EventListener;
  private _ctxConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; dispose?: () => void }>;
  private _ctxConsumerDisposers?: Array<() => void>;
  private _ctxProviderAddedListener?: EventListener;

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
    if (this._ctxPendingConsumers) {
      this._ctxConsumers = (this._ctxConsumers ?? []).concat(this._ctxPendingConsumers);
      for (const c of this._ctxPendingConsumers) this._tryResolveContext(c.token, c.signal);
      delete this._ctxPendingConsumers;
    }
    if (this._ctxConsumers && this._ctxConsumers.length > 0 && !this._ctxProviderAddedListener) {
      this._ctxProviderAddedListener = (e) => {
        const ev = e as CustomEvent<ContextProviderAddedDetail>;
        const tok = ev.detail.token;
        for (const c of this._ctxConsumers!) {
          if (c.token === tok) this._tryResolveContext(c.token, c.signal);
        }
      };
      document.addEventListener(CONTEXT_PROVIDER_ADDED_EVENT, this._ctxProviderAddedListener);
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
    if (this._ctxConsumerDisposers) for (const d of this._ctxConsumerDisposers.splice(0)) d();
    if (this._ctxProviderAddedListener) {
      document.removeEventListener(CONTEXT_PROVIDER_ADDED_EVENT, this._ctxProviderAddedListener);
      delete this._ctxProviderAddedListener;
    }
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

  protected provide<T>(token: ContextToken<T>, value: T | Signal<T>): void {
    const sig: Signal<T> = isSignal(value) ? (value as Signal<T>) : signal(value as T);
    if (!this._ctxProviders) {
      this._ctxProviders = new Map();
      this._ctxRequestHandler = (e) => this._handleContextRequest(e);
      this.addEventListener(CONTEXT_REQUEST_EVENT, this._ctxRequestHandler);
    }
    this._ctxProviders.set(token as ContextToken<unknown>, sig as Signal<unknown>);
    document.dispatchEvent(new CustomEvent<ContextProviderAddedDetail>(CONTEXT_PROVIDER_ADDED_EVENT, {
      detail: { token: token as ContextToken<unknown> }
    }));
  }

  private _handleContextRequest(e: Event): void {
    const ev = e as CustomEvent<ContextRequestDetail<unknown>>;
    const sig = this._ctxProviders?.get(ev.detail.token);
    if (sig) {
      e.stopPropagation();
      ev.detail.respond(sig as { value: unknown; peek(): unknown; subscribe(cb: (v: unknown) => void): () => void });
    }
  }

  private _tryResolveContext(token: ContextToken<unknown>, sig: Signal<unknown>): void {
    const entry = this._ctxConsumers?.find((c) => c.signal === sig);
    if (entry?.dispose) {
      entry.dispose();
      delete entry.dispose;
    }
    let resolved = false;
    this.dispatchEvent(new CustomEvent<ContextRequestDetail<unknown>>(CONTEXT_REQUEST_EVENT, {
      detail: {
        token,
        respond: (providerSig) => {
          resolved = true;
          sig.value = providerSig.peek();
          // provider → consumer
          const fromProvider = providerSig.subscribe((v) => { sig.value = v; });
          // consumer → provider (with peek-comparison to break the loop)
          const fromConsumer = sig.subscribe((v) => {
            if (!Object.is(providerSig.peek(), v)) providerSig.value = v;
          });
          const dispose = () => { fromProvider(); fromConsumer(); };
          if (entry) entry.dispose = dispose;
          (this._ctxConsumerDisposers ??= []).push(dispose);
        }
      },
      bubbles: true,
      composed: true
    }));
    if (!resolved && token._hasDefault) sig.value = token._default;
  }

  protected effect(fn: () => void): void {
    this.disposers.push(effect(fn));
  }
}
