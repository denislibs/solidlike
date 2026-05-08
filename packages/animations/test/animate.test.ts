import { describe, it, expect, beforeEach } from 'vitest';
import { animate } from '../src/animate.js';

beforeEach(() => { document.body.replaceChildren(); });

describe('animate', () => {
  it('calls Element.animate with keyframes and number-as-duration', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);

    let captured: { keyframes: unknown; options: unknown } | null = null;
    (el as unknown as { animate: typeof el.animate }).animate = ((kfs: unknown, opts: unknown) => {
      captured = { keyframes: kfs, options: opts };
      return { finished: Promise.resolve() } as unknown as Animation;
    }) as typeof el.animate;

    animate(el, { opacity: [0, 1] }, 250);
    expect(captured!.keyframes).toEqual({ opacity: [0, 1] });
    const o = captured!.options as KeyframeAnimationOptions;
    expect(o.duration).toBe(250);
    // Defaults applied
    expect(o.easing).toBe('ease-out');
    expect(o.fill).toBe('both');
  });

  it('passes through full KeyframeAnimationOptions and respects user-set easing', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);

    let captured: { options: KeyframeAnimationOptions } | null = null;
    (el as unknown as { animate: typeof el.animate }).animate = ((_kfs: unknown, opts: unknown) => {
      captured = { options: opts as KeyframeAnimationOptions };
      return { finished: Promise.resolve() } as unknown as Animation;
    }) as typeof el.animate;

    animate(el, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], {
      duration: 300, easing: 'linear', delay: 50,
    });
    expect(captured!.options.duration).toBe(300);
    expect(captured!.options.easing).toBe('linear');
    expect(captured!.options.delay).toBe(50);
    // Default fill still applied (not overridden).
    expect(captured!.options.fill).toBe('both');
  });
});
