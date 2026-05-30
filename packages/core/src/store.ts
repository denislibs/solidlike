/**
 * `store(initial)` — a deep, mutation-style reactive container.
 *
 * Unlike `signal`, you mutate the object/array in place. Property reads are
 * tracked, property writes notify subscribers. Nested objects and arrays
 * are recursively proxied, so `state.user.name = 'x'` and
 * `state.items.push(x)` both trigger reactivity at the right granularity.
 *
 * ```ts
 * const s = store({ count: 0, items: [] as string[] });
 *
 * effect(() => console.log(s.count));        // logs 0
 * s.count = 1;                                // logs 1 (next microtask)
 * s.items.push('foo');                        // length signal fires
 * ```
 *
 * Implementation: per-key `SignalImpl` instances created lazily on first
 * read. Writes set the underlying signal's value (notifying trackers).
 * For arrays, mutating methods (`push`, `splice`, etc.) are wrapped to
 * fire the `length` signal and any per-index signals whose value changed.
 *
 * Caveats:
 * - Class instances, `Map`, `Set`, `Date` etc. are stored as opaque values
 *   (no deep proxying inside them). Replace them whole.
 * - Functions stored as values are NOT bound — caller is responsible for
 *   `this` binding.
 * - Adding a brand-new key (`s.newKey = ...`) is reactive ONLY if someone
 *   read `s.newKey` first (so a signal was created). Use a key with an
 *   initial `undefined` if you need this; otherwise the first read after
 *   the write tracks correctly going forward.
 */

import { SignalImpl } from './signal.js';

/** WeakMap key: raw target → its Proxy. Ensures `state.items === state.items`
 *  (identity preserved across reads). */
const PROXY_CACHE = new WeakMap<object, object>();

/** WeakMap key: raw target → per-key signal map. Per-target rather than
 *  closure-captured so multiple `store()` calls over the same underlying
 *  object share signals (rare, but correct). */
const SIGNALS = new WeakMap<object, Map<PropertyKey, SignalImpl<unknown>>>();

const ARRAY_MUTATORS: ReadonlySet<string> = new Set([
  'push', 'pop', 'shift', 'unshift', 'splice',
  'sort', 'reverse', 'fill', 'copyWithin',
]);

function isPlainObject(v: unknown): v is Record<PropertyKey, unknown> {
  if (v === null || typeof v !== 'object') return false;
  if (Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isProxyable(v: unknown): v is object {
  return isPlainObject(v) || Array.isArray(v);
}

/** Create a deep reactive store over the given object/array. Same input
 *  returns the same proxy (cached) so identity is stable. */
export function store<T extends object>(initial: T): T {
  if (!isProxyable(initial)) {
    throw new TypeError('store() expects a plain object or array');
  }
  return makeProxy(initial) as T;
}

function getSignals(target: object): Map<PropertyKey, SignalImpl<unknown>> {
  let map = SIGNALS.get(target);
  if (!map) {
    map = new Map();
    SIGNALS.set(target, map);
  }
  return map;
}

function ensureSignal(target: object, key: PropertyKey): SignalImpl<unknown> {
  const map = getSignals(target);
  let sig = map.get(key);
  if (!sig) {
    sig = new SignalImpl((target as Record<PropertyKey, unknown>)[key]);
    map.set(key, sig);
  }
  return sig;
}

function makeProxy(target: object): object {
  const cached = PROXY_CACHE.get(target);
  if (cached) return cached;

  const proxy = new Proxy(target, {
    get(t, key, receiver) {
      // Symbol access (e.g. Symbol.iterator) skip tracking — too noisy and
      // these don't typically represent reactive state. Return the raw
      // function UNBOUND so `this` inside (e.g. the iterator) lands as the
      // proxy and per-index reads still go through our trap.
      if (typeof key === 'symbol') {
        return Reflect.get(t, key, receiver);
      }

      // Array mutator methods — return wrapped version that fires signals
      // after the underlying mutation runs.
      if (Array.isArray(t) && typeof key === 'string' && ARRAY_MUTATORS.has(key)) {
        return wrapArrayMutator(t, key);
      }

      const sig = ensureSignal(t, key);
      const v = sig.value;  // read .value to subscribe the current tracker

      // Lazy deep-proxy: nested object/array reads return a child proxy.
      if (isProxyable(v)) return makeProxy(v);
      // Function handling:
      //  - On arrays: leave unbound so methods like .map/.filter iterate
      //    through the proxy (tracking each index/length read).
      //  - On plain objects: bind to the raw target so `this` inside the
      //    user's method doesn't recurse through our traps.
      if (typeof v === 'function') {
        return Array.isArray(t) ? v : (v as Function).bind(t);
      }
      return v;
    },

    set(t, key, value, receiver) {
      if (typeof key === 'symbol') {
        return Reflect.set(t, key, value, receiver);
      }
      const old = (t as Record<PropertyKey, unknown>)[key];
      Reflect.set(t, key, value, receiver);
      if (Object.is(old, value)) return true;
      const map = getSignals(t);
      const sig = map.get(key);
      if (sig) sig.value = value;
      // If no signal yet, no subscribers — future reads will pick up the
      // new value via ensureSignal.
      return true;
    },

    deleteProperty(t, key) {
      if (!Reflect.has(t, key)) return true;
      Reflect.deleteProperty(t, key);
      const sig = SIGNALS.get(t)?.get(key);
      if (sig) sig.value = undefined;
      return true;
    },

    has(t, key) {
      // Track presence reads — same signal so `key in s` re-runs effects
      // when the key is added/removed.
      if (typeof key !== 'symbol') ensureSignal(t, key).value;
      return Reflect.has(t, key);
    },

    ownKeys(t) {
      // No "all keys" tracker signal v1 — Object.keys(s) doesn't re-run
      // effects when keys are added. Document this limitation. Acceptable
      // for typical patterns where keys are known up-front.
      return Reflect.ownKeys(t);
    },
  });

  PROXY_CACHE.set(target, proxy);
  return proxy;
}

/** After an array mutator runs, fire the `length` signal if length changed
 *  and any per-index signal whose value changed. Subscribers iterating the
 *  array (typical .map() pattern) read length and re-fire from that. */
function wrapArrayMutator(arr: unknown[], method: string): (...args: unknown[]) => unknown {
  return function (...args: unknown[]): unknown {
    const before = arr.slice();
    // Run the real method against the raw array. Returns whatever the
    // method returns (e.g. push returns new length).
    const result = (Array.prototype[method as keyof typeof Array.prototype] as Function).apply(arr, args);
    const map = SIGNALS.get(arr);
    if (!map) return result;
    if (before.length !== arr.length) {
      const lenSig = map.get('length');
      if (lenSig) lenSig.value = arr.length;
    }
    const maxLen = Math.max(before.length, arr.length);
    for (let i = 0; i < maxLen; i++) {
      const sig = map.get(String(i));
      if (!sig) continue;
      const newVal = i < arr.length ? arr[i] : undefined;
      if (!Object.is(sig.peek(), newVal)) sig.value = newVal;
    }
    return result;
  };
}
