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
