import { CTX_SIGNAL, INPUT, OUTPUT, type TemplateResult, type Signal } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { signal, effect } from './signal.js';
import { disposePart } from './parts.js';
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';
import {
  CONTEXT_REQUEST_EVENT,
  CONTEXT_PROVIDER_ADDED_EVENT,
  CONTEXT_PROVIDER_REMOVED_EVENT,
  type ContextToken,
  type ContextRequestDetail,
  type ContextProviderAddedDetail,
  type ContextProviderRemovedDetail,
} from './context.js';
import { isSignal, camelToKebab } from './utils.js';
import { warnOnce } from './dev.js';
import { getComponentConfig } from './decorator.js';
import { setCurrentInjector, getCurrentInjector, getRootInjector } from './injector.js';
import type { InputSignalImpl } from './input.js';
import type { OutputEmitterImpl } from './output.js';

export interface OnMount   { onMount(): void; }
export interface OnUnmount { onUnmount(): void; }

export abstract class Component extends HTMLElement {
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
    // Set currentInjector so subclass field initializers (inject() calls) see an active context.
    // Use existing currentInjector if set (e.g. from a parent component's context), otherwise root.
    const parent = getCurrentInjector() ?? getRootInjector();
    setCurrentInjector(parent);
    // Restore after microtask (field initializers run synchronously during construction).
    queueMicrotask(() => setCurrentInjector(parent));

    try {
      this._reflectFields = discoverReflected(this.constructor as unknown as typeof HTMLElement);
    } catch {
      this._reflectFields = [];
    }
  }

  static get observedAttributes(): string[] {
    try {
      const fields = discoverReflected(this as unknown as typeof HTMLElement);
      return fields.map(f => f.attr);
    } catch {
      return [];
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
      this.mounted = mount(root, this.render());
    }

    if (this._ctxPendingConsumers) {
      this._ctxConsumers = (this._ctxConsumers ?? []).concat(this._ctxPendingConsumers);
      for (const c of this._ctxPendingConsumers) this._tryResolveContext(c.token, c.signal);
      delete this._ctxPendingConsumers;
    }

    if (this._ctxConsumers && this._ctxConsumers.length > 0 && !this._ctxProviderAddedListener) {
      const reresolveByToken = (e: Event) => {
        const ev = e as CustomEvent<{ token: ContextToken<unknown> }>;
        const tok = ev.detail.token;
        for (const c of this._ctxConsumers!) {
          if (c.token === tok) this._tryResolveContext(c.token, c.signal);
        }
      };
      this._ctxProviderAddedListener = reresolveByToken;
      document.addEventListener(CONTEXT_PROVIDER_ADDED_EVENT, reresolveByToken);
      document.addEventListener(CONTEXT_PROVIDER_REMOVED_EVENT, reresolveByToken);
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
    if (this._ctxProviders) {
      for (const token of this._ctxProviders.keys()) {
        document.dispatchEvent(new CustomEvent<ContextProviderRemovedDetail>(CONTEXT_PROVIDER_REMOVED_EVENT, {
          detail: { token },
        }));
      }
    }
    if (this._ctxConsumerDisposers) for (const d of this._ctxConsumerDisposers.splice(0)) d();
    if (this._ctxProviderAddedListener) {
      document.removeEventListener(CONTEXT_PROVIDER_ADDED_EVENT, this._ctxProviderAddedListener);
      document.removeEventListener(CONTEXT_PROVIDER_REMOVED_EVENT, this._ctxProviderAddedListener);
      delete this._ctxProviderAddedListener;
    }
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
  }

  abstract render(): TemplateResult;

  /**
   * Subscribe to a context value provided by an ancestor. Returns a {@link Signal}
   * initialised to the token's default; reactively updates when a provider
   * registers, mutates the value, or unmounts.
   *
   * Consumer writes to `.value` propagate to the provider's signal — except when
   * the provider supplied a derived/readonly signal, in which case writes are
   * silently ignored (with a dev-mode warning).
   */
  protected useContext<T>(token: ContextToken<T>): Signal<T> {
    const initial = (token._hasDefault ? token._default : undefined) as T;
    const sig = signal<T>(initial);
    (sig as unknown as Record<symbol, boolean>)[CTX_SIGNAL] = true;
    (this._ctxPendingConsumers ??= []).push({
      token: token as ContextToken<unknown>,
      signal: sig as Signal<unknown>,
    });
    return sig;
  }

  /**
   * Register a context value for descendants. Can be called from the constructor
   * or any lifecycle method — consumers receive the value reactively when
   * `provide` is called, even if they have already mounted.
   */
  protected provide<T>(token: ContextToken<T>, value: T | Signal<T>): void {
    const sig: Signal<T> = isSignal(value) ? (value as Signal<T>) : signal(value as T);
    if (!this._ctxProviders) {
      this._ctxProviders = new Map();
      this._ctxRequestHandler = (e) => this._handleContextRequest(e);
      this.addEventListener(CONTEXT_REQUEST_EVENT, this._ctxRequestHandler);
    }
    this._ctxProviders.set(token as ContextToken<unknown>, sig as Signal<unknown>);
    document.dispatchEvent(new CustomEvent<ContextProviderAddedDetail>(CONTEXT_PROVIDER_ADDED_EVENT, {
      detail: { token: token as ContextToken<unknown> },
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

  // _tryResolveContext sets up bidirectional sync between the consumer's local
  // signal and the provider's signal. Loop termination relies on Object.is
  // reference equality:
  //
  //   1. Consumer write: sig.value = X → notifies sig.subscribers
  //      → fromConsumer fires → providerSig.peek() !== X → providerSig.value = X
  //   2. Provider notify: → fromProvider fires → sig.value = X
  //      → sig's setter sees Object.is(current, X) === true → no-op
  //
  // This converges in one round. Safe under default Object.is equality.
  private _tryResolveContext(token: ContextToken<unknown>, sig: Signal<unknown>): void {
    const entry = this._ctxConsumers?.find((c) => c.signal === sig);
    if (entry?.dispose) {
      const oldDispose = entry.dispose;
      entry.dispose();
      delete entry.dispose;
      const idx = this._ctxConsumerDisposers?.indexOf(oldDispose);
      if (idx !== undefined && idx >= 0) this._ctxConsumerDisposers!.splice(idx, 1);
    }
    let resolved = false;
    this.dispatchEvent(new CustomEvent<ContextRequestDetail<unknown>>(CONTEXT_REQUEST_EVENT, {
      detail: {
        token,
        respond: (providerSig) => {
          resolved = true;
          sig.value = providerSig.peek();
          const fromProvider = providerSig.subscribe((v) => { sig.value = v; });
          const fromConsumer = sig.subscribe((v) => {
            if (Object.is(providerSig.peek(), v)) return;
            try { providerSig.value = v; }
            catch (_e) {
              warnOnce(
                `ctx-readonly:${token._name}`,
                `Flint: cannot write to context "${token._name}" — provider supplied a derived/readonly signal.`,
              );
            }
          });
          const dispose = () => { fromProvider(); fromConsumer(); };
          if (entry) entry.dispose = dispose;
          (this._ctxConsumerDisposers ??= []).push(dispose);
        },
      },
      bubbles: true,
      composed: true,
    }));
    if (!resolved && token._hasDefault) sig.value = token._default;
  }

  protected effect(fn: () => void): void {
    this.disposers.push(effect(fn));
  }
}
