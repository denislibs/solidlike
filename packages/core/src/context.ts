/**
 * Opaque token created by {@link context}. Identifies a value type for
 * provider/consumer pairing across the component tree. Token identity is by
 * reference — two `context()` calls with the same name produce different tokens.
 */
export interface ContextToken<T> {
  readonly _name: string;
  readonly _hasDefault: boolean;
  readonly _default: T | undefined;
}

/**
 * Create a context token that can be provided by a parent component
 * via {@link Component.provide} and consumed by descendants via
 * {@link Component.useContext}.
 *
 * The optional `defaultValue` is returned when no provider is found.
 *
 * @example
 * ```ts
 * export const ThemeContext = context<{ theme: 'light' | 'dark' }>('theme', { theme: 'light' });
 *
 * class App extends Component {
 *   onMount() { this.provide(ThemeContext, signal({ theme: 'dark' })); }
 * }
 *
 * class DeepChild extends Component {
 *   theme = this.useContext(ThemeContext);
 * }
 * ```
 */
export function context<T>(name: string, defaultValue: T): ContextToken<T>;
export function context<T>(name: string): ContextToken<T | undefined>;
export function context<T>(name: string, defaultValue?: T): ContextToken<T | undefined> {
  return {
    _name: name,
    _hasDefault: arguments.length > 1,
    _default: defaultValue
  };
}

export const CONTEXT_REQUEST_EVENT = 'flint-context-request';
export const CONTEXT_PROVIDER_ADDED_EVENT = 'flint-context-provider-added';
export const CONTEXT_PROVIDER_REMOVED_EVENT = 'flint-context-provider-removed';

export interface ContextRequestDetail<T = unknown> {
  token: ContextToken<T>;
  respond: (signal: { value: T; peek(): T; subscribe(cb: (v: T) => void): () => void }) => void;
}

export interface ContextProviderAddedDetail {
  token: ContextToken<unknown>;
}

export interface ContextProviderRemovedDetail {
  token: ContextToken<unknown>;
}
