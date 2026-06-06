/**
 * @flint/core — reactive core, v2.
 *
 * Internal Solid-style architecture, but the Flint public API (`signal()`,
 * `effect()` with disposer, `.value` access, `derived()` returning a Signal)
 * is preserved through a thin adapter layer in `signal.ts`. This file is
 * the engine; the file next door is the facade.
 *
 * Architectural inspiration: SolidJS by Ryan Carniato (MIT) — particularly
 * the Owner-tree, object-literal Computation, array-with-slot subscription
 * graph, and STALE/PENDING tri-state machine. Algorithm names borrowed for
 * future readers familiar with the Solid source: `readSignal`, `writeSignal`,
 * `runComputation`, `cleanNode`, `runTop`, `lookUpstream`, `markDownstream`.
 *
 * Differences from Solid (intentional, not omissions):
 *   - No transitions / shadow-graph (no tValue/tState/tOwned). We don't ship
 *     time-slicing yet, so the parallel-universe state is dead weight.
 *   - No external-source interop, no DevHooks. Can be added later if needed.
 *   - DI lives on Owner.context[DI_SYMBOL] — providers map. Injector class
 *     (in injector.ts) becomes a thin facade for parseProviders + Owner
 *     creation; the runtime ownership graph is the Owner tree here.
 *
 * What this file gives the rest of @flint/core:
 *   - SignalState, Owner, Computation, Memo types — internal
 *   - createComputation, runComputation, cleanNode — internal
 *   - readSignal, writeSignal — internal
 *   - createSignal, createMemo, createRenderEffect, createEffect — internal
 *     primitives in Solid's tuple shape. The Flint facade in signal.ts wraps
 *     these into our `signal()`/`derived()`/`effect()` APIs.
 *   - createRoot, getOwner, runWithOwner, untrack, batch — exposed
 *   - createSelector — exposed
 */

// ─── Public-shape types we still need from elsewhere ───────────────────────
// (Type-only imports — no runtime cost. Hoisted to the top so both the
// internal section AND the facade-layer at the bottom can use them.)
import { SIGNAL } from './types.js';
import type { Signal, SignalOptions, SubscribeOptions } from './types.js';

// ─── State constants ───────────────────────────────────────────────────────
/** No work pending. */
const CLEAN = 0 as const;
/** Definitely needs to be recomputed. */
const STALE = 1 as const;
/** Upstream marked dirty; we MAY need recompute. Lazy validation on next read. */
const PENDING = 2 as const;
type ComputationState = typeof CLEAN | typeof STALE | typeof PENDING;

// ─── Core data shapes (object literals, lazy-allocated arrays) ─────────────

/**
 * Owner — node in the ownership tree. Created by `createRoot` (root) or
 * implicitly by any Computation (which IS an Owner — Computation extends
 * Owner shape).
 *
 * - `owned`: child Computations created while this Owner was active.
 * - `cleanups`: onCleanup functions registered while this Owner was active.
 * - `owner`: parent in the tree. Null for detached roots.
 * - `context`: DI providers map + ErrorBoundary handler list, indexed by
 *   Symbol keys. Lookup walks owner.owner.owner... chain (inherited).
 */
export interface Owner {
  owned: Computation[] | null;
  cleanups: Array<() => void> | null;
  owner: Owner | null;
  context: Record<symbol, unknown> | null;
  /**
   * Distance from the root in the owner-tree. Set at creation:
   * `parent ? parent.depth + 1 : 0`. Lets scheduler order Computations by
   * depth in the drain phase so a parent re-runs before its children.
   */
  depth: number;
}

/**
 * A reactive cell. Plain object — V8 keeps hidden-class stable when fields
 * are written in this exact order. `observers`/`observerSlots` are lazy:
 * null while no tracker subscribes; allocated together on first subscribe.
 *
 * `equals` is per-signal (set by `createSignal({equals: ...})`). The
 * default `Object.is` lives on a shared module-level reference to avoid
 * per-signal closure allocation.
 */
export interface SignalState<T> {
  value: T;
  observers: Computation[] | null;
  observerSlots: number[] | null;
  equals: ((a: T, b: T) => boolean) | null;
}

/**
 * Computation — both an Owner (owns children) and a reactive consumer.
 * Used for createEffect / createRenderEffect / createMemo.
 *
 * - `fn`: user code. Receives the previous return for "current"-threading
 *   (Solid's `createRenderEffect(fn, init)` pattern). Renderable bindings
 *   use this to carry "what's mounted so far".
 * - `state`: CLEAN / STALE / PENDING — see constants.
 * - `pure`: true for memo and renderEffect (DOM bindings) — go in Updates
 *   queue and may participate in a synchronous cascade. False for user
 *   `createEffect` — go in Effects queue, run AFTER pure work settles.
 * - `value`: last produced value. For memos, also the "value" half (memo
 *   extends SignalState — see Memo).
 * - `updatedAt`: ExecCount when last run. Guards re-runTops in same wave.
 * - Error handlers are NOT a separate field — they're stored in
 *   `context[ERROR_HANDLERS]` (see catchError), inherited through the
 *   owner chain at creation time via `context: Owner ? Owner.context :
 *   null` snapshot. handleError walks the failing node's context first
 *   to find the nearest installed handler.
 */
