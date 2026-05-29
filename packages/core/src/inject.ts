import { getCurrentInjector, getRootInjector, setCurrentInjector } from './injector.js';
import type { Injector } from './injector.js';

export interface InjectionTokenOptions<T> {
  providedIn?: 'root';
  factory?: () => T;
}

export class InjectionToken<T> {
  declare readonly __brand: T;
  readonly _providedIn?: 'root';
  readonly _factory?: () => T;
  constructor(public readonly name: string, options?: InjectionTokenOptions<T>) {
    if (options?.providedIn) (this as { _providedIn: 'root' })._providedIn = options.providedIn;
    if (options?.factory)    (this as { _factory: () => T })._factory = options.factory;
  }
}

export type ServiceToken<T> = (new (...args: never[]) => T) | InjectionToken<T>;

export interface InjectOptions {
  optional?: boolean;
  skipSelf?: boolean;
}

/**
 * Lazy reference to a service, used to break circular dependencies.
 * `inject(forwardRef(() => B))` returns a Proxy that resolves `B` only when
 * a property is first accessed — by then both `A` and `B` exist in the cache.
 *
 * The proxy is opaque to consumers: it forwards `get` / `set` / `has` /
 * `getPrototypeOf` etc. to the underlying instance. `instanceof` works because
 * `getPrototypeOf` is delegated.
 */
export class ForwardRef<T> {
  declare readonly __brand: T;
  constructor(public readonly _resolve: () => ServiceToken<T>) {}
}

/**
 * Wrap a class reference in a thunk so the consumer can `inject` it before the
 * class is declared, or to defer resolution until first use (cycle break).
 */
export function forwardRef<T>(fn: () => ServiceToken<T>): ForwardRef<T> {
  return new ForwardRef<T>(fn);
}

function isForwardRef<T>(x: unknown): x is ForwardRef<T> {
  return x instanceof ForwardRef;
}

function makeLazyProxy<T extends object>(getInstance: () => T): T {
  let cached: T | undefined;
  const get = (): T => (cached ??= getInstance());
  // Use a plain object as the proxy target. We forward EVERY trap to the real
  // instance via `get()`, ignoring `target` entirely — the target only exists
  // because Proxy requires one. (Don't use a function here: `function () {}`
  // has non-configurable own props like `length`/`prototype`/`name` that the
  // Proxy invariant forces us to mirror, breaking the abstraction.)
  return new Proxy({} as T, {
    get(_, prop) {
      const t = get();
      const v = (t as Record<PropertyKey, unknown>)[prop];
      // Auto-bind methods so `proxy.foo()` and detached `const fn = proxy.foo`
      // both invoke with the real instance as `this`.
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
    set(_, prop, value) {
      (get() as Record<PropertyKey, unknown>)[prop] = value;
      return true;
    },
    has(_, prop) {
      return prop in (get() as object);
    },
    deleteProperty(_, prop) {
      return Reflect.deleteProperty(get() as object, prop);
    },
    ownKeys() {
      return Reflect.ownKeys(get() as object);
    },
    getOwnPropertyDescriptor(_, prop) {
      // The descriptor must be configurable on a non-extensible-target proxy;
      // mark it so even if the underlying value would normally be non-configurable.
      const d = Object.getOwnPropertyDescriptor(get() as object, prop);
      if (d) d.configurable = true;
      return d;
    },
    getPrototypeOf() {
      return Reflect.getPrototypeOf(get() as object);
    },
  }) as T;
}

export function inject<T>(token: ServiceToken<T> | ForwardRef<T>): T;
export function inject<T>(
  token: ServiceToken<T> | ForwardRef<T>,
  options: { optional: true; skipSelf?: boolean },
): T | undefined;
export function inject<T>(
  token: ServiceToken<T> | ForwardRef<T>,
  options?: InjectOptions,
): T | undefined {
  const injector = getCurrentInjector();
  if (!injector) {
    throw new Error('Flint: inject() can only be called in injection context (Component constructor / field initializer / factory)');
  }

  if (isForwardRef<T>(token)) {
    // Capture the injector now (we may not be in injection context at first
    // property access), and resolve the real token lazily inside the proxy.
    return makeLazyProxy(() => {
      const real = token._resolve();
      const value = injector.get(real, options as { optional: true; skipSelf?: boolean });
      if (value === undefined) {
        throw new Error(`Flint: forwardRef target not found at access time`);
      }
      return value as object;
    }) as unknown as T;
  }

  return injector.get(token, options as { optional: true; skipSelf?: boolean });
}

/**
 * Run `fn` with `injector` installed as the active injection context. Inside
 * `fn`, `inject()` resolves against that injector. The previous current injector
 * is restored on return, even if `fn` throws.
 *
 * Use cases:
 * - Tests — instantiate / exercise a service outside a component.
 * - SSR — each request gets its own injector tree; this is how the framework
 *   enters per-request scope on the server.
 * - Anywhere you need `inject()` outside the usual injection sites (component
 *   constructor, field initializer, `useFactory`).
 *
 * @example
 * ```ts
 * const inj = new Injector(null, parseProviders([CartService]));
 * const cart = runInInjectionContext(inj, () => inject(CartService));
 * ```
 */
export function runInInjectionContext<T>(injector: Injector, fn: () => T): T {
  const prev = setCurrentInjector(injector);
  try {
    return fn();
  } finally {
    setCurrentInjector(prev);
  }
}

export function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void {
  const root = getRootInjector() as unknown as {
    providers: Map<unknown, { kind: 'value'; value: unknown }>;
    cache: Map<unknown, unknown>;
  };
  const instance: T = typeof factoryOrInstance === 'function'
    ? (factoryOrInstance as () => T)()
    : factoryOrInstance;
  // Bypass parseProviders — write directly as 'value' entry, AND seed cache to keep semantics of "already-resolved".
  root.providers.set(token, { kind: 'value', value: instance });
  root.cache.set(token, instance);
}
