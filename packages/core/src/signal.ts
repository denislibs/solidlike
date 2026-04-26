import { SIGNAL, type Signal, type SignalOptions } from './types.js';

export class SignalImpl<T> implements Signal<T> {
  readonly [SIGNAL] = true as const;
  protected current: T;
  protected readonly equals: (a: T, b: T) => boolean;
  protected subs = new Set<(v: T) => void>();

  constructor(initial: T, options: SignalOptions<T> = {}) {
    this.current = initial;
    this.equals = options.equals ?? Object.is;
  }

  get value(): T { return this.current; }

  set value(next: T) {
    if (this.equals(this.current, next)) return;
    this.current = next;
    for (const cb of [...this.subs]) cb(next);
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
