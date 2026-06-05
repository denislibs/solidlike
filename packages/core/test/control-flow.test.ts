import { describe, it, expect, vi } from 'vitest';
import {
  Show,
  For,
  Index,
  Switch,
  Match,
  Otherwise,
  Dynamic,
  ErrorBoundary,
  isControlFlow,
  signal,
} from '../src/index.js';

// Control-flow components return a *thunk* (`() => Renderable`) that the JSX
// runtime drives inside an effect. Here we drive them directly so we can
// assert the value-level semantics without spinning up a render pipeline.

describe('control-flow brand', () => {
  it('isControlFlow recognises Show/For/Index/Switch/Match/Otherwise/Dynamic/ErrorBoundary', () => {
    expect(isControlFlow(Show)).toBe(true);
    expect(isControlFlow(For)).toBe(true);
    expect(isControlFlow(Index)).toBe(true);
    expect(isControlFlow(Switch)).toBe(true);
    expect(isControlFlow(Match)).toBe(true);
    expect(isControlFlow(Otherwise)).toBe(true);
    expect(isControlFlow(Dynamic)).toBe(true);
    expect(isControlFlow(ErrorBoundary)).toBe(true);
    expect(isControlFlow(() => null)).toBe(false);
    expect(isControlFlow('string')).toBe(false);
  });
});

describe('<Show>', () => {
  it('renders children when when=true, fallback when when=false', () => {
    const cond = signal(false);
    const thunk = Show({
      when: cond,
      fallback: () => 'fallback',
      children: () => 'kids',
    }) as () => unknown;
    expect(thunk()).toBe('fallback');
    cond.value = true;
    expect(thunk()).toBe('kids');
  });

  it('renders null when when=false and no fallback', () => {
    const thunk = Show({ when: false, children: 'kids' }) as () => unknown;
    expect(thunk()).toBeNull();
  });

  it('invokes children-as-function with the unwrapped value', () => {
    const cond = signal<number | null>(7);
    const seen: number[] = [];
    const thunk = Show({
      when: cond,
      children: (v: number) => { seen.push(v); return 'ok'; },
    }) as () => unknown;
    expect(thunk()).toBe('ok');
    expect(seen).toEqual([7]);
  });

  it('flips between branches as `when` changes', () => {
    const cond = signal<number | null>(null);
    const thunk = Show({
      when: cond,
      fallback: () => 'no',
      children: () => 'yes',
    }) as () => unknown;
    expect(thunk()).toBe('no');
    cond.value = 1;
    expect(thunk()).toBe('yes');
    cond.value = 0;       // 0 is falsy
    expect(thunk()).toBe('no');
  });
});

describe('<For>', () => {
  it('maps items via children(item, index)', () => {
    const list = signal([{ id: 1 }, { id: 2 }, { id: 3 }]);
    const thunk = For({
      each: list,
      children: (item, i) => `${i}:${item.id}`,
    }) as () => unknown;
    expect(thunk()).toEqual(['0:1', '1:2', '2:3']);
  });

  it('reuses mapped output for items with matching key across re-renders', () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const list = signal(items);
    const calls: number[] = [];
    const thunk = For({
      each: list,
      by: (it) => it.id,
      children: (item) => { calls.push(item.id); return { tag: item.id }; },
    }) as () => unknown[];

    const first = thunk() as Array<{ tag: number }>;
    expect(calls).toEqual([1, 2, 3]);

    // Reorder: same keys, new array. Mapped outputs for matching keys must
    // be the SAME references the first run produced.
    list.value = [items[2]!, items[0]!, items[1]!];
    const second = thunk() as Array<{ tag: number }>;
    expect(second).toHaveLength(3);
    expect(second[0]).toBe(first[2]);
    expect(second[1]).toBe(first[0]);
    expect(second[2]).toBe(first[1]);
    // No additional mapFn calls — all three keys reused.
    expect(calls).toEqual([1, 2, 3]);
  });

  it('renders empty()-fallback when array is empty', () => {
    const list = signal<number[]>([]);
    const thunk = For({
      each: list,
      children: (n) => `n=${n}`,
      empty: () => 'nothing',
    }) as () => unknown;
    expect(thunk()).toBe('nothing');
    list.value = [1];
    expect(thunk()).toEqual(['n=1']);
  });
});

describe('<Index>', () => {
  it('produces one row per index with a stable per-row signal', () => {
    const list = signal([10, 20, 30]);
    const sigs: Array<{ value: number }> = [];
    const thunk = Index({
      each: list,
      children: (s, i) => {
        sigs[i] = s;
        return s.value;
      },
    }) as () => number[];
    expect(thunk()).toEqual([10, 20, 30]);
    expect(sigs.length).toBe(3);
    // Same length array, item swap at index 1 — the children fn must NOT
    // re-run; only the per-row signal mutates.
    const sig1 = sigs[1]!;
    list.value = [10, 99, 30];
    thunk();
    expect(sigs[1]).toBe(sig1);
    expect(sig1.value).toBe(99);
  });

  it('drops rows when the list shrinks', () => {
    const list = signal([1, 2, 3]);
    const disposed: number[] = [];
    const thunk = Index({
      each: list,
      children: (s, i) => {
        // Track row identity by closing over index.
        return { i, s };
      },
    }) as () => unknown[];
    const before = thunk() as Array<{ i: number }>;
    expect(before.map((r) => r.i)).toEqual([0, 1, 2]);
    list.value = [1];
    const after = thunk() as Array<{ i: number }>;
    expect(after.map((r) => r.i)).toEqual([0]);
    expect(disposed).toEqual([]); // (no per-row disposer registered here)
  });

  it('renders empty() when list is empty', () => {
    const list = signal<number[]>([]);
    const thunk = Index({
      each: list,
      children: (s) => s.value,
      empty: () => 'none',
    }) as () => unknown;
    expect(thunk()).toBe('none');
  });
});

