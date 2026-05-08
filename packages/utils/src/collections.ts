import { signal, derived } from '@flint/core';
import type { Signal } from '@flint/core';

export interface Toggle {
  readonly value: Signal<boolean>;
  toggle(): void;
  on(): void;
  off(): void;
  set(v: boolean): void;
}

/** A boolean signal with named transition methods. */
export function toggle(initial = false): Toggle {
  const v = signal(initial);
  return {
    value: v,
    toggle() { v.value = !v.value; },
    on() { v.value = true; },
    off() { v.value = false; },
    set(next) { v.value = next; },
  };
}

export interface Counter {
  readonly value: Signal<number>;
  inc(by?: number): void;
  dec(by?: number): void;
  reset(): void;
  set(v: number): void;
}

/** A numeric signal with `inc`/`dec` helpers. */
export function counter(initial = 0, step = 1): Counter {
  const v = signal(initial);
  return {
    value: v,
    inc(by = step) { v.value += by; },
    dec(by = step) { v.value -= by; },
    reset() { v.value = initial; },
    set(next) { v.value = next; },
  };
}

export interface StackSignal<T> {
  readonly values: Signal<readonly T[]>;
  readonly size: Signal<number>;
  readonly top: Signal<T | undefined>;
  push(v: T): void;
  pop(): T | undefined;
  clear(): void;
}

/** Reactive LIFO stack. */
export function stack<T>(initial: readonly T[] = []): StackSignal<T> {
  const values = signal<readonly T[]>(initial);
  const size = derived(() => values.value.length);
  const top = derived(() => values.value[values.value.length - 1]);
  return {
    values, size, top,
    push(v) { values.value = [...values.peek(), v]; },
    pop() {
      const arr = values.peek();
      if (arr.length === 0) return undefined;
      const t = arr[arr.length - 1];
      values.value = arr.slice(0, -1);
      return t;
    },
    clear() { values.value = []; },
  };
}

export interface QueueSignal<T> {
  readonly values: Signal<readonly T[]>;
  readonly size: Signal<number>;
  readonly head: Signal<T | undefined>;
  enqueue(v: T): void;
  dequeue(): T | undefined;
  clear(): void;
}

/** Reactive FIFO queue. */
export function queue<T>(initial: readonly T[] = []): QueueSignal<T> {
  const values = signal<readonly T[]>(initial);
  const size = derived(() => values.value.length);
  const head = derived(() => values.value[0]);
  return {
    values, size, head,
    enqueue(v) { values.value = [...values.peek(), v]; },
    dequeue() {
      const arr = values.peek();
      if (arr.length === 0) return undefined;
      const h = arr[0];
      values.value = arr.slice(1);
      return h;
    },
    clear() { values.value = []; },
  };
}

export interface SetSignal<T> {
  readonly values: Signal<ReadonlySet<T>>;
  readonly size: Signal<number>;
  has(v: T): boolean;
  add(v: T): void;
  delete(v: T): void;
  toggle(v: T): void;
  clear(): void;
}

/** Reactive Set. Mutators replace the inner Set with a new one to trigger updates. */
export function setSignal<T>(initial: Iterable<T> = []): SetSignal<T> {
  const values = signal<ReadonlySet<T>>(new Set(initial));
  const size = derived(() => values.value.size);
  const replace = (mutator: (s: Set<T>) => void) => {
    const next = new Set(values.peek());
    mutator(next);
    values.value = next;
  };
  return {
    values, size,
    has(v) { return values.value.has(v); },
    add(v) { replace(s => { s.add(v); }); },
    delete(v) { replace(s => { s.delete(v); }); },
    toggle(v) { replace(s => { if (s.has(v)) s.delete(v); else s.add(v); }); },
    clear() { values.value = new Set(); },
  };
}

export interface MapSignal<K, V> {
  readonly values: Signal<ReadonlyMap<K, V>>;
  readonly size: Signal<number>;
  get(k: K): V | undefined;
  set(k: K, v: V): void;
  delete(k: K): void;
  clear(): void;
}

