import { describe, it, expect } from 'vitest';
import { mergeProps, splitProps } from '../src/index.js';

describe('mergeProps', () => {
  it('returns an empty object when no sources are passed', () => {
    const p = mergeProps();
    expect(Object.keys(p)).toEqual([]);
  });

  it('returns a single non-function source as-is (no Proxy wrapper)', () => {
    const src = { a: 1, b: 2 };
    const merged = mergeProps(src);
    expect(merged).toBe(src);
  });

  it('drops null and undefined sources', () => {
    const merged = mergeProps(null, { a: 1 }, undefined, { b: 2 });
    expect(merged.a).toBe(1);
    expect(merged.b).toBe(2);
    expect(Object.keys(merged).sort()).toEqual(['a', 'b']);
  });

  it('last source wins for shared keys (matches `{...a, ...b}`)', () => {
    const merged = mergeProps({ a: 1, b: 2 }, { a: 10 });
    expect(merged.a).toBe(10);
    expect(merged.b).toBe(2);
  });

  it('preserves getter reactivity across the merge layer', () => {
    let n = 0;
    const src = { get x() { return ++n; } };
    const merged = mergeProps({ y: 0 }, src);
    expect(merged.x).toBe(1);
    expect(merged.x).toBe(2);
    expect(merged.x).toBe(3);
  });

  it('invokes function-sources on every property access', () => {
    let counter = 0;
    const merged = mergeProps(() => {
      counter++;
      return { val: counter };
    });
    expect(merged.val).toBe(1);
    expect(merged.val).toBe(2);
    expect(merged.val).toBe(3);
  });

  it('lets a function-source override an earlier plain source', () => {
    let toggle = false;
    const merged = mergeProps(
      { name: 'default' },
      () => (toggle ? { name: 'override' } : {}),
    );
    expect(merged.name).toBe('default');
    toggle = true;
    expect(merged.name).toBe('override');
    toggle = false;
    expect(merged.name).toBe('default');
  });

  it('"in" operator checks every source', () => {
    const merged = mergeProps({ a: 1 }, { b: 2 }, () => ({ c: 3 }));
    expect('a' in merged).toBe(true);
    expect('b' in merged).toBe(true);
    expect('c' in merged).toBe(true);
    expect('d' in merged).toBe(false);
  });

  it('ownKeys union spans all sources', () => {
    const merged = mergeProps({ a: 1 }, { b: 2 }, () => ({ c: 3 }));
    expect(Object.keys(merged).sort()).toEqual(['a', 'b', 'c']);
  });

  it('tolerates function-sources returning null/undefined', () => {
    const merged = mergeProps({ a: 1 }, () => null);
    expect(merged.a).toBe(1);
  });
});

describe('splitProps', () => {
  it('partitions keys into picked and rest views', () => {
    const props = { a: 1, b: 2, c: 3 };
    const [picked, rest] = splitProps(props, ['a', 'c']);
    expect(picked.a).toBe(1);
    expect(picked.c).toBe(3);
    expect((picked as Record<string, unknown>).b).toBeUndefined();
    expect(rest.b).toBe(2);
    expect((rest as Record<string, unknown>).a).toBeUndefined();
    expect((rest as Record<string, unknown>).c).toBeUndefined();
  });

  it('preserves getter reactivity in both halves', () => {
    let a = 0;
    let b = 0;
    const props = {
      get a() { return ++a; },
      get b() { return ++b; },
    };
    const [picked, rest] = splitProps(props, ['a']);
    expect(picked.a).toBe(1);
    expect(picked.a).toBe(2);
    expect(rest.b).toBe(1);
    expect(rest.b).toBe(2);
    // Reading from the wrong half doesn't accidentally subscribe.
    expect(a).toBe(2);
    expect(b).toBe(2);
  });

  it('"in" operator respects partition', () => {
    const props = { a: 1, b: 2 };
    const [picked, rest] = splitProps(props, ['a']);
    expect('a' in picked).toBe(true);
    expect('b' in picked).toBe(false);
    expect('a' in rest).toBe(false);
    expect('b' in rest).toBe(true);
  });

  it('ownKeys reflects the partition', () => {
    const props = { a: 1, b: 2, c: 3 };
    const [picked, rest] = splitProps(props, ['a', 'c']);
    expect(Object.keys(picked).sort()).toEqual(['a', 'c']);
    expect(Object.keys(rest)).toEqual(['b']);
  });

  it('returns undefined for picked keys that are not actually in props', () => {
    const props: { a?: number } = {};
    const [picked] = splitProps(props, ['a']);
    expect(picked.a).toBeUndefined();
  });
});
