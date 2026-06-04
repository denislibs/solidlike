import { InjectionToken } from './inject.js';
import type { ServiceToken } from './inject.js';

export type Provider<T = unknown> =
  | (new (...args: never[]) => T)
  | { provide: ServiceToken<T>; useClass: new (...args: never[]) => T; multi?: boolean }
  | { provide: ServiceToken<T>; useValue: T; multi?: boolean }
  | { provide: ServiceToken<T>; useFactory: () => T; multi?: boolean }
  | { provide: ServiceToken<T>; useExisting: ServiceToken<T>; multi?: boolean };

/** Single-instance entry stored after parseProviders. */
type SingleEntry =
  | { kind: 'class';    cls: new (...args: never[]) => unknown }
  | { kind: 'value';    value: unknown }
  | { kind: 'factory';  factory: () => unknown }
  | { kind: 'existing'; target: ServiceToken<unknown> };

/** Multi-provider entry: array of child entries, instantiation returns array. */
type MultiEntry = { kind: 'multi'; entries: SingleEntry[] };

export type ProviderEntry = SingleEntry | MultiEntry;

function nameOfToken(token: unknown): string {
  if (token instanceof InjectionToken) return token.name;
  if (typeof token === 'function') return (token as { name?: string }).name ?? '<anonymous class>';
  return '<unknown>';
}

function toSingleEntry(p: Exclude<Provider, new (...args: never[]) => unknown>): SingleEntry {
  if ('useClass' in p)    return { kind: 'class',    cls: p.useClass as new (...args: never[]) => unknown };
  if ('useValue' in p)    return { kind: 'value',    value: p.useValue };
  if ('useFactory' in p)  return { kind: 'factory',  factory: p.useFactory as () => unknown };
  if ('useExisting' in p) return { kind: 'existing', target: p.useExisting as ServiceToken<unknown> };
  throw new Error('Flint: invalid provider config');
}

export function parseProviders(providers: readonly Provider[]): Map<unknown, ProviderEntry> {
  const map = new Map<unknown, ProviderEntry>();
  for (const p of providers) {
    if (typeof p === 'function') {
      map.set(p, { kind: 'class', cls: p as new (...args: never[]) => unknown });
      continue;
    }
    const single = toSingleEntry(p);
    const isMulti = 'multi' in p && p.multi === true;
    const token = p.provide;
    const existing = map.get(token);

    if (isMulti) {
      if (!existing) {
        map.set(token, { kind: 'multi', entries: [single] });
      } else if (existing.kind === 'multi') {
        existing.entries.push(single);
      } else {
        throw new Error(
          `Flint: provider for ${nameOfToken(token)} declared as both multi and single — pick one`,
        );
      }
    } else {
      if (existing && existing.kind === 'multi') {
        throw new Error(
          `Flint: provider for ${nameOfToken(token)} declared as both multi and single — pick one`,
        );
      }
      map.set(token, single);
    }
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

// Module-level resolution stack — used for cycle detection across injectors
// (parent chain, useExisting, rootFallback). A local Set wouldn't catch
// A→B→A when the two services live in different injectors.
const resolveStack: unknown[] = [];

function pushResolve(token: unknown): void {
  if (resolveStack.includes(token)) {
    throw new Error(buildCycleMessage(token));
  }
  resolveStack.push(token);
}

function popResolve(): void {
  resolveStack.pop();
}

function buildCycleMessage(repeated: unknown): string {
  const idx = resolveStack.indexOf(repeated);
  const cycle = resolveStack.slice(idx).concat(repeated);
  const path = cycle.map(nameOf).join(' → ');
  return `Flint: cyclic DI: ${path} (use forwardRef() to break the cycle, or restructure)`;
}

export class Injector {
  private cache = new Map<unknown, unknown>();
  private cleanups: Array<() => void> = [];
  /**
   * Distance from the root injector. Effects capture this at construction
   * (via `getCurrentInjector()`) and the global effect scheduler uses it
   * to order parent-before-child within a single flush — same component
   * tree, smaller depth runs first.
   *
   * Root = 0. Each child injector = parent.depth + 1.
   */
  public readonly depth: number;

  constructor(
    public readonly parent: Injector | null,
    private readonly providers: Map<unknown, ProviderEntry>,
  ) {
    this.depth = parent ? parent.depth + 1 : 0;
  }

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
      pushResolve(token);
      try {
        const instance = this._instantiate(entry);
        this.cache.set(token, instance);
        return instance;
      } finally {
        popResolve();
      }
    }

    if (this.parent) return this.parent._resolve(token, optional);

    return rootFallback<T>(token, optional);
  }

  _instantiate(entry: ProviderEntry): unknown {
    if (entry.kind === 'value') return entry.value;
    if (entry.kind === 'existing') return this._resolve(entry.target, false);
    if (entry.kind === 'multi') {
      // Each child entry resolves in this injector. Multi does NOT merge across
      // parent/child boundaries — that's intentional and matches Angular: the
      // first injector with multi providers for a token wins and serves the
      // full array. Override at a deeper level if you need a different list.
      return entry.entries.map((child) => this._instantiate(child));
    }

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
    // Call onDestroy() on cached service instances that opt in. This is the
    // explicit lifecycle hook for services holding their own resources.
    for (const instance of this.cache.values()) {
      if (instance && typeof (instance as { onDestroy?: () => void }).onDestroy === 'function') {
        try { (instance as { onDestroy: () => void }).onDestroy(); }
        catch (e) { console.error('Flint: service onDestroy() threw', e); }
      }
    }
    this.cache.clear();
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
  const rootCache = rootInjector['cache'] as Map<unknown, unknown>;

  // Auto-instantiate class with no explicit providers — cache as root singleton.
  if (typeof token === 'function' && (token as { prototype?: unknown }).prototype) {
    if (rootCache.has(token)) return rootCache.get(token) as T;
    pushResolve(token);
    const prev = setCurrentInjector(rootInjector);
    try {
      const instance = new (token as new () => T)();
      rootCache.set(token, instance);
      return instance;
    } finally {
      setCurrentInjector(prev);
      popResolve();
    }
  }
  // InjectionToken with providedIn:'root' + factory.
  if (token instanceof InjectionToken && token._factory && token._providedIn === 'root') {
    if (rootCache.has(token)) return rootCache.get(token) as T;
    pushResolve(token);
    const prev = setCurrentInjector(rootInjector);
    try {
      const instance = token._factory() as T;
      rootCache.set(token, instance);
      return instance;
    } finally {
      setCurrentInjector(prev);
      popResolve();
    }
  }
  if (optional) return undefined;
  throw new Error(`Flint: no provider for ${nameOf(token)}`);
}
