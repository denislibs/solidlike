import type { Signal } from '@flint/core';

export interface FlipListOptions {
  /** Animation duration in ms. Defaults to 250. */
  duration?: number;
  /** CSS easing string. Defaults to `'ease-out'`. */
  easing?: string;
  /** Optional CSS selector for tracked children inside `container`.
   *  Defaults to all direct element children. */
  childSelector?: string;
}

/**
 * Animate child reordering inside `container` whenever `list` changes.
 * Implements FLIP (First, Last, Invert, Play) using Web Animations API.
 *
 * Hook timing: subscribers fire synchronously when the signal is written, so
 * we capture old positions BEFORE Flint's reactive re-render runs (effects
 * are batched in microtasks). After the next paint, we capture new positions,
 * apply inverse transforms, and animate them to identity.
 *
 * @example
 * ```ts
 * const dispose = flipList(grid, productsSignal, p => p.id);
 * // dispose when no longer needed (e.g. in onUnmount)
 * ```
 */
export function flipList<T>(
  container: Element,
  list: Signal<T[]>,
  keyFn: (item: T) => string,
  options: FlipListOptions = {},
): () => void {
  const duration = options.duration ?? 250;
  const easing = options.easing ?? 'ease-out';
  const sel = options.childSelector;

  let prev = new Map<string, DOMRect>();
  let prevKeys = list.peek().map(keyFn);

  const captureKeys = (): string[] => list.peek().map(keyFn);

  const captureRects = (keys: string[]): Map<string, DOMRect> => {
    const out = new Map<string, DOMRect>();
    const children = sel
      ? Array.from(container.querySelectorAll(sel))
      : Array.from(container.children);
    // Pair children to keys positionally — the array of keys reflects DOM order.
    for (let i = 0; i < children.length && i < keys.length; i++) {
      out.set(keys[i]!, children[i]!.getBoundingClientRect());
    }
    return out;
  };

  // Initial snapshot — children should be in DOM by the time flipList is called
  // (e.g. inside onMount). Done lazily on first list change to avoid timing
  // assumptions, but we also fill prev now if children exist.
  prev = captureRects(prevKeys);

  const dispose = list.subscribe(() => {
    // Snapshot of OLD positions taken synchronously: signal subscribers run
    // before tracker.rerun() schedules effects, so the DOM still shows the
    // pre-update order at this point.
    const oldRects = prev;

    // Wait for effect → reconcile → paint to land. RAF gives us the moment
    // after the new layout is committed.
    requestAnimationFrame(() => {
      const newKeys = captureKeys();
      const newRects = captureRects(newKeys);

      const children = sel
        ? Array.from(container.querySelectorAll(sel)) as HTMLElement[]
        : Array.from(container.children) as HTMLElement[];

      for (let i = 0; i < children.length && i < newKeys.length; i++) {
        const key = newKeys[i]!;
        const last = newRects.get(key);
        const first = oldRects.get(key);
        if (!first || !last) continue; // newly added or unmatched — skip
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (dx === 0 && dy === 0) continue;
        children[i]!.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: 'translate(0, 0)' },
          ],
          { duration, easing, fill: 'both' },
        );
      }

      prev = newRects;
      prevKeys = newKeys;
    });
  });

  return dispose;
}
