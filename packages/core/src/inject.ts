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

const injectionStack: object[] = [];
const rootRegistry = new Map<unknown, unknown>();

export function __pushInjectionFrame(frame: object): void {
  injectionStack.push(frame);
}

export function __popInjectionFrame(frame: object): void {
  const idx = injectionStack.indexOf(frame);
  if (idx !== -1) injectionStack.splice(idx, 1);
}

export function __resetInjectionRegistry(): void {
  rootRegistry.clear();
  injectionStack.length = 0;
}

export function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void {
  const instance: T = typeof factoryOrInstance === 'function'
    ? (factoryOrInstance as () => T)()
    : factoryOrInstance;
  rootRegistry.set(token, instance);
}

export function inject<T>(token: ServiceToken<T>): T {
  if (injectionStack.length === 0) {
    throw new Error('Flint: inject() can only be called in field initializers of @Component classes or service classes');
  }
  if (rootRegistry.has(token)) {
    return rootRegistry.get(token) as T;
  }
  // Auto-instantiate class tokens.
  if (typeof token === 'function' && (token as Function).prototype) {
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const instance = new (token as new () => T)();
      rootRegistry.set(token, instance);
      return instance;
    } finally {
      __popInjectionFrame(frame);
    }
  }
  const name = token instanceof InjectionToken ? token.name : '<unknown>';
  throw new Error(`Flint: no provider for ${name}`);
}
