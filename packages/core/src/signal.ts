import { SIGNAL, type Signal, type SignalOptions, type SubscribeOptions, type TypeHint } from './types.js';
import { getCurrentInjector, setCurrentInjector } from './injector.js';

export interface Tracker {
  deps: Set<SignalImpl<unknown>>;
  rerun(): void;
}

let activeTracker: Tracker | null = null;

export function runInTracker<T>(tracker: Tracker, fn: () => T): T {
  for (const dep of tracker.deps) dep['trackers'].delete(tracker);
  tracker.deps.clear();
  const prev = activeTracker;
  activeTracker = tracker;
  try { return fn(); } finally { activeTracker = prev; }
}

export class SignalImpl<T> implements Signal<T> {
  readonly [SIGNAL] = true as const;
  protected current: T;
  protected readonly equals: (a: T, b: T) => boolean;
  protected subs = new Set<(v: T) => void>();
  protected trackers = new Set<Tracker>();

  constructor(initial: T, options: SignalOptions<T> = {}) {
    this.current = initial;
    this.equals = options.equals ?? Object.is;
    if (options.type) (this as unknown as { _typeHint: TypeHint })._typeHint = options.type;
  }

  get value(): T {
    if (activeTracker) {
      this.trackers.add(activeTracker);
      activeTracker.deps.add(this as unknown as SignalImpl<unknown>);
    }
    return this.current;
  }

  set value(next: T) {
    if (this.equals(this.current, next)) return;
    this.current = next;
    for (const cb of [...this.subs]) cb(next);
    for (const tracker of [...this.trackers]) tracker.rerun();
  }

  peek(): T { return this.current; }

  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void {
    this.subs.add(cb);
    if (options?.immediate) cb(this.current);
    return () => { this.subs.delete(cb); };
  }
}

/** Create a reactive cell with .value (read/write) and .peek() (read without tracking). */
export function signal<T>(initial: T, options?: SignalOptions<T>): Signal<T> {
  return new SignalImpl(initial, options);
}

export class DerivedImpl<T> implements Signal<T>, Tracker {
  readonly [SIGNAL] = true as const;
  deps = new Set<SignalImpl<unknown>>();
  protected subs = new Set<(v: T) => void>();
  protected trackers = new Set<Tracker>();
  protected cached!: T;
  protected dirty = true;
  protected hasComputed = false;
  protected readonly equals: ((a: T, b: T) => boolean) | null;
  private running = false;

  constructor(protected fn: () => T, options: SignalOptions<T> = {}) {
    this.equals = options.equals ?? null;
  }

  private recompute(): void {
    if (this.running) {
      throw new Error('Flint: derived cycle detected (self-reference)');
    }
    this.running = true;
    try {
      runInTracker(this, () => { this.cached = this.fn(); });
      this.hasComputed = true;
      this.dirty = false;
    } finally { this.running = false; }
  }

  get value(): T {
    if (activeTracker) {
      this.trackers.add(activeTracker);
      activeTracker.deps.add(this as unknown as SignalImpl<unknown>);
    }
    if (this.dirty) this.recompute();
    return this.cached;
  }

  set value(_: T) { throw new TypeError('Cannot write to a derived signal'); }

  peek(): T {
    if (this.dirty) this.recompute();
    return this.cached;
  }

  subscribe(cb: (v: T) => void, options?: SubscribeOptions): () => void {
    // Force first computation so this derived registers as a tracker of its
    // sources — without this, source updates bypass `subs` if the derived
    // has never been observed (subs would never fire).
    if (this.dirty) this.recompute();
    this.subs.add(cb);
    if (options?.immediate) cb(this.cached);
    return () => { this.subs.delete(cb); };
  }

