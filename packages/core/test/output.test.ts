import { describe, it, expect, vi } from 'vitest';
import { output } from '../src/output.js';
import { OUTPUT } from '../src/types.js';

describe('output()', () => {
  it('creates an emitter with OUTPUT brand', () => {
    const out = output<string>();
    expect((out as any)[OUTPUT]).toBe(true);
    expect(typeof out.emit).toBe('function');
  });

  it('throws when emit() is called before __bind()', () => {
    const out = output<string>();
    expect(() => out.emit('x')).toThrow(/before connectedCallback/i);
  });

  it('after __bind, emit() dispatches CustomEvent on host', () => {
    const out = output<string>();
    const host = document.createElement('div');
    (out as any).__bind(host, 'selected');
    const handler = vi.fn();
    host.addEventListener('selected', handler);
    out.emit('hello');
    expect(handler).toHaveBeenCalledTimes(1);
    const event = handler.mock.calls[0][0] as CustomEvent<string>;
    expect(event.detail).toBe('hello');
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it('output<void>() emit() can be called with no detail', () => {
    const out = output<void>();
    const host = document.createElement('div');
    (out as any).__bind(host, 'tap');
    const handler = vi.fn();
    host.addEventListener('tap', handler);
    expect(() => out.emit()).not.toThrow();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
