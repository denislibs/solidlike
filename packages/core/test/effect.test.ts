import { describe, it, expect, vi } from 'vitest';
import { signal, effect } from '../src/signal.js';

describe('effect', () => {
  it('runs immediately on creation', () => {
    const fn = vi.fn();
    effect(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('re-runs when a tracked signal changes (after microtask)', async () => {
    const a = signal(0);
    let last = -1;
    effect(() => { last = a.value; });
    a.value = 5;
    await Promise.resolve();
    expect(last).toBe(5);
  });

  it('batches multiple writes in one microtask', async () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    effect(() => { void a.value; void b.value; runs++; });
    expect(runs).toBe(1);
    a.value = 1;
    b.value = 2;
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('returns disposer that stops re-runs', async () => {
    const a = signal(0);
    let runs = 0;
    const dispose = effect(() => { void a.value; runs++; });
    dispose();
    a.value = 1;
    await Promise.resolve();
    expect(runs).toBe(1);
  });

  it('re-collects deps each run', async () => {
    const flag = signal(true);
    const a = signal(1);
    const b = signal(100);
    let last = 0;
    effect(() => { last = flag.value ? a.value : b.value; });
    expect(last).toBe(1);
    flag.value = false;
    await Promise.resolve();
    expect(last).toBe(100);
    a.value = 999;
    await Promise.resolve();
    expect(last).toBe(100);
  });
});

describe('cleanup return', () => {
  it('runs the returned cleanup before the next rerun', async () => {
    const a = signal('first');
    const events: string[] = [];
    effect(() => {
      const v = a.value;
      events.push(`setup:${v}`);
      return () => events.push(`cleanup:${v}`);
    });
    expect(events).toEqual(['setup:first']);
    a.value = 'second';
    await Promise.resolve();
    expect(events).toEqual(['setup:first', 'cleanup:first', 'setup:second']);
    a.value = 'third';
    await Promise.resolve();
    expect(events).toEqual([
      'setup:first', 'cleanup:first',
      'setup:second', 'cleanup:second',
      'setup:third',
    ]);
  });

  it('runs the last cleanup on dispose', async () => {
    const a = signal(0);
    const events: string[] = [];
    const dispose = effect(() => {
      const v = a.value;
      events.push(`setup:${v}`);
      return () => events.push(`cleanup:${v}`);
    });
    a.value = 1;
    await Promise.resolve();
    expect(events).toEqual(['setup:0', 'cleanup:0', 'setup:1']);
    dispose();
    expect(events).toEqual(['setup:0', 'cleanup:0', 'setup:1', 'cleanup:1']);
    // No further runs.
    a.value = 2;
    await Promise.resolve();
    expect(events).toEqual(['setup:0', 'cleanup:0', 'setup:1', 'cleanup:1']);
  });

  it('uses a real-world listener pattern correctly', async () => {
    const target = signal<EventTarget>(document.body);
    const seen: EventTarget[] = [];
    effect(() => {
      const el = target.value;
      const handler = (e: Event) => seen.push(e.currentTarget!);
      el.addEventListener('click', handler);
      return () => el.removeEventListener('click', handler);
    });
    document.body.dispatchEvent(new Event('click', { bubbles: false }));
    expect(seen).toEqual([document.body]);
    const other = document.createElement('div');
    target.value = other;
    await Promise.resolve();
    // Old target should no longer fire — cleanup removed the listener.
    document.body.dispatchEvent(new Event('click', { bubbles: false }));
    expect(seen).toEqual([document.body]); // unchanged
    other.dispatchEvent(new Event('click', { bubbles: false }));
    expect(seen).toEqual([document.body, other]);
  });

  it('does not run cleanup when the body throws (dispose handles it)', () => {
    const events: string[] = [];
    expect(() => effect(() => {
      events.push('setup');
      // Return a cleanup AND then throw before the function returns.
      // (Realistic scenario: install a listener, then a follow-up read
      // crashes — the listener is still installed.)
      // We test the documented contract: cleanup from THIS run is NOT
      // captured because the function never returned.
      throw new Error('boom');
    })).toThrow(/boom/);
    expect(events).toEqual(['setup']);
  });

  it('logs and continues when cleanup itself throws', async () => {
    const a = signal(0);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls: string[] = [];
    let logs = '';
    try {
      effect(() => {
        // Read `a` so the effect re-runs on signal change.
        void a.value;
        calls.push('setup');
        return () => { throw new Error('cleanup-boom'); };
      });
      a.value = 1;       // triggers cleanup (throws, logged) then a rerun
      await Promise.resolve();
      logs = errSpy.mock.calls.flat().map(String).join('|');
    } finally {
      errSpy.mockRestore();
    }
    // Both runs happened — the cleanup throw didn't prevent the rerun.
    expect(calls).toEqual(['setup', 'setup']);
    expect(logs).toMatch(/cleanup threw/i);
  });

  it('ignores non-function return values', () => {
    expect(() => effect(() => 'not a function' as unknown as void)).not.toThrow();
    expect(() => effect(() => 42 as unknown as void)).not.toThrow();
    expect(() => effect(() => ({ cleanup: () => {} }) as unknown as void)).not.toThrow();
  });
});

describe('cycle detection', () => {
  it('throws on direct self-write inside effect', () => {
    const a = signal(0);
    expect(() => effect(() => { a.value = a.value + 1; })).toThrow(/cycle/i);
  });

  it('catches mutual effect cycles (A writes to B, B writes to A) via MAX_RERUNS', async () => {
    // Without cross-wave rerunCount retention, mutual cycles bounce forever
    // — each effect's counter would reset before reaching MAX_RERUNS.
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let allLogs = '';
    let logCount = 0;
    try {
      effect(() => { runs++; if (a.value < 100000) b.value = a.value + 1; });
      effect(() => { runs++; if (b.value < 100000) a.value = b.value + 1; });
      a.value = 1;
      for (let i = 0; i < 500; i++) await Promise.resolve();
      // Read mock state BEFORE mockRestore — restore clears `mock.calls`.
      logCount = errSpy.mock.calls.length;
      allLogs = errSpy.mock.calls.flat().map(String).join('|');
    } finally {
      errSpy.mockRestore();
    }
    // Without the fix, `runs` would explode into the millions. MAX_RERUNS
    // = 100, so total runs stay bounded close to that.
    expect(runs).toBeLessThan(1000);
    expect(logCount).toBeGreaterThan(0);
    expect(allLogs).toMatch(/cycle|re-run limit/i);
  });

  it('disposes the effect when its initial run throws (no leaked trackers)', () => {
    const a = signal(0);
    expect(() => effect(() => { void a.value; throw new Error('boom'); })).toThrow(/boom/);
    // After the throw, writing to `a` must NOT throw again — if trackers
    // had leaked, the orphaned effect's rerun would re-throw on every
    // change to `a`.
    expect(() => { a.value = 1; }).not.toThrow();
  });
});