export interface Computation extends Owner {
  fn: ((current: unknown) => unknown) | null;
  state: ComputationState;
  sources: SignalState<unknown>[] | null;
  sourceSlots: number[] | null;
  value: unknown;
  updatedAt: number;
  pure: boolean;
  /**
   * `true` if this is a renderEffect (sync flush). False for user `effect`.
   * Only matters when scheduling: writes inside pure-Updates batches add
   * sync render-effects, then writes inside DOM-binding effects might
   * trigger more pure work that must drain before paint.
   */
  sync: boolean;
  /**
   * Lock to detect self-referential cycles. Set true at the start of
   * `runComputation`, false at the end. If `updateComputation` sees this
   * already true, the computation has read its own value during its
   * compute — throw a clear "cycle detected" error rather than recursing
   * infinitely or returning a stale half-baked value.
   */
  running: boolean;
  /**
   * Distance from the root in the owner-tree. Used to order pending
   * Computations during a drain so parents run before children
   * (parent-effect commits its state before child-effects observe it).
   * Computed lazily at construction: owner.depth + 1 (root = 0).
   */
  depth: number;
}

/** Memo = Computation + SignalState. */
export interface Memo<T> extends Computation, SignalState<T> {
  value: T;
}

// ─── Module-level reactivity state ─────────────────────────────────────────
/** Current Owner — who owns newly created Computations. */
let Owner: Owner | null = null;
/** Current Listener — what tracks the next readSignal. Owner and Listener
 *  are usually the same Computation, but `untrack(fn)` sets Listener to null
 *  while keeping Owner so onCleanup still attaches correctly. */
let Listener: Computation | null = null;
/**
 * Sync work queue — pending PURE Computations (memos, renderEffects, DOM
 * bindings) to run in the current write wave. Allocated by `runUpdates`;
 * null between waves.
 */
let pending: Computation[] | null = null;
/**
 * Async user-effect queue. Distinct from `pending` because v1's contract is
 * "multiple signal writes in the same sync tick coalesce to one effect
 * re-run via microtask". Memos / render-effects (DOM bindings) DON'T batch
 * — they need synchronous DOM consistency. So we split by `pure` flag:
 *   - `pure === true`  → pending (sync drain at end of writeSignal's wave)
 *   - `pure === false` → asyncEffects (microtask-batched, drained once
 *     per microtask regardless of how many writes happened)
 */
const asyncEffects: Set<Computation> = new Set();
let asyncFlushScheduled = false;
/** Monotonic counter incremented at the start of each runUpdates wave.
 *  Used by `updatedAt` to detect "we already ran this wave, skip". */
let ExecCount = 0;

function scheduleAsync(c: Computation): void {
  asyncEffects.add(c);
  if (!asyncFlushScheduled) {
    asyncFlushScheduled = true;
    queueMicrotask(flushAsyncEffects);
  }
}

function flushAsyncEffects(): void {
  asyncFlushScheduled = false;
  // Drain to fixed-point: re-runs of one effect may write signals that
  // schedule more async effects; loop until everything settles. Bounded
  // by MAX_WAVE_ITERS — runaway cycles (effects mutually writing each
  // other's signals) bail out and log via handleError rather than
  // freezing the page.
  let iters = 0;
  while (asyncEffects.size > 0) {
    if (++iters > MAX_WAVE_ITERS) {
      asyncEffects.clear();
      const err = new Error(
        'Flint: reactive cycle detected — async drain exceeded ' +
        MAX_WAVE_ITERS + ' iterations',
      );
      // No surrounding writer to throw to (we're in a microtask). Log
      // via the standard error path so error boundaries that observed
      // the failing effects see it.
      // eslint-disable-next-line no-console
      console.error(err);
      return;
    }
    const queue = [...asyncEffects];
    asyncEffects.clear();
    // Topo-sort by depth so parent effects run before child effects in
    // the same drain pass (e.g., parent component re-renders before
    // child component's dependent effect picks up the new value).
    queue.sort(byDepth);
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i]!;
      if (c.state !== CLEAN) {
        // runTop expects to be inside a wave (pending != null). Wrap.
        runUpdates(() => runTop(c), false);
      }
    }
  }
}

/** Reused default equality predicate so per-signal options don't allocate. */
const DEFAULT_EQUALS = Object.is;

/** Generic detached owner for createRoot's "no parent" case. Object literal
 *  (not a class) so V8 inline-caches the shape correctly. */
const UNOWNED: Owner = {
  owned: null,
  cleanups: null,
  owner: null,
  context: null,
  depth: 0,
};

// ─── Owner / Listener accessors ────────────────────────────────────────────
export function getOwner(): Owner | null { return Owner; }
export function getListener(): Computation | null { return Listener; }

/**
 * Directly install a new Owner. Used by `injector.ts` to keep its `owner`
 * field in lockstep with the reactive Owner global so that effects created
 * inside an Injector scope land in that scope's owner-tree node.
 *
 * Returns the previous Owner — caller must restore on unwind, exactly like
 * `setCurrentInjector` did before the v2 swap. Do NOT call this from
 * within a `runComputation` body — it would clobber the swap-restore
 * protocol that protects per-effect re-runs.
 */
export function setOwner(next: Owner | null): Owner | null {
  const prev = Owner;
  Owner = next;
  return prev;
}

/**
 * Create a bare Owner node and attach it to `parent` (or leave detached
 * if parent is null). Doesn't run a function — used by Injector to give
 * itself a permanent home in the owner-tree without going through
 * `createRoot`'s function-bound semantics.
 */
export function createOwner(parent: Owner | null): Owner {
  return {
    owned: null,
    cleanups: null,
    owner: parent,
    context: parent ? parent.context : null,
    depth: parent ? parent.depth + 1 : 0,
  };
}

/** Force a specific Owner during `fn`. Used by Suspense / portal / async
 *  reactivity that must execute in a known scope despite running outside
 *  the original render. Errors are routed to the standard handler chain. */
export function runWithOwner<T>(owner: Owner | null, fn: () => T): T | undefined {
  const prevOwner = Owner;
  const prevListener = Listener;
  Owner = owner;
  Listener = null;
  try {
    return runUpdates(fn, true);
  } catch (err) {
    handleError(err, Owner);
    return undefined;
  } finally {
    Owner = prevOwner;
    Listener = prevListener;
  }
}

