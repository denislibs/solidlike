import { InjectionToken } from './inject.js';
import type { ServiceToken } from './inject.js';

export type Provider<T = unknown> =
  | (new (...args: never[]) => T)
  | { provide: ServiceToken<T>; useClass: new (...args: never[]) => T }
  | { provide: ServiceToken<T>; useValue: T }
  | { provide: ServiceToken<T>; useFactory: () => T }
  | { provide: ServiceToken<T>; useExisting: ServiceToken<T> };

export type ProviderEntry =
  | { kind: 'class';    cls: new (...args: never[]) => unknown }
  | { kind: 'value';    value: unknown }
  | { kind: 'factory';  factory: () => unknown }
  | { kind: 'existing'; target: ServiceToken<unknown> };

export function parseProviders(providers: readonly Provider[]): Map<unknown, ProviderEntry> {
  const map = new Map<unknown, ProviderEntry>();
  for (const p of providers) {
    if (typeof p === 'function') {
      map.set(p, { kind: 'class', cls: p as new (...args: never[]) => unknown });
      continue;
    }
    if ('useClass' in p)    { map.set(p.provide, { kind: 'class',    cls: p.useClass as new (...args: never[]) => unknown }); continue; }
    if ('useValue' in p)    { map.set(p.provide, { kind: 'value',    value: p.useValue }); continue; }
    if ('useFactory' in p)  { map.set(p.provide, { kind: 'factory',  factory: p.useFactory as () => unknown }); continue; }
    if ('useExisting' in p) { map.set(p.provide, { kind: 'existing', target: p.useExisting as ServiceToken<unknown> }); continue; }
    throw new Error('Flint: invalid provider config');
  }
  return map;
}

let currentInjector: Injector | null = null;

export function getCurrentInjector(): Injector | null { return currentInjector; }
export function setCurrentInjector(next: Injector | null): Injector | null {
  const prev = currentInjector;
  currentInjector = next;
  return prev;
}

export class Injector {
  private cache = new Map<unknown, unknown>();
  private resolving = new Set<unknown>();
  private cleanups: Array<() => void> = [];

  constructor(
    public readonly parent: Injector | null,
    private readonly providers: Map<unknown, ProviderEntry>,
  ) {}

  /** Register a cleanup to run when this injector is disposed. Used by
   *  `resource()` and standalone `effect()` to tie their lifetimes to the
   *  surrounding component. Skipped on the root injector. */
  registerCleanup(cb: () => void): void {
    if (this === rootInjector) return;
    this.cleanups.push(cb);
  }

  get<T>(token: ServiceToken<T>, options: { optional: true; skipSelf?: boolean }): T | undefined;
  get<T>(token: ServiceToken<T>, options?: { optional?: false; skipSelf?: boolean }): T;
  get<T>(token: ServiceToken<T>, options?: { optional?: boolean; skipSelf?: boolean }): T | undefined {
    const start = options?.skipSelf ? this.parent : this;
    if (!start) return rootFallback<T>(token, options?.optional ?? false);
    return start._resolve(token, options?.optional ?? false) as T | undefined;
  }

  _resolve<T>(token: ServiceToken<T>, optional: boolean): unknown {
    if (this.cache.has(token)) return this.cache.get(token);

    const entry = this.providers.get(token);
    if (entry) {
      if (this.resolving.has(token)) {
        throw new Error(`Flint: cyclic DI for ${nameOf(token)}`);
      }
      this.resolving.add(token);
      try {
        const instance = this._instantiate(entry);
        this.cache.set(token, instance);
        return instance;
      } finally {
        this.resolving.delete(token);
      }
    }

    if (this.parent) return this.parent._resolve(token, optional);

    return rootFallback<T>(token, optional);
  }

  _instantiate(entry: ProviderEntry): unknown {
    if (entry.kind === 'value') return entry.value;
    if (entry.kind === 'existing') return this._resolve(entry.target, false);

    // useClass / useFactory: run in this injector's context.
    const prev = setCurrentInjector(this);
    try {
      if (entry.kind === 'factory') return entry.factory();
      return new entry.cls();
    } finally {
      setCurrentInjector(prev);
    }
  }

  dispose(): void {
    for (const cb of this.cleanups.splice(0)) {
      try { cb(); } catch (e) { console.error('Flint: cleanup threw during dispose', e); }
    }
    this.cache.clear();
    this.resolving.clear();
  }
}

function nameOf(token: unknown): string {
  if (token instanceof InjectionToken) return token.name;
  if (typeof token === 'function') return (token as { name?: string }).name ?? '<anonymous class>';
  return '<unknown>';
}

const rootInjector = new Injector(null, new Map());
currentInjector = rootInjector;

export function getRootInjector(): Injector { return rootInjector; }

function rootFallback<T>(token: ServiceToken<T>, optional: boolean): T | undefined {
  // Auto-instantiate class with no explicit providers — cache as root singleton.
  if (typeof token === 'function' && (token as { prototype?: unknown }).prototype) {
    if (rootInjector['cache'].has(token)) return rootInjector['cache'].get(token) as T;
    const prev = setCurrentInjector(rootInjector);
    try {
      const instance = new (token as new () => T)();
      rootInjector['cache'].set(token, instance);
      return instance;
    } finally {
      setCurrentInjector(prev);
    }
  }
  // InjectionToken with providedIn:'root' + factory.
  if (token instanceof InjectionToken && token._factory && token._providedIn === 'root') {
    if (rootInjector['cache'].has(token)) return rootInjector['cache'].get(token) as T;
    const prev = setCurrentInjector(rootInjector);
    try {
      const instance = token._factory() as T;
      rootInjector['cache'].set(token, instance);
      return instance;
    } finally {
      setCurrentInjector(prev);
    }
  }
  if (optional) return undefined;
  throw new Error(`Flint: no provider for ${nameOf(token)}`);
}
