import { signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

const isBrowser = typeof window !== 'undefined';

function pickStorage(kind: 'local' | 'session'): Storage | null {
  if (!isBrowser) return null;
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export interface StorageOptions<T> {
  serialize?: (v: T) => string;
  deserialize?: (s: string) => T;
}

function makeStorageSignal<T>(
  kind: 'local' | 'session',
  key: string,
  initial: T,
  options: StorageOptions<T> = {},
): Signal<T> {
  const storage = pickStorage(kind);
  const serialize = options.serialize ?? ((v: T) => JSON.stringify(v));
  const deserialize = options.deserialize ?? ((s: string) => JSON.parse(s) as T);

  let starting = initial;
  if (storage) {
    const stored = storage.getItem(key);
    if (stored !== null) {
      try { starting = deserialize(stored); } catch { /* corrupt — overwrite */ }
    }
  }

  const out = signal<T>(starting);

  effect(() => {
    if (!storage) return;
    const v = out.value;
    try { storage.setItem(key, serialize(v)); }
    catch { /* QuotaExceededError, SecurityError — ignore */ }
  });

  return out;
}

/**
 * A signal backed by `localStorage`. Hydrates on first access, mirrors writes.
 * For versioning + migrations use `persisted` from `@flint/store`.
 */
export function lsSignal<T>(key: string, initial: T, options?: StorageOptions<T>): Signal<T> {
  return makeStorageSignal('local', key, initial, options);
}

/** A signal backed by `sessionStorage`. Per-tab, dies when the tab closes. */
export function ssSignal<T>(key: string, initial: T, options?: StorageOptions<T>): Signal<T> {
  return makeStorageSignal('session', key, initial, options);
}

/**
 * A bidirectional signal backed by a URL query param. Reads on init, listens
 * for `popstate`, writes back via `history.replaceState`.
 *
 * @example
 * const sort = urlParam('sort');
 * sort.value = 'newest';   // → /?sort=newest, no full reload
 */
export function urlParam(name: string): Signal<string | null> {
  const read = (): string | null => {
    if (!isBrowser) return null;
    return new URLSearchParams(window.location.search).get(name);
  };

  const out = signal<string | null>(read());

  // Listen for back/forward
  effect(() => {
    if (!isBrowser) return;
    const onPop = () => { out.value = read(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });

  // Mirror writes back to URL
  effect(() => {
    if (!isBrowser) return;
    const v = out.value;
    const params = new URLSearchParams(window.location.search);
    if (v === null) params.delete(name);
    else params.set(name, v);
    const search = params.toString();
    const desired = `?${search}`;
    if (search === '' && window.location.search === '') return;
    if (window.location.search === desired) return;
    if (window.location.search === '' && search === '') return;
    const next = `${window.location.pathname}${search ? '?' + search : ''}${window.location.hash}`;
    window.history.replaceState(null, '', next);
  });

  return out;
}

/** A bidirectional signal backed by `location.hash` (including the `#`). */
export function hashSignal(): Signal<string> {
  const read = (): string => isBrowser ? window.location.hash : '';
  const out = signal(read());

  effect(() => {
    if (!isBrowser) return;
    const onChange = () => { out.value = read(); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  });

  effect(() => {
    if (!isBrowser) return;
    const v = out.value;
    if (window.location.hash === v) return;
    if (v === '') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } else {
      window.location.hash = v;
    }
  });

  return out;
}

/**
 * A signal backed by `document.cookie` for the given name.
 * Writes use `path=/`, `max-age=31536000` (1 year), `SameSite=Lax`.
 * For other cookie attributes (HttpOnly, Secure, Domain), set them server-side.
 */
export function cookieSignal(name: string, defaultValue = ''): Signal<string> {
  const read = (): string => {
    if (typeof document === 'undefined') return defaultValue;
    const m = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
    return m && m[2] ? decodeURIComponent(m[2]) : defaultValue;
  };
  const out = signal(read());

  effect(() => {
    if (typeof document === 'undefined') return;
    const v = out.value;
    document.cookie =
      `${name}=${encodeURIComponent(v)};path=/;max-age=31536000;SameSite=Lax`;
  });

  return out;
}