// ─── Error-handler chain (catchError / ErrorBoundary) ──────────────────────
/** Symbol-keyed slot on Owner.context where catchError stacks its handler
 *  array. Walking owner.owner.owner... finds the nearest handler. */
const ERROR_HANDLERS: unique symbol = Symbol('flint.errorHandlers');

function lookupErrorHandlers(owner: Owner | null): Array<(err: unknown) => void> | null {
  let o = owner;
  while (o !== null) {
    if (o.context !== null) {
      const list = o.context[ERROR_HANDLERS] as Array<(err: unknown) => void> | undefined;
      if (list) return list;
    }
    o = o.owner;
  }
  return null;
}

/** `startFrom` is the owning Owner where the throw originated — usually
 *  the failing Computation. We look up the handler chain from THAT node's
 *  context snapshot, not from the dynamic Owner global, so that error
 *  handlers installed by an ancestor catchError stay reachable even after
 *  the catchError call has unwound. */
function handleError(err: unknown, startFrom: Owner | null): void {
  const handlers = lookupErrorHandlers(startFrom);
  if (!handlers) throw err;
  try {
    for (const h of handlers) h(err);
  } catch (rethrown) {
    // Handler itself threw — bubble to the next outer handler if any,
    // otherwise crash up (uncaught).
    handleError(rethrown, startFrom ? startFrom.owner : null);
  }
}

// ─── Subscription graph (readSignal / writeSignal) ─────────────────────────

/**
 * Subscribe the current Listener to `source`. Solid-style: parallel arrays
 * with slot indices for O(1) removal on dispose. Last-observer dedup
 * catches the common "tracker reads same signal repeatedly" case without
 * a hash lookup.
 *
 * Lazy allocation: both `Listener.sources`/`Listener.sourceSlots` and
 * `source.observers`/`source.observerSlots` start as null and get
 * allocated together on first subscribe.
 */
function subscribe(source: SignalState<unknown>): void {
  const tracker = Listener!;
  const observers = source.observers;
  // Cheap dedup against the last observer. Rare interleaved duplicates are
  // tolerable — slot bookkeeping stays consistent because each subscribe
  // pushes its own (source, slot) pair.
  if (observers !== null && observers[observers.length - 1] === tracker) return;

  const observerLen = observers !== null ? observers.length : 0;
  const sourceLen = tracker.sources !== null ? tracker.sources.length : 0;

  if (tracker.sources === null) {
    tracker.sources = [source];
    tracker.sourceSlots = [observerLen];
  } else {
    tracker.sources.push(source);
    tracker.sourceSlots!.push(observerLen);
  }
  if (observers === null) {
    source.observers = [tracker];
    source.observerSlots = [sourceLen];
  } else {
    observers.push(tracker);
    source.observerSlots!.push(sourceLen);
  }
}

/**
 * Read a signal's value. If a Listener is active, subscribes it. If the
 * source is itself a Memo with state != CLEAN, validates lazily before
 * returning — that's the "pull" half of Solid's push-mark / pull-validate
 * model.
 */
export function readSignal<T>(state: SignalState<T> | Memo<T>): T {
  // Memo lazy validation: if we have sources AND state is dirty, recompute
  // or look upstream. Plain signals never set state (they're not
  // Computations), so this branch only fires for Memos.
  const maybeComp = state as unknown as Computation;
  // Cycle detection: reading our own value while we're computing it is
  // a self-reference. Plain signals don't have `running` field
  // (undefined ⇒ falsy ⇒ no throw); only memos enter this branch.
  if (maybeComp.running) {
    throw new Error('Flint: reactive cycle detected (read own value during compute)');
  }
  if (maybeComp.sources !== undefined && maybeComp.state !== CLEAN) {
    if (maybeComp.state === STALE) {
      updateComputation(maybeComp);
    } else {
      // PENDING — verify whether anything upstream actually changed.
      // If yes, lookUpstream cascades back into updateComputation.
      const prev = pending;
      pending = null;
      runUpdates(() => lookUpstream(maybeComp), false);
      pending = prev;
    }
  }
  if (Listener !== null) subscribe(state as SignalState<unknown>);
  return state.value;
}

/**
 * Write a new value to a signal. Schedules observers — does NOT execute
 * them synchronously. Caller is expected to be inside (or kick off) a
 * runUpdates wave; we rely on `runUpdates(fn, false)` to wrap unbatched
 * writes via the createSignal setter.
 *
 * `isComp` = true when called from a Memo's own self-publish path — it
 * means the source isn't really "user-written", and we shouldn't mark it
 * downstream a second time (its memo-recompute already did the marking).
 */
export function writeSignal<T>(state: SignalState<T> | Memo<T>, next: T, _isComp?: boolean): T {
  const cur = state.value;
  const eq = state.equals ?? DEFAULT_EQUALS;
  if (eq && eq(cur, next)) return cur;
  state.value = next;
  if (state.observers && state.observers.length) {
    // Sync cycle detection: if any observer about to be marked is the
    // currently-executing Listener (i.e., the effect that just wrote this
    // signal is also subscribed to it), that's a direct self-write loop.
    // Throw sync so the offending call stack sees the error, instead of
    // letting MAX_WAVE_ITERS catch it asynchronously after 100 microtasks.
    if (Listener !== null && Listener.running) {
      const observers = state.observers;
      for (let i = 0; i < observers.length; i++) {
        if (observers[i] === Listener) {
          throw new Error('Flint: reactive cycle detected (effect writes a signal it depends on)');
        }
      }
    }
    runUpdates(() => {
      const observers = state.observers!;
      for (let i = 0; i < observers.length; i++) {
        const o = observers[i]!;
        if (o.state === CLEAN) {
          if (o.pure) pending!.push(o);
          else scheduleAsync(o);
          // Pre-mark all downstream as PENDING so derived chains know
          // "something upstream is dirty, validate before yielding value".
          // If `o` is itself a memo with observers, push the marker down.
          if ((o as Memo<unknown>).observers) markDownstream(o as Memo<unknown>);
        }
        o.state = STALE;
      }
      if (pending!.length > 1e6) {
        pending = [];
        throw new Error('Flint: too many pending updates — likely an infinite loop');
      }
    }, false);
  }
  return next;
}

