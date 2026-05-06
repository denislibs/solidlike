import { getCurrentInjector, getRootInjector } from './injector.js';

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

export function inject<T>(token: ServiceToken<T>): T;
export function inject<T>(token: ServiceToken<T>, options: { optional: true; skipSelf?: boolean }): T | undefined;
export function inject<T>(token: ServiceToken<T>, options?: InjectOptions): T | undefined {
  const injector = getCurrentInjector();
  if (!injector) {
    throw new Error('Flint: inject() can only be called in injection context (Component constructor / field initializer / factory)');
  }
  return injector.get(token, options as { optional: true; skipSelf?: boolean });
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
