import { SIGNAL, type Signal, type SignalOptions } from './types.js';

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

  subscribe(cb: (v: T) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }
}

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

  constructor(protected fn: () => T) {}

  get value(): T {
    if (activeTracker) {
      this.trackers.add(activeTracker);
      activeTracker.deps.add(this as unknown as SignalImpl<unknown>);
    }
    if (this.dirty) {
      runInTracker(this, () => { this.cached = this.fn(); });
      this.dirty = false;
    }
    return this.cached;
  }

  set value(_: T) {
    throw new TypeError('Cannot write to a derived signal');
  }

  peek(): T {
    if (this.dirty) {
      runInTracker(this, () => { this.cached = this.fn(); });
      this.dirty = false;
    }
    return this.cached;
  }

  subscribe(cb: (v: T) => void): () => void {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }

  rerun(): void {
    if (this.dirty) return;
    this.dirty = true;
    for (const cb of [...this.subs]) cb(this.peek());
    for (const tracker of [...this.trackers]) tracker.rerun();
  }
}

export function derived<T>(fn: () => T): Signal<T> {
  return new DerivedImpl(fn);
}
