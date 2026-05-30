import { describe, it, expect, vi } from 'vitest';
import { viewTransition, supportsViewTransitions } from '../src/view-transition.js';

describe('viewTransition', () => {
  it('falls back to a plain call when startViewTransition is absent', async () => {
    // happy-dom doesn't implement startViewTransition.
    expect(supportsViewTransitions()).toBe(false);

    let ran = false;
    await viewTransition(() => { ran = true; });
    expect(ran).toBe(true);
  });

  it('awaits the returned transition.finished promise when supported', async () => {
    let finishedResolve!: () => void;
    const finished = new Promise<void>((r) => { finishedResolve = r; });

    const fake = {
      startViewTransition(cb: () => void): unknown {
        cb();
        return { finished, ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition() {} };
      },
    };
    const orig = (document as { startViewTransition?: unknown }).startViewTransition;
    (document as { startViewTransition?: unknown }).startViewTransition = fake.startViewTransition;
    try {
      expect(supportsViewTransitions()).toBe(true);
      let ran = false;
      const p = viewTransition(() => { ran = true; });
      expect(ran).toBe(true);                  // cb fires inside startViewTransition
      let resolved = false;
      p.then(() => { resolved = true; });
      await new Promise((r) => setTimeout(r, 0));
      expect(resolved).toBe(false);            // waiting on finished
      finishedResolve();
      await p;
      expect(resolved).toBe(true);
    } finally {
      (document as { startViewTransition?: unknown }).startViewTransition = orig;
    }
  });
});