  rerun(): void {
    if (this.dirty) return;

    if (this.equals && this.hasComputed) {
      // Eager-recompute path: compute the new value now, compare against
      // the cached one via the user's `equals`. If equal, swallow the
      // change — subscribers and downstream trackers stay quiet. This is
      // the whole point of passing `equals`: skip propagation on
      // "different reference, same shape" updates.
      const prev = this.cached;
      this.recompute();
      if (this.equals(prev, this.cached)) return;
      // dirty was set false by recompute() — propagate from here.
    } else {
      this.dirty = true;
    }

    for (const cb of [...this.subs]) cb(this.peek());
    for (const tracker of [...this.trackers]) tracker.rerun();
  }
}

/** Create a lazy memoised computed signal that re-evaluates when its dependencies change.
 *
 *  Optional `equals` skips downstream notifications when a recompute produces
 *  a value that's equal-by-your-rule to the previous cache. Useful when the
 *  underlying derivation often produces a new reference (e.g. `.filter()`,
 *  `.map()`) but the result is structurally the same — subscribers (effects,
 *  parts, other derived) stay quiet. */
export function derived<T>(fn: () => T, options?: SignalOptions<T>): Signal<T> {
  return new DerivedImpl(fn, options);
}

const MAX_RERUNS = 100;
/** Queue of effects waiting for the next async flush (microtask). */
const pending = new Set<EffectImpl>();
/** Queue of render effects waiting for sync flush. Filled when a signal
 *  changes inside a `batch(fn)` (or another renderEffect's body); drained
 *  the moment the batch unwinds — sync, before control returns to the
 *  caller. Outside any batch, renderEffects flush IMMEDIATELY per write. */
const pendingRender = new Set<EffectImpl>();
let scheduled = false;
/** When >0 we're inside one or more nested batches; renderEffects defer
 *  to `pendingRender` instead of flushing per write. Outermost batch end
 *  drains the queue once. */
let batchDepth = 0;
/** Every effect with a non-zero `rerunCount`. We only reset the counters
 *  when the cascade truly settles (`pending` empty after a flush wave),
 *  so cross-effect mutual cycles can never let their counters drop to 0
 *  mid-cascade. */
const liveCounters = new Set<EffectImpl>();

function schedule(eff: EffectImpl): void {
  if (eff.disposed) return;
  // RenderEffects target a SEPARATE queue and flush sync (or at the end
  // of the current batch). Plain effects go through the microtask path.
  if (eff.sync) {
    pendingRender.add(eff);
    if (batchDepth === 0) flushRenderEffects();
    return;
  }
  pending.add(eff);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flushEffects);
  }
}

/** Drain pendingRender synchronously — used at write-time (no batch) or
 *  at end-of-batch. Same topo-sort + cascade-loop as flushEffects but
 *  immediate. Errors throw out — caller code decides. */
function flushRenderEffects(): void {
  while (pendingRender.size > 0) {
    const batch = [...pendingRender].sort((a, b) => a.depth - b.depth);
    pendingRender.clear();
    for (const eff of batch) {
      if (eff.disposed) continue;
      eff.runNow();  // sync — let exceptions propagate to the writer
    }
  }
  // Reset accumulated rerun counters at end of a settled sync wave. Without
  // this, rerunCount climbs across independent writes (each write adds 1
  // per touched renderEffect) — after MAX_RERUNS=100 cumulative writes, a
  // legitimate run trips the cycle detector even though no real cycle
  // exists. `flushEffects` already does this for the async queue; sync
  // renderEffects need the same hygiene. Surfaced by krausest 10-iter
  // selectRow (a long-lived `<For>` renderEffect re-runs ~12 times per op
  // × 6 ops × N iters and trips before the harness reaches selectRow).
  for (const eff of liveCounters) eff.rerunCount = 0;
  liveCounters.clear();
}