describe('<Switch> / <Match> / <Otherwise>', () => {
  it('picks the first matching <Match> branch', () => {
    const a = signal(false);
    const b = signal(true);
    const thunk = Switch({
      children: [
        Match({ when: a, children: () => 'A' }),
        Match({ when: b, children: () => 'B' }),
        Otherwise({ children: () => 'C' }),
      ],
    }) as () => unknown;
    expect(thunk()).toBe('B');
    a.value = true;
    expect(thunk()).toBe('A');
  });

  it('falls through to <Otherwise> when no match wins', () => {
    const thunk = Switch({
      children: [
        Match({ when: false, children: () => 'A' }),
        Otherwise({ children: () => 'else' }),
      ],
    }) as () => unknown;
    expect(thunk()).toBe('else');
  });

  it('returns null when no branch matches and no Otherwise present', () => {
    const thunk = Switch({
      children: [
        Match({ when: false, children: () => 'A' }),
        Match({ when: false, children: () => 'B' }),
      ],
    }) as () => unknown;
    expect(thunk()).toBeNull();
  });
});

describe('<Dynamic>', () => {
  it('renders a function component with forwarded props', () => {
    const Comp = (p: { text: string }) => `hello ${p.text}`;
    const thunk = Dynamic({ component: Comp, text: 'world' }) as () => unknown;
    expect(thunk()).toBe('hello world');
  });

  it('strips the `component` prop from what the child sees', () => {
    let seen: Record<string, unknown> | null = null;
    const Comp = (p: Record<string, unknown>) => { seen = { ...p }; return null; };
    const thunk = Dynamic({ component: Comp, a: 1, b: 2 }) as () => unknown;
    thunk();
    expect(seen).toEqual({ a: 1, b: 2 });
  });

  it('builds a real Element when component is a tag string', () => {
    const thunk = Dynamic({
      component: 'div',
      class: 'card',
      id: 'x',
      children: 'hi',
    }) as () => Element;
    const el = thunk();
    expect(el).toBeInstanceOf(HTMLElement);
    expect((el as HTMLElement).tagName).toBe('DIV');
    expect((el as HTMLElement).className).toBe('card');
    expect((el as HTMLElement).id).toBe('x');
    expect((el as HTMLElement).textContent).toBe('hi');
  });

  it('renders null for null/undefined component', () => {
    expect((Dynamic({ component: null }) as () => unknown)()).toBeNull();
    expect((Dynamic({ component: undefined }) as () => unknown)()).toBeNull();
  });

  it('memoises so switching the component triggers a swap', () => {
    const A = () => 'A';
    const B = () => 'B';
    const which = signal<typeof A>(A);
    const thunk = Dynamic({
      get component() { return which.value; },
    }) as () => unknown;
    expect(thunk()).toBe('A');
    which.value = B;
    expect(thunk()).toBe('B');
  });
});

describe('<ErrorBoundary>', () => {
  it('renders children when nothing throws', () => {
    const thunk = ErrorBoundary({
      fallback: 'oops',
      children: () => 'ok',
    }) as () => unknown;
    expect(thunk()).toBe('ok');
  });

  it('renders a non-function fallback verbatim on sync throw', () => {
    const thunk = ErrorBoundary({
      fallback: 'oops',
      children: () => { throw new Error('bad'); },
    }) as () => unknown;
    // First call: catchError catches, flips signal. Returned value is
    // whatever catchError yields when the body throws (undefined in our
    // impl). Second call: error signal is set → fallback.
    thunk();
    expect(thunk()).toBe('oops');
  });

  it('invokes function fallback with the caught error and a retry thunk', () => {
    const thunk = ErrorBoundary({
      fallback: (err: Error, retry: () => void) =>
        ({ msg: err.message, retry }),
      children: () => { throw new Error('boom'); },
    }) as () => unknown;
    thunk();
    const f = thunk() as { msg: string; retry: () => void };
    expect(f.msg).toBe('boom');
    expect(typeof f.retry).toBe('function');
  });

  it('retry() clears the error and re-tries children', () => {
    let attempts = 0;
    const thunk = ErrorBoundary({
      fallback: (err: Error, retry: () => void) => ({ err, retry }),
      children: () => {
        attempts++;
        if (attempts === 1) throw new Error('first');
        return 'recovered';
      },
    }) as () => unknown;
    thunk();
    const f = thunk() as { retry: () => void };
    f.retry();
    expect(thunk()).toBe('recovered');
    expect(attempts).toBe(2);
  });

  it('renders null when fallback is omitted and children throw', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const thunk = ErrorBoundary({
      children: () => { throw new Error('x'); },
    }) as () => unknown;
    thunk();
    expect(thunk()).toBeNull();
    err.mockRestore();
  });
});
