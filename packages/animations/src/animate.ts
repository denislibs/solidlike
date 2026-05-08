/**
 * Thin ergonomic wrapper around `Element.animate()`. Accepts a number as a
 * shortcut for `{ duration }` and returns the live `Animation` object so
 * callers can `await a.finished` or call `.cancel()`/`.pause()` etc.
 *
 * @example
 * ```ts
 * await animate(el, { opacity: [0, 1] }, 200).finished;
 * ```
 */
export function animate(
  el: Element,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  options?: number | KeyframeAnimationOptions,
): Animation {
  const opts: KeyframeAnimationOptions =
    typeof options === 'number' ? { duration: options } : (options ?? {});
  // Sensible defaults: ease-out and fill 'both' so end-state sticks.
  if (opts.easing === undefined) opts.easing = 'ease-out';
  if (opts.fill === undefined)   opts.fill   = 'both';
  return el.animate(keyframes, opts);
}