function flushEffects(): void {
  scheduled = false;
  // Topological flush — parent effects run before child effects within the
  // SAME wave. This eliminates "child runs before parent commits" classes
  // of glitches: when a signal triggers both a parent component's effect
  // (re-render) and a child component's effect (e.g. style update),
  // running parent first lets it cleanly tear down or replace the child;
  // child's queued run becomes a no-op if disposed by the parent's pass.
  //
  // Sort by Injector depth (root=0, deeper subtree=higher). Effects
  // captured their owning Injector's depth at construction, so the sort
  // is a cheap `a.depth - b.depth`. Ties (same depth = sibling effects)
  // preserve FIFO via stable sort behaviour of Array.prototype.sort in
  // V8 / Safari / Firefox since 2019.
  //
  // Cascading writes (an effect writes a signal that triggers other
  // effects in the same wave) drop into `pending` mid-flush. We process
  // them in a fresh sorted pass after the current batch, repeating until
  // the wave settles. MAX_RERUNS in EffectImpl guards against runaway
  // cycles.
  while (pending.size > 0) {
    const batch = [...pending].sort((a, b) => a.depth - b.depth);
    pending.clear();
    for (const eff of batch) {
      if (eff.disposed) continue;
      try {
        eff.runNow();
      } catch (err) {
        // Errors thrown in a microtask have no synchronous caller —
        // letting them propagate becomes an uncaught exception that can
        // crash the page. Log and keep going; the failing effect's run
        // aborted before writing anything, so the cascade naturally
        // stops.
        console.error('[Flint] effect threw during scheduled run:', err);
      }
    }
  }
  // Cascade fully settled — reset every accumulated rerun counter.
  // Otherwise counters keep climbing across waves so mutual cycles like
  // A→B→A eventually trip MAX_RERUNS — neither A nor B ever runs "alone
  // in its wave" so per-effect "did I re-schedule myself" checks can't
  // catch them.
  for (const eff of liveCounters) eff.rerunCount = 0;
  liveCounters.clear();
}

/** The effect body can optionally return a cleanup function. It runs:
 *   - right before the next re-run (so e.g. event listeners get removed
 *     before they would be re-installed by the next pass)
 *   - on dispose
 *   - never if the effect body throws (deps are torn down via dispose
 *     instead)
 *
 *  Returning anything else (including a non-function, accidental Promise,
 *  etc.) is silently ignored. */
export type EffectFn = () => void | (() => void);

/** Stack of error handlers — pushed by `catchError`, looked up by effects on
 *  throw. We capture the current top at effect-creation time so an effect
 *  born inside a `catchError(...)` keeps its handler even after the call
 *  unwinds. */
let activeErrorHandler: ((err: unknown) => void) | null = null;