/** Walk downstream from a memo and paint every clean observer PENDING.
 *  Stops at already-marked observers — they've already propagated. */
function markDownstream(node: Memo<unknown>): void {
  const observers = node.observers;
  if (!observers) return;
  for (let i = 0; i < observers.length; i++) {
    const o = observers[i]!;
    if (o.state === CLEAN) {
      o.state = PENDING;
      if (o.pure) pending!.push(o);
      else scheduleAsync(o);
      if ((o as Memo<unknown>).observers) markDownstream(o as Memo<unknown>);
    }
  }
}

/**
 * Validate a PENDING node by walking upstream. If ANY ancestor is STALE,
 * recompute it (which may cascade back via writeSignal). If everything
 * upstream is clean by the time we look, this node's PENDING resolves to
 * CLEAN without recompute — the cheap exit that PENDING enables.
 *
 * `ignore` short-circuits self-comparison for chains where lookUpstream
 * was called from readSignal of the node itself.
 */
function lookUpstream(node: Computation, ignore?: Computation): void {
  node.state = CLEAN;
  const sources = node.sources;
  if (!sources) return;
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i] as Memo<unknown>;
    if (source.sources !== undefined) {  // memo
      const s = source.state;
      if (s === STALE) {
        if (source !== ignore && source.updatedAt < ExecCount) {
          runTop(source);
        }
      } else if (s === PENDING) {
        lookUpstream(source, ignore);
      }
    }
  }
}

// ─── Computation lifecycle ─────────────────────────────────────────────────

/**
 * Create a new Computation node. Attaches to current Owner.owned if any.
 *
 * Object-literal shape (not class) so V8 inline-caches the same hidden
 * class across all Computations regardless of where they were created.
 */
function createComputation(
  fn: ((current: unknown) => unknown) | null,
  init: unknown,
  pure: boolean,
  state: ComputationState = STALE,
  sync = false,
): Computation {
  const c: Computation = {
    // Owner fields
    owned: null,
    cleanups: null,
    owner: Owner,
    context: Owner ? Owner.context : null,
    depth: Owner ? Owner.depth + 1 : 0,
    // Computation fields
    fn,
    state,
    sources: null,
    sourceSlots: null,
    value: init,
    updatedAt: 0,
    pure,
    sync,
    running: false,
  };
  if (Owner !== null && Owner !== UNOWNED) {
    if (Owner.owned === null) Owner.owned = [c];
    else Owner.owned.push(c);
  }
  return c;
}

/** Run a computation: clean its old sources, swap Owner/Listener to it,
 *  invoke fn(prevValue), publish new value (if it's a memo). Throws on
 *  self-referential cycle (computation reads its own value during its
 *  compute — detected via the `running` flag). */
function runComputation(node: Computation, value: unknown, time: number): void {
  if (node.fn === null) return;
  if (node.running) {
    throw new Error('Flint: reactive cycle detected (computation reads its own value)');
  }
  node.running = true;
  const prevOwner = Owner;
  const prevListener = Listener;
  Owner = node;
  Listener = node;
  let nextValue: unknown;
  try {
    nextValue = node.fn(value);
  } catch (err) {
    // Mark stale so we'll recompute on next chance. Clean owned subtree to
    // avoid stranded children from a partial run.
    node.state = STALE;
    if (node.owned) {
      for (let i = 0; i < node.owned.length; i++) cleanNode(node.owned[i]!);
      node.owned = null;
    }
    node.updatedAt = time + 1;
    node.running = false;
    Owner = prevOwner;
    Listener = prevListener;
    handleError(err, node);  // ← lookup from the failing node itself
    return;
  } finally {
    node.running = false;
    Owner = prevOwner;
    Listener = prevListener;
  }
  if (!node.updatedAt || node.updatedAt <= time) {
    // For memos (have observers field), this is a write that propagates.
    // For pure effects / render effects without observers, just store
    // value for next-run threading.
    if ((node as Memo<unknown>).observers !== undefined && node.updatedAt) {
      writeSignal(node as Memo<unknown>, nextValue, true);
    } else {
      node.value = nextValue;
    }
    node.updatedAt = time;
  }
}

/** Recompute a node (always). Clears prior subscriptions, runs, restores
 *  state to CLEAN.  Memos' value side propagates via writeSignal in
 *  runComputation. */
function updateComputation(node: Computation): void {
  if (node.fn === null) return;
  cleanNode(node);
  runComputation(node, node.value, ExecCount);
}

/**
 * Schedule-aware run of `node`. If the node has dirty ancestors, walk up
 * collecting them and update from the top down — guarantees parents finish
 * before children in one wave (the topo invariant). PENDING nodes go
 * through lookUpstream first.
 */
