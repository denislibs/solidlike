import type { Signal } from '@flint/core';

export interface PersistedOptions<T> {
  /** Storage key. Combined with internal version sentinel as `<key>__v`. */
  key: string;
  /** `'local'` (persists across tabs) or `'session'` (per-tab). Defaults to local. */
  storage?: 'local' | 'session';
  /** Bump to invalidate stored value when shape changes. */
  version?: number;
  /** Custom serializer; defaults to `JSON.stringify`. */
  serialize?: (v: T) => string;
  /** Custom deserializer; defaults to `JSON.parse`. */
  deserialize?: (s: string) => T;
}

function pickStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof globalThis === 'undefined') return null;
  try {
    return kind === 'session'
      ? (globalThis as { sessionStorage?: Storage }).sessionStorage ?? null
      : (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    // Some browsers throw on access in private/incognito modes.
    return null;
  }
}

/**
 * Synchronise an existing signal with `localStorage` / `sessionStorage`.
 * On creation, attempts to hydrate the signal from storage (if a value with
 * the matching version is present). After that, every write to the signal is
 * mirrored back to storage. Returns the same signal for chaining.
 *
 * SSR-safe: silently no-ops when storage is unavailable.
 *
 * @example
 * ```ts
 * const cart = persisted(signal<Item[]>([]), { key: 'cart', version: 1 });
 * ```
 */
export function persisted<T>(sig: Signal<T>, options: PersistedOptions<T>): Signal<T> {
  const storage = pickStorage(options.storage ?? 'local');
  if (!storage) return sig;

  const serialize = options.serialize ?? ((v: T) => JSON.stringify(v));
  const deserialize = options.deserialize ?? ((s: string) => JSON.parse(s) as T);
  const versionKey = `${options.key}__v`;
  const expectedVersion = options.version ?? 0;

  // Hydrate.
  const stored = storage.getItem(options.key);
  if (stored !== null) {
    const ver = parseInt(storage.getItem(versionKey) ?? '0', 10);
    if (ver === expectedVersion) {
      try { sig.value = deserialize(stored); }
      catch { /* corrupt entry — ignore and overwrite on next write */ }
    } else {
      // Version mismatch: drop stale entry; keep current signal value as fresh start.
      storage.removeItem(options.key);
      storage.removeItem(versionKey);
    }
  }

  // Mirror writes to storage. Ignore quota errors so the app keeps working.
  sig.subscribe((v) => {
    try {
      storage.setItem(options.key, serialize(v));
      if (options.version !== undefined) storage.setItem(versionKey, String(options.version));
    } catch { /* QuotaExceededError, SecurityError, etc. */ }
  });

  return sig;
}
