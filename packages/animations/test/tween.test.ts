import { describe, it, expect, vi } from 'vitest';
import { signal } from '@flint/core';
import { tween } from '../src/tween.js';

describe('tween', () => {
  it('starts at the source value without animating', () => {
    const src = signal(10);
    const t = tween(src);
    expect(t.peek()).toBe(10);
  });

  it('interpolates between values over the configured duration', async () => {
    let now = 0;
    const perfNow = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rafs: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafs.push(cb);
      return rafs.length;
    });
    try {
      const src = signal(0);
      const t = tween(src, { duration: 100, easing: x => x });   // linear for predictability
      src.value = 100;
      // Effect that schedules the rAF runs on the next microtask.
      await Promise.resolve();
      // First rAF — at t0 + 25ms.
      now = 25; rafs.shift()!(now);
      expect(t.peek()).toBe(25);
      now = 50; rafs.shift()!(now);
      expect(t.peek()).toBe(50);
      now = 100; rafs.shift()!(now);
      expect(t.peek()).toBe(100);
    } finally {
      rafSpy.mockRestore();
      perfNow.mockRestore();
    }
  });

  it('does nothing when target equals current', () => {
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
    try {
      const src = signal(5);
      const t = tween(src);
      src.value = 5;        // no-op assignment (Object.is)
      expect(rafSpy).not.toHaveBeenCalled();
      expect(t.peek()).toBe(5);
    } finally {
      rafSpy.mockRestore();
    }
  });
});
