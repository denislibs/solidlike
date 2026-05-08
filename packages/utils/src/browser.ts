import { signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

const isBrowser = typeof window !== 'undefined';

/** True when `navigator.onLine` is true. SSR-safe (defaults to true). */
export function onlineStatus(): Signal<boolean> {
  const out = signal(isBrowser ? navigator.onLine : true);
  effect(() => {
    if (!isBrowser) return;
    const onOnline = () => { out.value = true; };
    const onOffline = () => { out.value = false; };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  });
  return out;
}

/** Reactive `window.innerWidth` / `innerHeight`. */
export function windowSize(): { width: Signal<number>; height: Signal<number> } {
  const width = signal(isBrowser ? window.innerWidth : 0);
  const height = signal(isBrowser ? window.innerHeight : 0);
  effect(() => {
    if (!isBrowser) return;
    const onResize = () => {
      width.value = window.innerWidth;
      height.value = window.innerHeight;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });
  return { width, height };
}

/**
 * Reactive `matchMedia(query)`. Updates when the query's match state changes.
 * @example
 * const isMobile = mediaQuery('(max-width: 640px)');
 */
export function mediaQuery(query: string): Signal<boolean> {
  if (!isBrowser) return signal(false);
  const mql = window.matchMedia(query);
  const out = signal(mql.matches);
  effect(() => {
    const onChange = (e: MediaQueryListEvent) => { out.value = e.matches; };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  });
  return out;
}

/** Convenience wrapper over `mediaQuery('(prefers-color-scheme: dark)')`. */
export function prefersDark(): Signal<boolean> {
  return mediaQuery('(prefers-color-scheme: dark)');
}

/** Convenience wrapper over `mediaQuery('(prefers-reduced-motion: reduce)')`. */
export function prefersReducedMotion(): Signal<boolean> {
  return mediaQuery('(prefers-reduced-motion: reduce)');
}

/** Reactive `window.scrollY`. */
export function scrollY(): Signal<number> {
  const out = signal(isBrowser ? window.scrollY : 0);
  effect(() => {
    if (!isBrowser) return;
    const onScroll = () => { out.value = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  });
  return out;
}

export interface MousePosition {
  readonly x: Signal<number>;
  readonly y: Signal<number>;
  readonly inside: Signal<boolean>;
}

/**
 * Tracks mouse position. If `target` is given, position is relative to its
 * top-left and `inside` reflects mouseenter/mouseleave on that target.
 * Otherwise position is page-level.
 */
export function mousePosition(target?: HTMLElement): MousePosition {
  const x = signal(0);
  const y = signal(0);
  const inside = signal(false);

  effect(() => {
    if (!isBrowser) return;
    const el = target ?? window;
    const onMove = (e: MouseEvent) => {
      if (target) {
        const rect = target.getBoundingClientRect();
        x.value = e.clientX - rect.left;
        y.value = e.clientY - rect.top;
      } else {
        x.value = e.clientX;
        y.value = e.clientY;
      }
    };
    const onEnter = () => { inside.value = true; };
    const onLeave = () => { inside.value = false; };
    el.addEventListener('mousemove', onMove as EventListener);
    el.addEventListener('mouseenter', onEnter as EventListener);
    el.addEventListener('mouseleave', onLeave as EventListener);
    return () => {
      el.removeEventListener('mousemove', onMove as EventListener);
      el.removeEventListener('mouseenter', onEnter as EventListener);
      el.removeEventListener('mouseleave', onLeave as EventListener);
    };
  });

  return { x, y, inside };
}

/** Reactive `document.visibilityState`. */
export function pageVisibility(): Signal<DocumentVisibilityState> {
  const out = signal<DocumentVisibilityState>(
    typeof document === 'undefined' ? 'visible' : document.visibilityState,
  );
  effect(() => {
    if (typeof document === 'undefined') return;
    const onChange = () => { out.value = document.visibilityState; };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  });
  return out;
}

/**
 * IntersectionObserver wrapper. Returns a boolean signal that flips true when
 * `target` enters the viewport (or `options.root`).
 */
export function intersection(
  target: Element,
  options?: IntersectionObserverInit,
): Signal<boolean> {
  const out = signal(false);
  effect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => { out.value = entry?.isIntersecting ?? false; },
      options,
    );
    obs.observe(target);
    return () => obs.disconnect();
  });
  return out;
}

/**
 * True while the given key is held down (`keydown` → `keyup`).
 * Listens on `window`. Use the standard `KeyboardEvent.key` value
 * (e.g. `'Shift'`, `'a'`, `'Escape'`).
 */
export function keyPressed(key: string): Signal<boolean> {
  const out = signal(false);
  effect(() => {
    if (!isBrowser) return;
    const onDown = (e: KeyboardEvent) => { if (e.key === key) out.value = true; };
    const onUp = (e: KeyboardEvent) => { if (e.key === key) out.value = false; };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  });
  return out;
}
