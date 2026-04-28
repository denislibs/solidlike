export interface ContextToken<T> {
  readonly _name: string;
  readonly _hasDefault: boolean;
  readonly _default: T | undefined;
}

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
