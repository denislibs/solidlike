import { describe, it, expect } from 'vitest';
import { children, signal } from '../src/index.js';

describe('children()', () => {
  it('returns a Node[] for a single Node thunk', () => {
    const el = document.createElement('span');
    const helper = children(() => el);
    expect(helper.value).toEqual([el]);
  });

  it('flattens nested arrays', () => {
    const a = document.createElement('a');
    const b = document.createElement('b');
    const c = document.createElement('i');
    const helper = children(() => [a, [b, [c]]]);
    expect(helper.value).toEqual([a, b, c]);
  });

  it('drops null / undefined / boolean entries', () => {
    const a = document.createElement('a');
    const b = document.createElement('b');
    const helper = children(() => [a, null, undefined, false, true, b]);
    expect(helper.value).toEqual([a, b]);
  });

  it('wraps primitive entries as Text nodes', () => {
    const helper = children(() => ['hello', 42]);
    expect(helper.value.length).toBe(2);
    expect(helper.value[0]!.nodeType).toBe(Node.TEXT_NODE);
    expect(helper.value[0]!.textContent).toBe('hello');
    expect(helper.value[1]!.textContent).toBe('42');
  });

  it('invokes nested function thunks recursively', () => {
    const el = document.createElement('p');
    const helper = children(() => () => [el]);
    expect(helper.value).toEqual([el]);
  });

  it('re-evaluates when an inner signal changes (reactive)', () => {
    const which = signal<'a' | 'b'>('a');
    const a = document.createElement('a');
    const b = document.createElement('b');
    const helper = children(() => (which.value === 'a' ? a : b));
    expect(helper.value).toEqual([a]);
    which.value = 'b';
    expect(helper.value).toEqual([b]);
  });

  it('memoises identity: repeated reads without source change return same array', () => {
    const el = document.createElement('span');
    const helper = children(() => el);
    const first = helper.value;
    const second = helper.value;
    expect(first).toBe(second);
  });

  it('caches across reads but produces a fresh array on source change', () => {
    const which = signal(0);
    const a = document.createElement('a');
    const b = document.createElement('b');
    const helper = children(() => (which.value === 0 ? a : b));
    const v0 = helper.value;
    which.value = 1;
    const v1 = helper.value;
    expect(v0).not.toBe(v1);
    expect(v0).toEqual([a]);
    expect(v1).toEqual([b]);
  });
});
