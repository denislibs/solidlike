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
  private running = false;        // NEW

  constructor(protected fn: () => T) {}

  private recompute(): void {
    if (this.running) {
      throw new Error('Flint: derived cycle detected (self-reference)');
    }
    this.running = true;
    try { runInTracker(this, () => { this.cached = this.fn(); }); this.dirty = false; }
    finally { this.running = false; }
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
    this.dirty = true;
    for (const cb of [...this.subs]) cb(this.peek());
    for (const tracker of [...this.trackers]) tracker.rerun();
  }
}

/** Create a lazy memoised computed signal that re-evaluates when its dependencies change. */
export function derived<T>(fn: () => T): Signal<T> {
  return new DerivedImpl(fn);
}

const MAX_RERUNS = 100;
const pending = new Set<EffectImpl>();
let scheduled = false;

function schedule(eff: EffectImpl): void {
  if (eff.disposed) return;
  pending.add(eff);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flushEffects);
  }
}

function flushEffects(): void {
  scheduled = false;
  const batch = [...pending];
  pending.clear();
  for (const eff of batch) {
    if (!eff.disposed) eff.runNow();
  }
}

export class EffectImpl implements Tracker {
  deps = new Set<SignalImpl<unknown>>();
  disposed = false;
  private running = false;
  private rerunCount = 0;
  constructor(protected fn: () => void) {
    this.runNow();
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
    this.rerunCount++;
    if (this.rerunCount > MAX_RERUNS) {
      this.rerunCount = 0;
      throw new Error('Flint: effect cycle detected (re-run limit exceeded)');
    }
    this.running = true;
    try { runInTracker(this, this.fn); }
    finally { this.running = false; }
    // Reset on settled tick — if no further reruns happen, this clears the counter.
    queueMicrotask(() => { if (!this.disposed) this.rerunCount = 0; });
  }
  dispose(): void {
    this.disposed = true;
    for (const dep of this.deps) dep['trackers'].delete(this);
    this.deps.clear();
    pending.delete(this);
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
export function effect(fn: () => void, options?: EffectOptions): () => void {
  const owner = getCurrentInjector();
  const wrapped = owner !== null
    ? () => {
        const prev = setCurrentInjector(owner);
        try { fn(); } finally { setCurrentInjector(prev); }
      }
    : fn;
  const eff = new EffectImpl(wrapped);
  const dispose = () => eff.dispose();
  if (options?.owned !== false) owner?.registerCleanup(dispose);
  return dispose;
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