function runTop(node: Computation): void {
  if (node.state === CLEAN) return;
  if (node.state === PENDING) {
    lookUpstream(node);
    return;
  }
  // STALE — gather ancestors that are also dirty.
  const ancestors: Computation[] = [node];
  let n: Owner | null = node;
  while ((n = (n as Computation).owner)) {
    const o = n as Computation;
    if (o.fn === undefined) break;  // pure Owner (root), not a Computation
    if (o.updatedAt && o.updatedAt >= ExecCount) break;
    if (o.state !== CLEAN) ancestors.push(o);
  }
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i]!;
    if (a.state === STALE) updateComputation(a);
    else if (a.state === PENDING) {
      const prev = pending;
      pending = null;
      runUpdates(() => lookUpstream(a, ancestors[0]), false);
      pending = prev;
    }
  }
}

// ─── Update batching (runUpdates / completeUpdates) ────────────────────────

/**
 * Wave entry point. Two modes:
 *
 *   - `init = true` ("scope boundary"): used by createRoot / runWithOwner.
 *     Sets ExecCount but DOES NOT allocate `pending` — signal writes
 *     inside `fn` will each create their own short wave via runUpdates(_,
 *     false), draining their observers synchronously before control
 *     returns. This is what makes `set(); expect(...)` work inside
 *     createRoot.
 *
 *   - `init = false` ("write wave"): used internally by writeSignal /
 *     batch. Allocates pending if not already; drains to fixed-point at
 *     the end.
 *
 * The shortcut `if (pending !== null) return fn()` covers nested write
 * waves: a signal write inside a write-driven re-run reuses the parent's
 * pending queue. Drain happens once at the outermost write wave.
 */
function runUpdates<T>(fn: () => T, init: boolean): T | undefined {
  if (pending !== null) {
    // Already inside a write wave — parent will drain.
    return fn();
  }
  if (init) {
    // Scope boundary: just bump ExecCount and run, let signal writes
    // self-organise.
    ExecCount++;
    try { return fn(); }
    catch (err) { handleError(err, Owner); return undefined; }
  }
  // Top-level write wave: own the queue, drain to fixed-point.
  pending = [];
  ExecCount++;
  let iters = 0;
  try {
    const res = fn();
    while (pending.length) {
      // Cycle break: if the drain loop spins through too many iterations,
      // assume a runaway cascade (effect writes signal that re-schedules
      // itself, or two effects mutually triggering). v1 used per-effect
      // rerunCount = 100 — we cap the wave globally at the same number
      // for clarity. Throwing forces the writer to investigate instead
      // of freezing the UI.
      if (++iters > MAX_WAVE_ITERS) {
        pending = null;
        throw new Error(
          'Flint: reactive cycle detected — drain wave exceeded ' +
          MAX_WAVE_ITERS + ' iterations',
        );
      }
      const queue = pending;
      pending = [];
      // Topo-sort: ancestors run before descendants in the same wave so
      // a parent's update visibly precedes a child observing the parent.
      // `depth` is captured at Computation creation from owner.depth + 1.
      queue.sort(byDepth);
      for (let i = 0; i < queue.length; i++) runTop(queue[i]!);
    }
    pending = null;
    return res;
  } catch (err) {
    pending = null;
    handleError(err, Owner);
    return undefined;
  }
}

const MAX_WAVE_ITERS = 100;

/** Stable depth-ascending compare. Same-depth siblings keep FIFO order
 *  (Array.prototype.sort has been stable in V8/Safari/Firefox since 2019). */
function byDepth(a: Computation, b: Computation): number {
  return a.depth - b.depth;
}

// ─── Cleanup cascade (cleanNode) ───────────────────────────────────────────

/** Cascading dispose. Detaches from all sources via swap-pop, then walks
 *  owned children depth-first, then runs cleanups in reverse order. */
export function cleanNode(node: Owner): void {
  // Detach from sources (swap-with-last + patch moved observer's slot).
  const sources = (node as Computation).sources;
  if (sources) {
    const slots = (node as Computation).sourceSlots!;
    while (sources.length) {
      const source = sources.pop()!;
      const slot = slots.pop()!;
      const obs = source.observers;
      const observerSlots = source.observerSlots;
      if (obs && obs.length) {
        const movedObs = obs.pop()!;
        const movedSlot = observerSlots!.pop()!;
        if (slot < obs.length) {
          obs[slot] = movedObs;
          observerSlots![slot] = movedSlot;
          // Patch the moved observer so its sourceSlots entry still
          // points at the right position.
          movedObs.sourceSlots![movedSlot] = slot;
        }
      }
    }
  }
  // Cascade to children (LIFO).
  if (node.owned) {
    for (let i = node.owned.length - 1; i >= 0; i--) cleanNode(node.owned[i]!);
    node.owned = null;
  }
  // Run cleanups (LIFO).
  if (node.cleanups) {
    for (let i = node.cleanups.length - 1; i >= 0; i--) {
      try { node.cleanups[i]!(); }
      catch (err) {
        // Don't throw from a cleanup loop — log and continue. Stranded
        // dispose'rs are worse than swallowed errors here.
        // eslint-disable-next-line no-console
        console.error('Flint: cleanup threw during cleanNode', err);
      }
    }
    node.cleanups = null;
  }
  // Reset state so a re-mounted node (rare) starts fresh.
  if ((node as Computation).fn !== undefined) {
    (node as Computation).state = CLEAN;
  }
}

// ─── Public primitives ─────────────────────────────────────────────────────

export type Accessor<T> = () => T;
export type Setter<T> = (next: T | ((prev: T) => T)) => T;

/** Solid-style tuple signal. */
export function createSignal<T>(
  initial: T,
  options?: { equals?: false | ((a: T, b: T) => boolean) },
): [Accessor<T>, Setter<T>] {
  const state: SignalState<T> = {
    value: initial,
    observers: null,
    observerSlots: null,
    equals: options === undefined || options.equals === undefined
      ? null
      : options.equals === false ? () => false : options.equals,
  };
  const get: Accessor<T> = () => readSignal(state);
  const set: Setter<T> = (next) => {
    const v = (typeof next === 'function')
      ? (next as (p: T) => T)(state.value)
      : next;
    return writeSignal(state, v);
  };
  return [get, set];
}

