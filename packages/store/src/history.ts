import { signal } from '@flint/core';
import type { Signal } from '@flint/core';

export interface HistorySignal<T> {
  /** Reactive current value (read-only — use `.set()` to update). */
  readonly value: Signal<T>;
  /** True if there is at least one prior value to undo to. */
  readonly canUndo: Signal<boolean>;
  /** True if there is at least one undone value to redo. */
  readonly canRedo: Signal<boolean>;
  /** Replace value, push the previous one onto the undo stack, clear redo stack. */
  set(next: T): void;
  /** Move one step back in history. No-op if nothing to undo. */
  undo(): void;
  /** Move one step forward in history. No-op if nothing to redo. */
  redo(): void;
  /** Replace value AND clear both undo/redo stacks. */
  reset(next: T): void;
}

export interface HistoryOptions {
  /** Maximum number of undo entries kept. Older entries drop off the bottom. Defaults to 100. */
  limit?: number;
}

/**
 * Wrap a value with an undo/redo stack. Use `set()` to update — direct writes
 * to `value` are not allowed, since they'd bypass history tracking.
 *
 * @example
 * ```ts
 * const filters = history({ q: '', sort: 'popularity' });
 * filters.set({ q: 'phone', sort: 'price-asc' });
 * filters.undo();   // back to { q: '', sort: 'popularity' }
 * filters.canRedo.value; // true
 * ```
 */
export function history<T>(initial: T, options: HistoryOptions = {}): HistorySignal<T> {
  const limit = Math.max(1, options.limit ?? 100);
  const past: T[] = [];
  const future: T[] = [];
  const value = signal<T>(initial);
  const canUndo = signal(false);
  const canRedo = signal(false);

  return {
    value,
    canUndo,
    canRedo,
    set(next: T): void {
      past.push(value.peek());
      if (past.length > limit) past.shift();
      future.length = 0;
      value.value = next;
      canUndo.value = past.length > 0;
      canRedo.value = false;
    },
    undo(): void {
      if (past.length === 0) return;
      future.push(value.peek());
      value.value = past.pop()!;
      canUndo.value = past.length > 0;
      canRedo.value = future.length > 0;
    },
    redo(): void {
      if (future.length === 0) return;
      past.push(value.peek());
      value.value = future.pop()!;
      canUndo.value = past.length > 0;
      canRedo.value = future.length > 0;
    },
    reset(next: T): void {
      past.length = 0;
      future.length = 0;
      value.value = next;
      canUndo.value = false;
      canRedo.value = false;
    },
  };
}
