import { InjectionToken } from './inject.js';
import type { ServiceToken } from './inject.js';
import {
  createOwner,
  cleanNode,
  setOwner,
  onCleanup as v2OnCleanup,
  type Owner as ReactiveOwner,
} from './signal-v2.js';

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

/**
 * Swap the current Injector — and synchronously the reactive Owner — so
 * effects/signals created in the new scope are owned by the new Injector's
 * owner-tree node. Returns the previous Injector for restoration.
 *
 * The Owner sync is the critical hookup that makes the cleanup-leak
 * disappear: effects now attach to `injector.owner.owned`, and dispose()
 * → cleanNode(owner) recursively kills them.
 */
export function setCurrentInjector(next: Injector | null): Injector | null {
  const prev = currentInjector;
  currentInjector = next;
  setOwner(next ? next.owner : null);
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
  /**
   * Node in the reactive owner-tree. Replaces the v1 flat `cleanups[]`.
   * Effects, signals, services etc. created while this Injector is current
   * are owned by THIS node — `dispose()` calls `cleanNode(owner)` and the
   * entire subtree (children, grandchildren, all cleanups) tears down.
   *
   * Wired in `setCurrentInjector` (sync of the reactive Owner global) so
   * `createComputation` inside this scope automatically attaches to
   * `owner.owned`.
   */
  readonly owner: ReactiveOwner;
  /**
   * Distance from the root injector. Kept for backward compat with the v1
   * topo-sort that ordered effects by depth before flush; v2 derives
   * ordering from the owner-tree itself, so this is now mostly cosmetic.
   *
   * Root = 0. Each child injector = parent.depth + 1.
   */
  public readonly depth: number;

  constructor(
    public readonly parent: Injector | null,
    private readonly providers: Map<unknown, ProviderEntry>,
  ) {
    this.depth = parent ? parent.depth + 1 : 0;
    // Attach to parent's owner-tree node. Root injector's owner is detached
    // (parent === null below, so createOwner(null) gives a forever-living
    // root node).
    this.owner = createOwner(parent ? parent.owner : null);
  }

  /**
   * Register a cleanup to run when this injector is disposed. Pushes
   * directly into `owner.cleanups` — `cleanNode` will execute them on
   * dispose (LIFO order, same as v1).
   *
   * The root injector ignores cleanups (they'd never fire).
   */
  registerCleanup(cb: () => void): void {
    if (this === rootInjector) return;
    if (this.owner.cleanups === null) this.owner.cleanups = [cb];
    else this.owner.cleanups.push(cb);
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

    // useClass / useFactory: run in this injector's context. The
    // setCurrentInjector swap also installs `this.owner` as the active
    // reactive Owner, so any signals/effects/onMount the factory creates
    // belong to this scope's owner-tree node.
    const prev = setCurrentInjector(this);
    try {
      const instance = entry.kind === 'factory' ? entry.factory() : new entry.cls();
      // If the service exposes `onDestroy()`, route it through the
      // owner-tree cleanup chain. This unifies service teardown with
      // effect cleanup: `cleanNode(this.owner)` on dispose will fire
      // both in the correct LIFO order.
      if (instance && typeof (instance as { onDestroy?: () => void }).onDestroy === 'function') {
        const inst = instance as { onDestroy: () => void };
        v2OnCleanup(() => {
          try { inst.onDestroy(); }
          catch (e) { console.error('Flint: service onDestroy() threw', e); }
        });
      }
      return instance;
    } finally {
      setCurrentInjector(prev);
    }
  }

  /**
   * Cascade-dispose. `cleanNode` walks the owner-tree depth-first:
   *   - detaches every owned Computation from its sources
   *   - runs each owned Computation's cleanups
   *   - runs THIS injector's own cleanups (including service onDestroys
   *     registered via `_instantiate`)
   *
   * After this returns, every effect, derived, resource, and service that
   * was scoped to this injector is gone. Cache is wiped separately —
   * services themselves are reclaimable via GC once references release.
   */
  dispose(): void {
    cleanNode(this.owner);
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