/** Reactive Map. */
export function mapSignal<K, V>(initial: Iterable<readonly [K, V]> = []): MapSignal<K, V> {
  const values = signal<ReadonlyMap<K, V>>(new Map(initial));
  const size = derived(() => values.value.size);
  const replace = (mutator: (m: Map<K, V>) => void) => {
    const next = new Map(values.peek());
    mutator(next);
    values.value = next;
  };
  return {
    values, size,
    get(k) { return values.value.get(k); },
    set(k, v) { replace(m => { m.set(k, v); }); },
    delete(k) { replace(m => { m.delete(k); }); },
    clear() { values.value = new Map(); },
  };
}

export interface ListSignal<T> {
  readonly values: Signal<readonly T[]>;
  readonly length: Signal<number>;
  push(...items: T[]): void;
  unshift(...items: T[]): void;
  pop(): T | undefined;
  shift(): T | undefined;
  insertAt(index: number, value: T): void;
  removeAt(index: number): T | undefined;
  swap(i: number, j: number): void;
  replaceAt(index: number, value: T): void;
  clear(): void;
  reset(items: readonly T[]): void;
}

/**
 * Reactive list with all common mutators. Each mutation produces a new array
 * reference so signal subscribers fire.
 */
export function listSignal<T>(initial: readonly T[] = []): ListSignal<T> {
  const values = signal<readonly T[]>(initial);
  const length = derived(() => values.value.length);
  return {
    values, length,
    push(...items) { values.value = [...values.peek(), ...items]; },
    unshift(...items) { values.value = [...items, ...values.peek()]; },
    pop() {
      const arr = values.peek();
      if (arr.length === 0) return undefined;
      const last = arr[arr.length - 1];
      values.value = arr.slice(0, -1);
      return last;
    },
    shift() {
      const arr = values.peek();
      if (arr.length === 0) return undefined;
      const first = arr[0];
      values.value = arr.slice(1);
      return first;
    },
    insertAt(index, value) {
      const arr = values.peek();
      const next = arr.slice();
      next.splice(index, 0, value);
      values.value = next;
    },
    removeAt(index) {
      const arr = values.peek();
      if (index < 0 || index >= arr.length) return undefined;
      const removed = arr[index];
      const next = arr.slice();
      next.splice(index, 1);
      values.value = next;
      return removed;
    },
    swap(i, j) {
      if (i === j) return;
      const arr = values.peek();
      if (i < 0 || j < 0 || i >= arr.length || j >= arr.length) return;
      const next = arr.slice();
      const tmp = next[i] as T;
      next[i] = next[j] as T;
      next[j] = tmp;
      values.value = next;
    },
    replaceAt(index, value) {
      const arr = values.peek();
      if (index < 0 || index >= arr.length) return;
      const next = arr.slice();
      next[index] = value;
      values.value = next;
    },
    clear() { values.value = []; },
    reset(items) { values.value = items; },
  };
}

export type AsyncStateValue<T, E = unknown> =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'success'; value: T }
  | { state: 'error'; error: E };

export interface AsyncState<T, E = unknown> {
  readonly value: Signal<AsyncStateValue<T, E>>;
  readonly isIdle: Signal<boolean>;
  readonly isLoading: Signal<boolean>;
  readonly isSuccess: Signal<boolean>;
  readonly isError: Signal<boolean>;
  readonly data: Signal<T | undefined>;
  readonly error: Signal<E | undefined>;
  start(): void;
  succeed(v: T): void;
  fail(err: E): void;
  reset(): void;
}

/**
 * An explicit four-state async signal: `idle | loading | success | error`.
 * Useful when you want a tagged-union you can `switch` on in templates,
 * rather than three separate `loading`/`error`/`data` signals.
 */
export function asyncState<T, E = unknown>(): AsyncState<T, E> {
  const value = signal<AsyncStateValue<T, E>>({ state: 'idle' });
  return {
    value,
    isIdle: derived(() => value.value.state === 'idle'),
    isLoading: derived(() => value.value.state === 'loading'),
    isSuccess: derived(() => value.value.state === 'success'),
    isError: derived(() => value.value.state === 'error'),
    data: derived(() => value.value.state === 'success' ? value.value.value : undefined),
    error: derived(() => value.value.state === 'error' ? value.value.error : undefined),
    start() { value.value = { state: 'loading' }; },
    succeed(v) { value.value = { state: 'success', value: v }; },
    fail(err) { value.value = { state: 'error', error: err }; },
    reset() { value.value = { state: 'idle' }; },
  };
}
