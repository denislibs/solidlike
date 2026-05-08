import { signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

const isBrowser = typeof window !== 'undefined';

export interface ElementSize {
  readonly width: Signal<number>;
  readonly height: Signal<number>;
}

/**
 * Tracks an element's `clientWidth` / `clientHeight` via `ResizeObserver`.
 * Both signals start at the current values and update whenever the element
 * is resized.
 */
export function elementSize(target: Element): ElementSize {
  const width = signal(target.clientWidth ?? 0);
  const height = signal(target.clientHeight ?? 0);

  effect(() => {
    if (!isBrowser || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      width.value = target.clientWidth;
      height.value = target.clientHeight;
    });
    ro.observe(target);
    return () => ro.disconnect();
  });

  return { width, height };
}

/**
 * Tracks a target's `getBoundingClientRect()` reactively. Updates on resize
 * and on scroll. NOT cheap to read — use sparingly.
 */
export function boundingRect(target: Element): Signal<DOMRect> {
  const out = signal<DOMRect>(target.getBoundingClientRect());
  const update = () => { out.value = target.getBoundingClientRect(); };

  effect(() => {
    if (!isBrowser) return;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(target);
    window.addEventListener('scroll', update, { passive: true, capture: true });
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('scroll', update, { capture: true } as EventListenerOptions);
      window.removeEventListener('resize', update);
    };
  });

  return out;
}

/** True while `target` (or any of its descendants) has focus. */
export function focused(target: HTMLElement): Signal<boolean> {
  const out = signal(target.matches(':focus-within'));
  effect(() => {
    if (!isBrowser) return;
    const onFocusIn = () => { out.value = true; };
    const onFocusOut = () => {
      // Defer so the next focus target inside `target` doesn't briefly read false.
      queueMicrotask(() => { out.value = target.matches(':focus-within'); });
    };
    target.addEventListener('focusin', onFocusIn);
    target.addEventListener('focusout', onFocusOut);
    return () => {
      target.removeEventListener('focusin', onFocusIn);
      target.removeEventListener('focusout', onFocusOut);
    };
  });
  return out;
}

/** True while the mouse is over `target` (between mouseenter and mouseleave). */
export function hovered(target: HTMLElement): Signal<boolean> {
  const out = signal(false);
  effect(() => {
    if (!isBrowser) return;
    const onEnter = () => { out.value = true; };
    const onLeave = () => { out.value = false; };
    target.addEventListener('mouseenter', onEnter);
    target.addEventListener('mouseleave', onLeave);
    return () => {
      target.removeEventListener('mouseenter', onEnter);
      target.removeEventListener('mouseleave', onLeave);
    };
  });
  return out;
}

/**
 * True while `target` is at least `threshold` visible in the viewport (or
 * `options.root`). Same engine as `intersection`, but biased toward
 * visibility-based logic — defaults `threshold` to `0`.
 */
export function elementVisible(
  target: Element,
  options: IntersectionObserverInit = {},
): Signal<boolean> {
  const out = signal(false);
  effect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => { out.value = entry?.isIntersecting ?? false; },
      { threshold: 0, ...options },
    );
    obs.observe(target);
    return () => obs.disconnect();
  });
  return out;
}
