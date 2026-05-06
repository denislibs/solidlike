import { describe, it, expect } from 'vitest';
import { input } from '../src/input.js';
import { INPUT, SIGNAL } from '../src/types.js';

describe('input()', () => {
  it('creates a signal with INPUT and SIGNAL brands', () => {
    const sig = input(0);
    expect((sig as any)[SIGNAL]).toBe(true);
    expect((sig as any)[INPUT]).toBe(true);
  });

  it('exposes initial value via .value getter', () => {
    expect(input(42).value).toBe(42);
    expect(input('abc').value).toBe('abc');
    expect(input(true).value).toBe(true);
  });

  it('peek() returns current value', () => {
    const sig = input(7);
    expect(sig.peek()).toBe(7);
  });

  it('throws TypeError on .value write', () => {
    const sig = input(0);
    expect(() => { (sig as any).value = 5; }).toThrow(TypeError);
    expect(() => { (sig as any).value = 5; }).toThrow(/read-only/i);
  });

  it('subscribe receives updates from internal __setFromAttr', () => {
    const sig = input(0);
    const seen: number[] = [];
    sig.subscribe(v => seen.push(v));
    (sig as any).__setFromAttr(10);
    (sig as any).__setFromAttr(20);
    expect(seen).toEqual([10, 20]);
    expect(sig.value).toBe(20);
  });

  it('input.required() creates required input with undefined initial', () => {
    const sig = input.required<string>();
    expect((sig as any).__required).toBe(true);
    expect(sig.peek()).toBeUndefined();
  });

  it('input(default) is not required', () => {
    const sig = input('x');
    expect((sig as any).__required).toBe(false);
  });

  it('preserves typeHint when passed via options', () => {
    const sig = input(0, { type: Number });
    expect((sig as any)._typeHint).toBe(Number);
  });
});
