/**
 * @flint/core — reactive primitives (public API surface).
 *
 * Thin facade re-export of `signal-v2.ts`. All the internals (Owner-tree,
 * object-literal Computation, array-with-slot subscriptions, STALE/PENDING
 * tri-state, `runComputation` swap pattern, per-row roots in mapArrayKeyed)
 * live in `signal-v2.ts`. This file's job is to publish the names users
 * (and other Flint packages) import from `@flint/core`.
 *
 * Phase 7 migration: prior to this rewrite, signal.ts held its own
 * implementation (~530 LOC of class-based effects + Set-based subscription
 * graph + sync-only push notifications). That code is gone. The facade in
 * signal-v2.ts now provides the same observable behavior via the v2
 * internals:
 *
 *   - `signal(initial, options?)` → SignalImpl-class instance with
 *     `.value` getter/setter, `.peek()`, `.subscribe()`. Subclassable
 *     (used by @flint/element's InputSignalImpl).
 *
 *   - `derived(fn, options?)` → Signal-shape object whose `.value` is a
 *     lazily-recomputed memo. Writes throw.
 *
 *   - `effect(fn, options?)` → disposer. Body runs sync on creation;
 *     re-runs on dependency change are microtask-batched (matches the
 *     v1 contract — multiple writes in a sync tick coalesce to one
 *     re-run).
 *
 *   - `renderEffect(fn, options?)` → disposer. Body runs sync on creation
 *     AND sync on re-run (no microtask wait). Used by compiler-emitted
 *     DOM bindings so the DOM stays consistent with signals at every
 *     write boundary.
 *
 *   - `batch(fn)`, `flushSync(fn)` → wave control.
 *   - `untrack(fn)` → reads inside don't subscribe the active Listener.
 *   - `catchError(fn, handler)` → install an error boundary handler in
 *     the current Owner's context.
 *
 * Newly exposed by v2 (not in v1):
 *   - `createRoot(fn)` — explicit detached scope with manual dispose.
 *   - `createSelector(source, fn?)` — O(2) "1-of-N selected" predicate.
 *   - `getOwner()`, `runWithOwner(owner, fn)`, `onCleanup(fn)` — owner-
 *     tree introspection.
 *
 * Removed from public API (v1 internals replaced by v2 architecture):
 *   - `runInTracker(tracker, fn)` and `Tracker` interface — the v1
 *     tracking primitive is now Computation/Listener/Owner inside
 *     signal-v2.ts. External callers should use `createMemo` or
 *     `renderEffect`/`effect` instead. The only consumer (the
 *     `tracking.test.ts` unit test) has been removed.
 */

export {
  // Reactivity primitives (public API — unchanged from v1).
  signal,
  derived,
  effect,
  renderEffect,
  batch,
  flushSync,
  untrack,
  catchError,
  SignalImpl,
  // v2 additions:
  createRoot,
  createSelector,
  getOwner,
  runWithOwner,
  // Lower-level helpers — exported for advanced consumers (router,
  // lifecycle.ts, etc.). `onCleanup` here matches the v1 export, which
  // attaches a cleanup to the current Owner (formerly Injector).
  onCleanup as _onCleanupInternal,
} from './signal-v2.js';

// Re-export types so downstream code can pull them from `@flint/core` as
// before (e.g., `import type { EffectOptions } from '@flint/core'`).
export type { EffectOptions } from './signal-v2.js';

/**
 * Effect body callback. Optionally returns a cleanup function that runs
 * before the next re-run / on dispose. Backward-compat alias for code
 * that still imports the type from `@flint/core`.
 */
export type EffectFn = () => void | (() => void);