export class EffectImpl implements Tracker {
  deps = new Set<SignalImpl<unknown>>();
  disposed = false;
  private running = false;
  /** Cleanup returned from the last successful run, or undefined if the
   *  body didn't return anything. Cleared and invoked on the next run / on
   *  dispose. */
  private currentCleanup: (() => void) | undefined;
  /** Re-run counter. Incremented on every `runNow()`; reset in `flushEffects`
   *  for effects that didn't re-schedule themselves. Cross-effect mutual
   *  cycles never let an individual counter reset, so they trip MAX_RERUNS. */
  rerunCount = 0;
  /** Captured at construction — the `catchError` handler in scope when this
   *  effect was created. If the body throws (sync or async), we route to
   *  this handler instead of letting the error escape. */
  private readonly errorHandler: ((err: unknown) => void) | null;
  /**
   * Captured at construction from the current Injector. Topological
   * scheduler sorts the pending queue by depth so a parent effect (lower
   * depth) flushes before its descendants (higher depth) within the same
   * wave. See `flushEffects` for the rationale.
   */
  readonly depth: number;
  /**
   * `true` for renderEffect-flavoured nodes — they bypass the microtask
   * queue and flush synchronously at write time (or at the end of the
   * surrounding `batch(...)`). Used by compiler-emitted DOM bindings so
   * the DOM is in-sync with signals before control returns to the caller.
   */
  readonly sync: boolean;
  constructor(protected fn: EffectFn, sync = false) {
    this.errorHandler = activeErrorHandler;
    this.sync = sync;
    // getCurrentInjector returns root (depth 0) when no scope is active,
    // so effects created at module top-level naturally land at the front.
    const owner = getCurrentInjector();
    this.depth = owner ? owner.depth : 0;
    // Self-clean if the initial run throws — otherwise this effect's
    // partial registrations stay in source signals' tracker Sets forever,
    // and every future change to those signals re-throws.
    try { this.runNow(); }
    catch (e) {
      this.dispose();
      // Route to captured error handler if one is in scope. Otherwise
      // bubble up — caller (e.g. component connectedCallback) decides.
      if (this.errorHandler) this.errorHandler(e);
      else throw e;
    }
  }
  rerun(): void {
    if (this.running) {
      throw new Error('Flint: effect cycle detected (synchronous re-entry)');
    }
    schedule(this);
  }
  runNow(): void {
    if (this.disposed) return;
    if (this.running) {
      throw new Error('Flint: effect cycle detected (synchronous re-entry)');
    }
    // Run the cleanup from the previous successful run before installing
    // new resources. Errors in cleanup are logged, never propagated —
    // letting them bubble would mask the actual reactive logic.
    this.runCleanup();
    this.rerunCount++;
    liveCounters.add(this);
    if (this.rerunCount > MAX_RERUNS) {
      this.rerunCount = 0;
      liveCounters.delete(this);
      throw new Error('Flint: effect cycle detected (re-run limit exceeded)');
    }
    this.running = true;
    try {
      const result = runInTracker(this, this.fn);
      if (typeof result === 'function') {
        this.currentCleanup = result as () => void;
      }
    } catch (err) {
      // Route to ErrorBoundary handler if one was captured at construction.
      // The handler typically flips a signal that re-renders an alternative
      // subtree (fallback). If no handler, re-throw so the next runner up
      // (effect-flush, mount-time) decides.
      if (this.errorHandler) this.errorHandler(err);
      else throw err;
    } finally { this.running = false; }
  }
  private runCleanup(): void {
    const cleanup = this.currentCleanup;
    if (!cleanup) return;
    this.currentCleanup = undefined;
    try { cleanup(); }
    catch (err) {
      console.error('[Flint] effect cleanup threw:', err);
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.runCleanup();
    for (const dep of this.deps) dep['trackers'].delete(this);
    this.deps.clear();
    pending.delete(this);
    liveCounters.delete(this);
  }
}

export interface EffectOptions {
  /** When true (default), the disposer is auto-registered with the current
   *  non-root injector so the effect dies with its owning component. Pass
   *  `false` for effects whose lifetime is managed elsewhere (e.g. internal
   *  template parts that already dispose via their cleanup chain). */
  owned?: boolean;
}

/** Run fn now and re-run when any signal it reads changes. Returns a disposer.
 *  Effects batch via microtask.
 *
 *  The injector active at the time of the `effect()` call is captured and
 *  restored as `currentInjector` on every re-run, so `inject()` calls inside
 *  the effect body resolve through that same injector even when the effect
 *  fires asynchronously (long after the original render frame). */
export function effect(fn: EffectFn, options?: EffectOptions): () => void {
  return createEffect(fn, options, false);
}

/**
 * Like `effect()` but runs SYNCHRONOUSLY on every signal change. Used by
 * the compiler for DOM bindings (className/setAttr/setProp/insert) so the
 * DOM mirrors signals before the writer regains control — tests can
 * `expect(el.textContent).toBe('new')` directly after `sig.value = ...`
 * without awaiting a microtask.
 *
 * Inside `batch(fn)`, writes accumulate; the queue drains once when the
 * outermost batch unwinds. Outside `batch`, each signal write triggers
 * an immediate sync flush of the renderEffect tree.
 *
 * Trade-off vs `effect()`:
 *   - renderEffect: sync, immediate DOM consistency, multiple writes
 *     without `batch` cause multiple flushes (use `batch` to amortise).
 *   - effect: async, microtask-batched, side-effect work (subscriptions,
 *     measurements) that doesn't need to land before next paint.
 */
export function renderEffect(fn: EffectFn, options?: EffectOptions): () => void {
  return createEffect(fn, options, true);
}

function createEffect(
  fn: EffectFn,
  options: EffectOptions | undefined,
  sync: boolean,
): () => void {
  const owner = getCurrentInjector();
  const wrapped: EffectFn = owner !== null
    ? () => {
        const prev = setCurrentInjector(owner);
        try { return fn(); } finally { setCurrentInjector(prev); }
      }
    : fn;
  const eff = new EffectImpl(wrapped, sync);
  const dispose = () => eff.dispose();
  if (options?.owned !== false) owner?.registerCleanup(dispose);
  return dispose;
}

/**
 * Group a sequence of signal writes so renderEffects fire ONCE at the
 * end of `fn` instead of once per write. Identical to Solid's `batch`.
 *
 * ```ts
 * batch(() => {
 *   firstName.value = 'Jane';
 *   lastName.value = 'Doe';
 *   // both writes happened; renderEffects haven't re-run yet
 * });
 * // now they have — single DOM update reflects both changes
 * ```
 *
 * Nestable: only the OUTERMOST batch triggers the flush. Inner batches
 * are no-ops at the queue level.
 */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) flushRenderEffects();
  }
}

