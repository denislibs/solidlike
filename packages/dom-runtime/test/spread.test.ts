import { describe, it, expect, vi } from 'vitest';
import { _$spread } from '../src/spread.js';

describe('_$spread', () => {
  it('routes string/number values to setAttribute', () => {
    const el = document.createElement('div');
    _$spread(el, { id: 'foo', tabindex: 2 });
    expect(el.getAttribute('id')).toBe('foo');
    expect(el.getAttribute('tabindex')).toBe('2');
  });

  it('writes class via className', () => {
    const el = document.createElement('div');
    _$spread(el, { class: 'a b' });
    expect(el.className).toBe('a b');
  });

  it('applies style from a string', () => {
    const el = document.createElement('div');
    _$spread(el, { style: 'color: red' });
    expect(el.style.color).toBe('red');
  });

  it('applies style from an object', () => {
    const el = document.createElement('div');
    _$spread(el, { style: { color: 'blue', 'font-size': '12px' } });
    expect(el.style.color).toBe('blue');
    expect(el.style.fontSize).toBe('12px');
  });

  it('toggles boolean attributes via setBool semantics', () => {
    const el = document.createElement('input');
    _$spread(el, { disabled: true });
    expect((el as HTMLInputElement).disabled).toBe(true);
    _$spread(el, { disabled: false }, { disabled: true });
    expect((el as HTMLInputElement).disabled).toBe(false);
  });

  it('routes IDL-only properties (value, innerHTML) as properties', () => {
    const input = document.createElement('input');
    _$spread(input, { value: 'hi' });
    expect((input as HTMLInputElement).value).toBe('hi');

    const div = document.createElement('div');
    _$spread(div, { innerHTML: '<span>x</span>' });
    expect(div.innerHTML).toBe('<span>x</span>');
  });

  it('attaches event handlers via addEventListener', () => {
    const el = document.createElement('button');
    const fn = vi.fn();
    _$spread(el, { onClick: fn });
    el.dispatchEvent(new Event('click'));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('swaps event handlers cleanly when reference changes (no leak)', () => {
    const el = document.createElement('button');
    const a = vi.fn();
    const b = vi.fn();
    let prev = _$spread(el, { onClick: a });
    prev = _$spread(el, { onClick: b }, prev);

    el.dispatchEvent(new Event('click'));
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('removes event handlers when the prop disappears next render', () => {
    const el = document.createElement('button');
    const fn = vi.fn();
    const prev = _$spread(el, { onClick: fn });
    _$spread(el, {}, prev);
    el.dispatchEvent(new Event('click'));
    expect(fn).not.toHaveBeenCalled();
  });

  it('skips DOM writes for unchanged values between renders', () => {
    const el = document.createElement('div');
    const spy = vi.spyOn(el, 'setAttribute');
    const prev = _$spread(el, { id: 'a' });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    _$spread(el, { id: 'a' }, prev);
    expect(spy).not.toHaveBeenCalled();
  });

  it('invokes ref only on the first apply, never on subsequent updates', () => {
    const el = document.createElement('div');
    const ref = vi.fn();
    const prev = _$spread(el, { ref, id: 'x' });
    expect(ref).toHaveBeenCalledTimes(1);
    expect(ref).toHaveBeenCalledWith(el);
    _$spread(el, { ref, id: 'y' }, prev);
    expect(ref).toHaveBeenCalledTimes(1);
  });

  it('skips children key (handled separately by _$insert)', () => {
    const el = document.createElement('div');
    _$spread(el, { children: 'must-be-ignored' });
    expect(el.textContent).toBe('');
    expect(el.hasAttribute('children')).toBe(false);
  });

  it('writes non-IDL attributes via setAttribute', () => {
    const el = document.createElement('div');
    _$spread(el, { 'data-foo': 'bar', role: 'button' });
    expect(el.getAttribute('data-foo')).toBe('bar');
    expect(el.getAttribute('role')).toBe('button');
  });

  it('routes arbitrary props to property assignment on custom elements', () => {
    const el = document.createElement('my-tag');
    _$spread(el, { customData: { a: 1 } });
    expect((el as unknown as { customData: { a: number } }).customData).toEqual({ a: 1 });
  });

  it('removes a missing attribute on the next render', () => {
    const el = document.createElement('div');
    const prev = _$spread(el, { 'data-x': '1' });
    expect(el.getAttribute('data-x')).toBe('1');
    _$spread(el, {}, prev);
    expect(el.getAttribute('data-x')).toBeNull();
  });
});
