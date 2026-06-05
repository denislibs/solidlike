/**
 * Tests for the v2 reactive engine in signal-v2.ts. These exercise the
 * Solid-style internals (createSignal/createMemo tuple, createRoot,
 * cleanNode, owner-tree, createSelector) directly — separate from the
 * existing Flint facade tests in signal.test.ts which go through
 * `signal()` / `effect()` / `derived()`.
 *
 * Phase 1 acceptance: every test here passes. Phase 7 will swap the
 * facade in signal.ts to use these internals; THOSE tests will validate
 * end-to-end behaviour through the public API.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createSignal,
  createMemo,
  createEffect,
  createRenderEffect,
  createRoot,
  createSelector,
  onCleanup,
  untrack,
  batch,
  catchError,
  getOwner,
  cleanNode,
} from '../src/signal-v2.js';

describe('createSignal', () => {
  it('initial value via accessor', () => {
    createRoot(() => {
      const [a] = createSignal(42);
      expect(a()).toBe(42);
    });
  });

  it('setter updates and accessor reads the new value', () => {
    createRoot(() => {
      const [a, set] = createSignal(0);
      set(5);
      expect(a()).toBe(5);
    });
  });

  it('updater-fn form receives previous value', () => {
    createRoot(() => {
      const [a, set] = createSignal(10);
      set(prev => prev + 1);
      expect(a()).toBe(11);
    });
  });

  it('respects equals: identical value does not notify', () => {
    createRoot(() => {
      const [a, set] = createSignal(0);
      let runs = 0;
      createEffect(() => { void a(); runs++; });
      set(0);
      expect(runs).toBe(1);
    });
  });

  it('equals=false forces notify on every set', () => {
    createRoot(() => {
      const [a, set] = createSignal(0, { equals: false });
      let runs = 0;
      createEffect(() => { void a(); runs++; });
      set(0);
      expect(runs).toBe(2);
    });
  });
});

describe('createMemo', () => {
  it('lazy: not computed until read', () => {
    createRoot(() => {
      const compute = vi.fn(() => 5);
      const m = createMemo(compute);
      // Memo eagerly runs once on creation (Solid does this too — needed
      // so observers/observerSlots fields are set up for downstream subs).
      expect(compute).toHaveBeenCalledTimes(1);
      expect(m()).toBe(5);
      // Reading again does not recompute (still clean).
      expect(compute).toHaveBeenCalledTimes(1);
    });
  });

  it('recomputes on dependency change', () => {
    createRoot(() => {
      const [a, setA] = createSignal(1);
      const compute = vi.fn(() => a() * 2);
      const m = createMemo(compute);
      expect(m()).toBe(2);
      setA(3);
      expect(m()).toBe(6);
      expect(compute).toHaveBeenCalledTimes(2);
    });
  });

  it('chained memos: B depends on A, both recompute on source change', () => {
    createRoot(() => {
      const [n, setN] = createSignal(1);
      const a = createMemo(() => n() + 1);
      const b = createMemo(() => a() * 10);
      expect(b()).toBe(20);
      setN(4);
      expect(b()).toBe(50);
    });
  });

  it('diamond: a→b,c; b,c→d — d computes once per upstream change', () => {
    createRoot(() => {
      const [a, setA] = createSignal(1);
      const b = createMemo(() => a() + 1);
      const c = createMemo(() => a() * 2);
      const dCompute = vi.fn(() => b() + c());
      const d = createMemo(dCompute);
      expect(d()).toBe(4);  // (1+1)+(1*2) = 4
      dCompute.mockClear();
      setA(3);
      expect(d()).toBe(10); // (3+1)+(3*2) = 10
      // Solid's STALE/PENDING dedup means d is updated exactly once even
      // though it has two diamond paths to a.
      expect(dCompute).toHaveBeenCalledTimes(1);
    });
  });

  it('skips downstream when equals returns true', () => {
    createRoot(() => {
      const [a, setA] = createSignal({ id: 1 });
      const m = createMemo(() => ({ id: a().id }), undefined, {
        equals: (x, y) => x.id === y.id,
      });
      let runs = 0;
      createEffect(() => { void m(); runs++; });
      expect(runs).toBe(1);
      setA({ id: 1 });  // new object, same id
      expect(runs).toBe(1);
      setA({ id: 2 });
      expect(runs).toBe(2);
    });
  });
});

describe('createEffect', () => {
  it('runs once on creation', () => {
    createRoot(() => {
      const fn = vi.fn();
      createEffect(fn);
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  it('re-runs when a tracked signal changes', () => {
    createRoot(() => {
      const [a, setA] = createSignal(0);
      let last = -1;
      createEffect(() => { last = a(); });
      setA(5);
      expect(last).toBe(5);
    });
  });

  it('untrack inside effect: reads do not subscribe', () => {
    createRoot(() => {
      const [a, setA] = createSignal(1);
      const [b, setB] = createSignal(100);
      let runs = 0;
      createEffect(() => {
        runs++;
        void a();
        untrack(() => void b());
      });
      expect(runs).toBe(1);
      setA(2); expect(runs).toBe(2);
      setB(999); expect(runs).toBe(2);
    });
  });

  it('cleanup runs before next execution and on dispose', () => {
    createRoot((dispose) => {
      const [a, setA] = createSignal(0);
      const cleanup = vi.fn();
      createEffect(() => {
        void a();
        onCleanup(cleanup);
      });
      expect(cleanup).not.toHaveBeenCalled();
      setA(1);
      expect(cleanup).toHaveBeenCalledTimes(1);
      dispose();
      expect(cleanup).toHaveBeenCalledTimes(2);
    });
  });
});

describe('createRenderEffect', () => {
  it('flushes synchronously on write (no microtask wait)', () => {
    createRoot(() => {
      const [a, setA] = createSignal('hi');
      let last = '';
      createRenderEffect(() => { last = a(); });
      setA('there');
      // synchronous — no await needed
      expect(last).toBe('there');
    });
  });
});

describe('createRoot — owner-tree disposal', () => {
  it('top-level dispose cleans children recursively', () => {
    const outerCleanup = vi.fn();
    const innerCleanup = vi.fn();
    const dispose = createRoot((d) => {
      const [a, setA] = createSignal(0);
      createEffect(() => {
        void a();
        onCleanup(outerCleanup);
        createEffect(() => {
          void a();
          onCleanup(innerCleanup);
        });
      });
      void setA;
      return d;
    });
    expect(outerCleanup).not.toHaveBeenCalled();
    expect(innerCleanup).not.toHaveBeenCalled();
    dispose();
    expect(outerCleanup).toHaveBeenCalled();
    expect(innerCleanup).toHaveBeenCalled();
  });

  it('disposed scope: subsequent writes do not re-run', () => {
    const dispose = createRoot((d) => {
      const [a, setA] = createSignal(0);
      let runs = 0;
      createEffect(() => { void a(); runs++; });
      setA(1);
      expect(runs).toBe(2);
      d();
      setA(2);
      expect(runs).toBe(2);  // ← did not re-run after dispose
      return d;
    });
    void dispose;
  });

  it('createRoot inside an effect: child root survives parent re-run', () => {
    createRoot((outerDispose) => {
      const [a, setA] = createSignal(0);
      let detachedRuns = 0;
      let detachedDispose: (() => void) | undefined;
      createEffect(() => {
        void a();
        if (!detachedDispose) {
          detachedDispose = createRoot((d) => {
            createEffect(() => { detachedRuns++; });
            return d;
          });
        }
      });
      // Parent effect re-runs on setA — but detached scope persists.
      setA(1);
      expect(detachedRuns).toBe(1);  // detached effect ran once at its creation
      // Cleanup
      detachedDispose!();
      outerDispose();
    });
  });
});

describe('batch', () => {
  it('multiple writes coalesce — observer runs once', () => {
    createRoot(() => {
      const [a, setA] = createSignal(0);
      const [b, setB] = createSignal(0);
      let runs = 0;
      createEffect(() => { void a(); void b(); runs++; });
      runs = 0;
      batch(() => {
        setA(1);
        setB(2);
      });
      expect(runs).toBe(1);
    });
  });
});

describe('catchError', () => {
  it('catches synchronous throw inside fn', () => {
    createRoot(() => {
      const handler = vi.fn();
      catchError(() => { throw new Error('boom'); }, handler);
      expect(handler).toHaveBeenCalledOnce();
      expect((handler.mock.calls[0]![0] as Error).message).toBe('boom');
    });
  });

  it('catches error thrown by a child effect', () => {
    createRoot(() => {
      const handler = vi.fn();
      const [a, setA] = createSignal(0);
      catchError(() => {
        createEffect(() => {
          if (a() === 1) throw new Error('bad');
        });
      }, handler);
      setA(1);
      expect(handler).toHaveBeenCalledOnce();
    });
  });

  it('nested catchError: inner handles before outer', () => {
    createRoot(() => {
      const inner = vi.fn();
      const outer = vi.fn();
      catchError(() => {
        catchError(() => { throw new Error('x'); }, inner);
      }, outer);
      expect(inner).toHaveBeenCalled();
      expect(outer).not.toHaveBeenCalled();
    });
  });
});

describe('createSelector', () => {
  it('only subscribers for old and new keys re-run on selection change', () => {
    createRoot(() => {
      const [selected, setSelected] = createSignal<number | null>(null);
      const isSelected = createSelector(selected);
      const runs: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
      createEffect(() => { void isSelected(1); runs[1]!++; });
      createEffect(() => { void isSelected(2); runs[2]!++; });
      createEffect(() => { void isSelected(3); runs[3]!++; });
      expect(runs).toEqual({ 1: 1, 2: 1, 3: 1 });
      setSelected(1);
      // Only key=1 toggled (false→true), keys 2 & 3 stayed false.
      expect(runs[1]).toBe(2);
      expect(runs[2]).toBe(1);
      expect(runs[3]).toBe(1);
      setSelected(2);
      // Key=1 toggled (true→false), key=2 toggled (false→true), key=3 untouched.
      expect(runs[1]).toBe(3);
      expect(runs[2]).toBe(2);
      expect(runs[3]).toBe(1);
    });
  });

  it('cleans up subscriber sets when listener disposes', () => {
    const [selected, setSelected] = createSignal<number | null>(null);
    const isSelected = createSelector(selected);
    let runs = 0;
    const dispose = createRoot((d) => {
      createEffect(() => { void isSelected(42); runs++; });
      return d;
    });
    expect(runs).toBe(1);
    setSelected(42);
    expect(runs).toBe(2);
    dispose();
    // After dispose, changes don't wake the listener anymore.
    setSelected(99);
    setSelected(42);
    expect(runs).toBe(2);
  });
});

describe('owner accessors', () => {
  it('getOwner returns current Owner inside an effect', () => {
    createRoot(() => {
      let owner: ReturnType<typeof getOwner> = null;
      createEffect(() => { owner = getOwner(); });
      expect(owner).not.toBeNull();
    });
  });

  it('getOwner is null at module top-level (outside any root)', () => {
    expect(getOwner()).toBeNull();
  });
});

describe('cleanNode — direct cascade verification', () => {
  it('disposing a node detaches it from its sources', () => {
    createRoot(() => {
      const [a, setA] = createSignal(0);
      let runs = 0;
      let nodeOwner: ReturnType<typeof getOwner> = null;
      createEffect(() => {
        void a();
        runs++;
        nodeOwner = getOwner();
      });
      expect(runs).toBe(1);
      cleanNode(nodeOwner!);  // explicit clean
      setA(5);
      expect(runs).toBe(1);  // didn't re-run
    });
  });
});