/** Solid-style memo. Returns Accessor<T> (function), not a Signal-shape object.
 *  The Flint facade `derived()` will wrap this to return a Signal-shape. */
export function createMemo<T>(
  fn: (prev: T | undefined) => T,
  initial?: T,
  options?: { equals?: false | ((a: T, b: T) => boolean) },
): Accessor<T> {
  const c = createComputation(
    fn as (cur: unknown) => unknown,
    initial,
    true,
    STALE,
    false,
  ) as Memo<T>;
  c.observers = null;
  c.observerSlots = null;
  c.equals = options === undefined || options.equals === undefined
    ? null
    : options.equals === false ? () => false : options.equals;
  updateComputation(c);
  return () => readSignal(c);
}

/**
 * Sync render-effect. Runs body synchronously on creation; on re-runs
 * (triggered by signal writes) goes through `pending` and drains as part
 * of the current wave. Returns the underlying Computation so the facade
 * can hand out a disposer that cleanNodes it.
 */
export function createRenderEffect(
  fn: (prev: unknown) => unknown,
  initial?: unknown,
): Computation {
  const c = createComputation(fn, initial, true, STALE, true);
  updateComputation(c);
  return c;
}

/**
 * User effect — sync on creation, async on re-run (pure=false routes
 * re-runs through `asyncEffects` → microtask). Matches v1 contract
 * (`expect(runs).toBe(2)` after `await Promise.resolve()` between two
 * writes). Returns the underlying Computation for facade disposer.
 */
export function createEffect(
  fn: (prev: unknown) => unknown,
  initial?: unknown,
): Computation {
  const c = createComputation(fn, initial, false, STALE, false);
  updateComputation(c);
  return c;
}

/** Run `fn` without subscribing reads to the active Listener. Owner is
 *  preserved so cleanups still attach to the right scope. */
export function untrack<T>(fn: () => T): T {
  if (Listener === null) return fn();
  const prev = Listener;
  Listener = null;
  try { return fn(); } finally { Listener = prev; }
}

/** Group signal writes — observers fire once after the outermost batch. */
export function batch<T>(fn: () => T): T {
  return runUpdates(fn, false) as T;
}

/**
 * Detached scope. Creates a new Owner with no parent — child Computations
 * outlive any enclosing Owner. The returned `dispose` runs cleanNode on
 * the root, cascading through everything created inside.
 *
 * Used by mapArrayKeyed (per-row root), render() (top-level mount),
 * Suspense fallback, and any user code wanting explicit lifetime.
 */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const root: Owner = {
    owned: null,
    cleanups: null,
    owner: null,        // detached
    context: Owner ? Owner.context : null,  // inherit context though
    depth: Owner ? Owner.depth + 1 : 0,
  };
  const prevOwner = Owner;
  const prevListener = Listener;
  Owner = root;
  Listener = null;
  try {
    return runUpdates(() => fn(() => cleanNode(root)), true) as T;
  } finally {
    Owner = prevOwner;
    Listener = prevListener;
  }
}

/** Register a function to run when the current Owner disposes. */
export function onCleanup(fn: () => void): void {
  if (Owner === null) return;
  if (Owner.cleanups === null) Owner.cleanups = [fn];
  else Owner.cleanups.push(fn);
}

/**
 * Error boundary primitive. Stacks `handler` onto current Owner.context's
 * error-handler list. Computations created inside (during the `fn` call)
 * inherit the handler chain via owner.context.
 *
 * If `fn` throws sync, handler is called and undefined returned. If a
 * scheduled effect throws asynchronously, handleError walks the owner
 * chain to find this handler.
 */
export function catchError<T>(fn: () => T, handler: (err: unknown) => void): T | undefined {
  // Two responsibilities:
  //   1. SYNC throw inside fn — handled by the try/catch below, regardless
  //      of whether Owner exists. Works at module top-level too.
  //   2. ASYNC throw from a later re-run of a child computation — handled
  //      by stacking the handler in Owner.context, so handleError can find
  //      it via the failing node's owner chain after we unwind. Requires
  //      Owner to be non-null at catchError-call time.
  let prevContext: Record<symbol, unknown> | null = null;
  const hadOwner = Owner !== null;
  if (hadOwner) {
    prevContext = Owner!.context;
    const list = (prevContext && (prevContext[ERROR_HANDLERS] as Array<typeof handler>)) || [];
    Owner!.context = {
      ...prevContext,
      [ERROR_HANDLERS]: [handler, ...list],
    };
  }
  try {
    return fn();
  } catch (err) {
    handler(err);
    return undefined;
  } finally {
    if (hadOwner) Owner!.context = prevContext;
  }
}

// ─── createSelector — O(2) for "1-of-N selected" patterns ──────────────────
/**
 * Builds an `isActive(key)` predicate accessor that's reactive — but the
 * reactivity is *targeted*: only the two trackers reading the predicate
 * for {previousKey, newKey} re-run when the source changes. Other
 * subscribers stay quiet.
 *
 * Trade-off vs reading `source() === key` directly inside 1000 effects:
 * the latter wakes all 1000 on every selection change. createSelector
 * wakes 2.
 */