/**
 * Drain BOTH effect queues synchronously after `fn` runs. Useful in tests
 * that want assertions on DOM state without awaiting a microtask; less
 * useful in production code (effects already flush within the same
 * frame).
 *
 * - RenderEffect queue: drained at end of `fn` via batch unwind.
 * - Effect (async) queue: drained explicitly after that — same
 *   topo-sorted cascade loop as `flushEffects`.
 */
export function flushSync<T>(fn: () => T): T {
  const out = batch(fn);
  // Drain the async queue right now instead of waiting for the
  // queueMicrotask that's already scheduled — same logic, just
  // immediate. Re-using `flushEffects` here means it'll set
  // `scheduled = false` and `liveCounters` cleanup runs once.
  flushEffects();
  return out;
}

/**
 * Run `fn` without registering its signal reads on the active reactive tracker.
 * Reads inside `untrack` do not create subscriptions; ideal for reading state
 * inside an effect/derived without re-running on its change.
 *
 * @example
 * ```ts
 * effect(() => {
 *   const live = mode.value === 'live';
 *   const dbg = untrack(() => debugValue.value); // not tracked
 *   if (live) sendTelemetry(dbg);
 * });
 * ```
 */
export function untrack<T>(fn: () => T): T {
  const prev = activeTracker;
  activeTracker = null;
  try { return fn(); } finally { activeTracker = prev; }
}

/**
 * Run `fn` with `handler` installed as the error handler. If `fn` itself
 * throws synchronously, `handler` is called and the error is swallowed
 * (returns `undefined`). If `fn` schedules effects that later throw, those
 * effects route their errors to this same handler — they captured it at
 * construction time.
 *
 * Used by `<ErrorBoundary>` to convert thrown errors into a reactive
 * "show fallback" signal. Lower-level than ErrorBoundary itself —
 * available to user code that wants custom error-handling scopes.
 *
 * ```ts
 * const err = signal<unknown>(null);
 * catchError(
 *   () => mountRiskySubtree(),
 *   (e) => { err.value = e; },
 * );
 * ```
 */
export function catchError<T>(fn: () => T, handler: (err: unknown) => void): T | undefined {
  const prev = activeErrorHandler;
  activeErrorHandler = handler;
  try {
    return fn();
  } catch (err) {
    handler(err);
    return undefined;
  } finally {
    activeErrorHandler = prev;
  }
}
