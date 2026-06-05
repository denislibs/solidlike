import { describe, it, expect, vi, beforeEach } from 'vitest';
import { _$on, _$delegateEvents } from '../src/events.js';

beforeEach(() => {
  // happy-dom gives us a fresh document per file, but delegation is
  // idempotent and registry-tracked — clearing the slot so we can
  // re-register cleanly between tests is enough.
  const doc = document as Document & { __$flintDelegated?: Set<string> };
  if (doc.__$flintDelegated) doc.__$flintDelegated.clear();
});

describe('_$delegateEvents + _$on (delegated path)', () => {
  it('routes a delegated click via document-level dispatcher', () => {
    _$delegateEvents(['click']);
    const el = document.createElement('button');
    document.body.appendChild(el);
    const fn = vi.fn();
    _$on(el, 'click', fn, true);
    el.dispatchEvent(new Event('click', { bubbles: true }));
    expect(fn).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('only registers each event type once on the document', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    _$delegateEvents(['click', 'input']);
    _$delegateEvents(['click', 'input', 'keydown']);
    // 3 unique types — should be exactly 3 listener installs across both calls.
    const installed = addSpy.mock.calls
      .map((c) => c[0])
      .filter((t) => ['click', 'input', 'keydown'].includes(t as string));
    expect(installed.sort()).toEqual(['click', 'input', 'keydown']);
    addSpy.mockRestore();
  });

  it('passes [handler, data] tuple as fn(data, event)', () => {
    _$delegateEvents(['click']);
    const el = document.createElement('button');
    document.body.appendChild(el);
    const fn = vi.fn();
    _$on(el, 'click', [fn, { id: 7 }], true);
    el.dispatchEvent(new Event('click', { bubbles: true }));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0]![0]).toEqual({ id: 7 });
    expect(fn.mock.calls[0]![1]).toBeInstanceOf(Event);
    el.remove();
  });

  it('falls through to ancestor handlers when bubbling', () => {
    _$delegateEvents(['click']);
    const outer = document.createElement('div');
    const inner = document.createElement('button');
    outer.appendChild(inner);
    document.body.appendChild(outer);
    const order: string[] = [];
    _$on(inner, 'click', () => order.push('inner'), true);
    _$on(outer, 'click', () => order.push('outer'), true);
    inner.dispatchEvent(new Event('click', { bubbles: true }));
    expect(order).toEqual(['inner', 'outer']);
    outer.remove();
  });

  it('respects e.stopPropagation() to halt the bubble', () => {
    _$delegateEvents(['click']);
    const outer = document.createElement('div');
    const inner = document.createElement('button');
    outer.appendChild(inner);
    document.body.appendChild(outer);
    const ancestor = vi.fn();
    _$on(inner, 'click', (e: Event) => e.stopPropagation(), true);
    _$on(outer, 'click', ancestor, true);
    inner.dispatchEvent(new Event('click', { bubbles: true }));
    expect(ancestor).not.toHaveBeenCalled();
    outer.remove();
  });

  it('clears Data slot when re-binding a plain function over a previous tuple', () => {
    _$delegateEvents(['click']);
    const el = document.createElement('button');
    document.body.appendChild(el);
    _$on(el, 'click', [() => {}, 'old'], true);
    const fn = vi.fn();
    _$on(el, 'click', fn, true);
    el.dispatchEvent(new Event('click', { bubbles: true }));
    // Plain-fn form: should be called with (event), not (data, event).
    expect(fn.mock.calls[0]).toHaveLength(1);
    expect(fn.mock.calls[0]![0]).toBeInstanceOf(Event);
    el.remove();
  });

  it('skips handlers on disabled elements', () => {
    _$delegateEvents(['click']);
    const el = document.createElement('button');
    document.body.appendChild(el);
    const fn = vi.fn();
    _$on(el, 'click', fn, true);
    (el as HTMLButtonElement).disabled = true;
    el.dispatchEvent(new Event('click', { bubbles: true }));
    expect(fn).not.toHaveBeenCalled();
    el.remove();
  });

  it('isolates a throwing handler — bubble continues, error logged', () => {
    _$delegateEvents(['click']);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const outer = document.createElement('div');
    const inner = document.createElement('button');
    outer.appendChild(inner);
    document.body.appendChild(outer);
    const ancestor = vi.fn();
    _$on(inner, 'click', () => { throw new Error('boom'); }, true);
    _$on(outer, 'click', ancestor, true);
    inner.dispatchEvent(new Event('click', { bubbles: true }));
    expect(err).toHaveBeenCalled();
    expect(ancestor).toHaveBeenCalledOnce();
    outer.remove();
    err.mockRestore();
  });
});

describe('_$on (non-delegated path)', () => {
  it('uses addEventListener when delegate is false', () => {
    const el = document.createElement('input');
    const fn = vi.fn();
    _$on(el, 'focus', fn, false);
    el.dispatchEvent(new Event('focus'));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('synthesises tuple-form wrapper for addEventListener', () => {
    const el = document.createElement('input');
    const fn = vi.fn();
    _$on(el, 'focus', [fn, { tag: 'x' }]);
    el.dispatchEvent(new Event('focus'));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0]![0]).toEqual({ tag: 'x' });
  });

  it('forwards capture/options object to addEventListener', () => {
    const el = document.createElement('div');
    const spy = vi.spyOn(el, 'addEventListener');
    const fn = () => {};
    _$on(el, 'scroll', fn, { capture: true, passive: true });
    expect(spy).toHaveBeenCalledWith('scroll', fn, { capture: true, passive: true });
    spy.mockRestore();
  });
});