export function createSelector<T, K = T>(
  source: Accessor<T>,
  fn: (key: K, value: T) => boolean = ((a, b) => (a as unknown) === (b as unknown)),
): (key: K) => boolean {
  const subs = new Map<K, Set<Computation>>();
  const node = createComputation(
    (prev) => {
      const v = source();
      const p = prev as T | undefined;
      // For every key with active subscribers, decide whether membership
      // changed; if yes, mark those subscribers.
      for (const [key, set] of subs) {
        const wasIn = p === undefined ? false : fn(key, p);
        const nowIn = fn(key, v);
        if (wasIn !== nowIn) {
          for (const c of set) {
            if (c.state === CLEAN) {
              c.state = STALE;
              if (c.pure) pending!.push(c);
              else scheduleAsync(c);
            }
          }
        }
      }
      return v;
    },
    undefined,
    true,
    STALE,
    false,
  );
  updateComputation(node);
  return (key: K): boolean => {
    const listener = Listener;
    if (listener !== null) {
      let set = subs.get(key);
      if (set === undefined) {
        set = new Set();
        subs.set(key, set);
      }
      set.add(listener);
      // Auto-cleanup when this tracker dies: register an onCleanup on
      // the listener's Owner that removes us from the set.
      const prevOwner = Owner;
      Owner = listener;
      try {
        onCleanup(() => {
          set!.delete(listener);
          if (set!.size === 0) subs.delete(key);
        });
      } finally {
        Owner = prevOwner;
      }
    }
    return fn(key, node.value as T);
  };
}

// ─── DI context (consumed by injector.ts) ──────────────────────────────────
/** Symbol-keyed slot on Owner.context where the DI providers map lives.
 *  Injector class in injector.ts uses this to attach/lookup providers via
 *  the Owner-tree. */
export const DI_PROVIDERS: unique symbol = Symbol('flint.di.providers');
export const DI_CACHE: unique symbol = Symbol('flint.di.cache');

/** Public type alias for downstream code that wants to type an Owner-context
 *  consumer without exposing internal symbols. */
export type OwnerContext = Owner['context'];

// ─── Flint-API facade (adapter layer over the v2 internals) ────────────────
//
// Re-implements the existing public surface — `signal()` returning a
// Signal-shape object with `.value`, `effect()` returning a disposer,
// `derived()` returning a Signal, etc. — on top of the internal primitives
// above. This is what Phase 7 will inline into `signal.ts` to replace the
// existing implementation.
//
// Design constraints:
//   - Preserve our public API exactly. No breaking changes for users.
//   - `SignalImpl` class stays for `@flint/element`'s InputSignalImpl
//     (subclassing the protected `value` setter to enforce read-only).
//   - `effect()` returns a disposer. Implemented by snapping out the
//     newly created Computation from `Owner.owned` and offering a manual
//     cleanNode handle. The computation STAYS owned by parent unless the
//     disposer is called — same lifetime semantics as v1.

/**
 * Internal helper: low-level access to create a bare SignalState. Used by
 * the `SignalImpl` class so it can manage its own state without going
 * through `createSignal`'s tuple shape (which allocates two closures we
 * don't need on the class path).
 */
function makeSignalState<T>(
  initial: T,
  options: SignalOptions<T> | undefined,
): SignalState<T> {
  const equals = options === undefined || options.equals === undefined
    ? null
    : options.equals;
  return {
    value: initial,
    observers: null,
    observerSlots: null,
    equals,
  };
}

/**
 * Class-based Signal. `@flint/element` extends this for `input()` fields —
 * it overrides the `value` setter to throw, then writes via a trusted
 * `__setFromAttr` path which calls `super.value = v`. We keep the same
 * protected shape so the subclass works unchanged.
 */
export class SignalImpl<T> implements Signal<T> {
  readonly [SIGNAL] = true as const;
  /** Internal SignalState — protected so InputSignalImpl can reach it
   *  if it needs to bypass the setter (it doesn't currently, but the
   *  contract is preserved). */
  protected state: SignalState<T>;
  /** Lazy subscriber list — only populated when `.subscribe(cb)` is called
   *  at least once. Most signals never have plain subscribers (effects use
   *  the observer graph instead), so this stays null. */
  protected subs: Set<(v: T) => void> | null = null;

  constructor(initial: T, options?: SignalOptions<T>) {
    this.state = makeSignalState(initial, options);
  }

  get value(): T {
    return readSignal(this.state);
  }

  set value(next: T) {
    const prev = this.state.value;
    writeSignal(this.state, next);
    // Fire subs only if writeSignal actually changed the value.
    if (this.subs !== null && !Object.is(prev, this.state.value)) {
      const copy = [...this.subs];
      for (let i = 0; i < copy.length; i++) copy[i]!(this.state.value);
    }
  }

  /** Read without subscribing. Cheaper than `value` inside an effect when
   *  you genuinely don't want to track. */
  peek(): T {
    return this.state.value;
  }

  /** Plain-callback subscription. Distinct from the observer graph: subs
   *  fire on every change (including ones the equals would block — wait,
   *  no, we fire only after writeSignal accepted). */
  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void {
    if (this.subs === null) this.subs = new Set();
    this.subs.add(cb);
    if (options?.immediate) cb(this.state.value);
    return () => {
      if (this.subs !== null) {
        this.subs.delete(cb);
        if (this.subs.size === 0) this.subs = null;
      }
    };
  }
}

/** Factory matching v1's public `signal(initial, options?)`. Returns a
 *  Signal-shape object suitable for `.value` access and `subscribe`. */
export function signal<T>(initial: T, options?: SignalOptions<T>): Signal<T> {
  return new SignalImpl(initial, options);
}

/** `derived(fn)` — v1's lazy memo factory. Returns a Signal-shape object
 *  whose `value` is computed lazily and recomputed when dependencies
 *  change. Writing throws (read-only). */
export function derived<T>(fn: () => T, options?: SignalOptions<T>): Signal<T> {
  // Create a Memo Computation directly so we have access to its
  // SignalState side for `.peek()` and subscribe-via-effect. State stays
  // STALE so the first read through `readSignal` triggers `updateComputation`
  // — preserves the v1 lazy contract (`derived(fn)` doesn't run fn until
  // someone reads `.value`).
  const c = createComputation(
    fn as unknown as (cur: unknown) => unknown,
    undefined,
    true,
    STALE,
    false,
  ) as Memo<T>;
  c.observers = null;
  c.observerSlots = null;
  c.equals = options === undefined || options.equals === undefined
    ? null
    : options.equals;

  // Return a Signal-shape object that delegates reads through readSignal
  // (which subscribes the active Listener) and exposes peek/subscribe.
  // No `value` setter — writes throw.
  let subs: Set<(v: T) => void> | null = null;
  return {
    [SIGNAL]: true as const,
    get value(): T { return readSignal(c); },
    set value(_: T) {
      throw new TypeError('Flint: cannot write to a derived signal');
    },
    peek(): T {
      // Force lazy compute on first peek; subsequent peeks return the
      // cached value. `untrack` so peek doesn't accidentally subscribe
      // a surrounding Listener.
      return untrack(() => readSignal(c));
    },
    subscribe(cb: (v: T) => void, opts?: SubscribeOptions): () => void {
      // Re-use the SignalImpl-style sub list, since DerivedImpl in v1 had
      // a parallel subs Set. We notify subs from inside an effect that
      // tracks `c` — that effect's dispose is the unsubscribe.
      if (subs === null) {
        subs = new Set();
        // One owned effect watches c and broadcasts to all subs. Lives
        // for the lifetime of the derived (or until last subscriber
        // unsubscribes — we tear it down then).
        startDerivedSubLoop(c, subs);
      }
      subs.add(cb);
      if (opts?.immediate) cb(c.value);
      return () => {
        if (subs !== null) {
          subs.delete(cb);
          if (subs.size === 0) subs = null;
        }
      };
    },
  } as unknown as Signal<T>;
}

/** Bootstraps a long-lived watcher effect that mirrors `c.value` into all
 *  registered subs. Created in a detached root so unsubscribe doesn't
 *  leak it to a transient owner. */
function startDerivedSubLoop<T>(
  c: Memo<T>,
  subs: Set<(v: T) => void>,
): void {
  createRoot(() => {
    let first = true;
    createRenderEffect(() => {
      const v = readSignal(c);
      if (first) { first = false; return; }  // skip initial; subscribers expect "on change"
      for (const cb of [...subs]) cb(v);
    });
  });
}

/** Options for `effect()` / `renderEffect()`. */
export interface EffectOptions {
  /** When false, the returned disposer is the ONLY way to stop the
   *  effect — it's not auto-disposed when the parent scope unmounts.
   *  Default: true (auto-dispose with parent). */
  owned?: boolean;
}

/**
 * Run `fn` reactively. Synchronous initial run; re-runs on dependency
 * change inside the current update wave (Flint v1 contract).
 *
 * Returns a disposer that detaches THIS effect and runs its cleanups.
 * If a parent scope owns the effect, parent disposal also disposes us
 * automatically — calling the returned disposer simply cuts it loose
 * early.
 */
export function effect(fn: () => unknown, options?: EffectOptions): () => void {
  return makeEffect(fn, false, options);
}

/**
 * Render-effect — same scheduling as `effect()` in v2 (the queue is now
 * unified; see `pending` design note above). Distinct API exported for
 * compiler-emitted DOM bindings + symmetry with v1.
 */
export function renderEffect(fn: () => unknown, options?: EffectOptions): () => void {
  return makeEffect(fn, true, options);
}

function makeEffect(
  fn: () => unknown,
  sync: boolean,
  options: EffectOptions | undefined,
): () => void {
  // v1 contract: effect body may return a cleanup function that runs
  // before the next re-run and on final dispose. We achieve this by
  // wrapping fn so its return value is registered as onCleanup against
  // the running Computation's own Owner scope — cleanNode runs cleanups
  // when the computation is invalidated (next run starts with
  // updateComputation → cleanNode) or finally disposed.
  const wrapped = (_prev: unknown): unknown => {
    const ret = fn();
    if (typeof ret === 'function') {
      onCleanup(ret as () => void);
    }
    return undefined;
  };

  const node = sync ? createRenderEffect(wrapped) : createEffect(wrapped);
  const owner = node.owner;

  // `owned: false` opt-out: detach from parent immediately so manual
  // dispose is the ONLY lifetime control. Parent dispose won't touch us.
  if (options?.owned === false && owner) {
    detachFromOwned(owner, node);
  }

  return () => {
    // Hard kill: drop from any pending async queue, run cleanups, detach
    // from parent. Nulling fn ensures any straggler scheduling (e.g.,
    // a write that races with dispose) becomes a no-op in runComputation.
    asyncEffects.delete(node);
    cleanNode(node);
    node.fn = null;
    if (owner) detachFromOwned(owner, node);
  };
}

/** Remove `node` from `owner.owned`. Swap-with-last + pop. No-op if absent. */
function detachFromOwned(owner: Owner, node: Computation): void {
  const owned = owner.owned;
  if (!owned) return;
  const idx = owned.indexOf(node);
  if (idx < 0) return;
  const last = owned.length - 1;
  if (idx !== last) owned[idx] = owned[last]!;
  owned.pop();
}

/**
 * Drain BOTH queues synchronously: the sync `pending` (handled by
 * runUpdates) and the microtask-deferred `asyncEffects`. Lets tests
 * (and the rare user that wants determinism) assert post-write DOM /
 * effect state without awaiting a microtask.
 */
export function flushSync<T>(fn: () => T): T {
  const result = runUpdates(fn, false) as T;
  if (asyncFlushScheduled || asyncEffects.size > 0) {
    flushAsyncEffects();
  }
  return result;
}

